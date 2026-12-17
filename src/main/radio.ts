// Radio web: il main si collega allo stream e lo serve al renderer come app://nastro/stream/<token>.
// In questo modo:
//  - il renderer resta senza accesso alla rete (CSP connect-src 'none') e l'EQ/visualizzatore funzionano;
//  - ogni connessione, redirect compresi, passa da un controllo DNS che rifiuta indirizzi locali/privati
//    nel momento esatto della connessione (protezione dal DNS rebinding e da attacchi alla rete di casa);
//  - i metadati ICY vengono rimossi dall'audio, ripuliti e inviati come semplice testo.
import { randomUUID } from 'node:crypto';
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import type { LookupFunction } from 'node:net';
import { PassThrough, Readable, Transform } from 'node:stream';
import { app } from 'electron';
import { promises as fs } from 'node:fs';
import {
  IcyDemuxer,
  RADIO_BROWSER_HOSTS,
  isHlsPlaylist,
  isPlaylistType,
  isPrivateIp,
  normalizeAudioType,
  parseStreamPlaylist,
  sanitizeStations,
  validateStreamUrl,
  type Station,
} from '../shared/radio';
import { cleanText } from '../shared/validate';
import { TsAudioDemuxer, detectSegmentFormat, parseHls, pickVariant, stripId3, type SegmentFormat } from '../shared/hls';
import { safeFetch } from './net-safe';
import { dataDir, writeFileAtomic } from './store';

export interface RadioInfo {
  token: string;
  name: string;
  url: string;
  secure: boolean;
  bitrateKbps: number;
  codec: string;
}

interface StreamEntry {
  url: string;
  type: string;
  info: RadioInfo;
  hls?: { format: Exclude<SegmentFormat, null> };
}

const streams = new Map<string, StreamEntry>();
let active: { token: string; stop: () => void } | null = null;
let notifyTitle: (token: string, title: string) => void = () => undefined;

export function setTitleNotifier(fn: (token: string, title: string) => void): void {
  notifyTitle = fn;
}

// Solo per i test automatici in sviluppo: consente stream su localhost.
const allowLocal = (): boolean => !app.isPackaged && process.env.NASTRO_DEV_ALLOW_LOCAL_STREAMS === '1';

/** Risoluzione DNS che rifiuta qualsiasi indirizzo privato/locale. */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true, family: (options as dns.LookupOptions).family ?? 0 }, (err, addresses) => {
    const cb = callback as (e: NodeJS.ErrnoException | null, a: string | dns.LookupAddress[], f?: number) => void;
    if (err) return cb(err, '');
    const list = addresses as dns.LookupAddress[];
    if (!list.length) return cb(new Error('Nessun indirizzo'), '');
    if (!allowLocal() && list.some((a) => isPrivateIp(a.address))) {
      return cb(Object.assign(new Error('Indirizzo della rete locale bloccato'), { code: 'EBLOCKED' }), '');
    }
    if ((options as { all?: boolean }).all) return cb(null, list);
    return cb(null, list[0]!.address, list[0]!.family);
  });
};

function checkUrl(raw: string): URL {
  const v = validateStreamUrl(raw);
  if (v.ok) return v.url;
  if (allowLocal()) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u;
    } catch {
      // ignorato
    }
  }
  throw new Error((v as { reason: string }).reason);
}

/** GET con redirect controllati uno a uno. Ritorna la risposta (corpo non ancora letto). */
function request(rawUrl: string, timeoutMs = 12000, hops = 0): Promise<{ res: http.IncomingMessage; req: http.ClientRequest; url: string }> {
  return new Promise((resolve, reject) => {
    let url: URL;
    try {
      url = checkUrl(rawUrl);
    } catch (e) {
      reject(e);
      return;
    }
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(url, {
      method: 'GET',
      lookup: safeLookup,
      headers: {
        'User-Agent': `NastroPlayer/${app.getVersion()} (desktop music player)`,
        'Icy-MetaData': '1',
        Accept: 'audio/*, application/ogg, audio/x-mpegurl, audio/x-scpls, */*;q=0.1',
      },
      timeout: timeoutMs,
    });
    req.on('timeout', () => req.destroy(new Error('Il server della radio non risponde')));
    req.on('error', (e) => reject(e));
    req.on('response', (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        req.destroy();
        if (hops >= 5) return reject(new Error('Troppi reindirizzamenti'));
        let next: string;
        try {
          next = new URL(res.headers.location, url).toString();
        } catch {
          return reject(new Error('Reindirizzamento non valido'));
        }
        request(next, timeoutMs, hops + 1).then(resolve, reject);
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        req.destroy();
        return reject(new Error(`Il server ha risposto con errore ${status}`));
      }
      resolve({ res, req, url: url.toString() });
    });
    req.end();
  });
}

function readLimited(res: http.IncomingMessage, max: number): Promise<string> {
  return readLimitedBuf(res, max).then((b) => b.toString('utf8'));
}

function readLimitedBuf(res: http.IncomingMessage, max: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    res.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        res.destroy();
        reject(new Error('Playlist troppo grande'));
        return;
      }
      chunks.push(c);
    });
    res.on('end', () => resolve(Buffer.concat(chunks)));
    res.on('error', reject);
  });
}

/** Apre una stazione: risolve eventuali playlist, controlla che sia davvero audio e registra un token. */
export async function openStation(rawUrl: unknown, nameHint: unknown, depth = 0): Promise<RadioInfo> {
  if (typeof rawUrl !== 'string') throw new Error('Indirizzo non valido');
  const { res, req, url } = await request(rawUrl);
  const ct = String(res.headers['content-type'] ?? '');
  if (isPlaylistType(ct, url)) {
    const text = await readLimited(res, 256 * 1024);
    req.destroy();
    if (isHlsPlaylist(text)) return openHls(url, text, nameHint);
    if (depth >= 2) throw new Error('Playlist annidate troppo in profondità');
    const candidates = parseStreamPlaylist(text);
    if (!candidates.length) throw new Error('La playlist non contiene indirizzi di stream validi');
    let lastErr: unknown = null;
    for (const c of candidates.slice(0, 5)) {
      try {
        return await openStation(c, nameHint, depth + 1);
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Nessuno stream raggiungibile nella playlist');
  }
  const type = normalizeAudioType(ct);
  req.destroy();
  res.destroy();
  if (!type) {
    throw new Error(ct.startsWith('text/html') ? 'Il link porta a una pagina web, non a uno stream audio' : 'Il link non è uno stream audio supportato');
  }
  const icyName = cleanText(String(res.headers['icy-name'] ?? ''), 120);
  const br = Number(String(res.headers['icy-br'] ?? '').split(',')[0]);
  const hint = cleanText(nameHint, 120);
  const token = randomUUID();
  const info: RadioInfo = {
    token,
    name: hint || icyName || new URL(url).hostname,
    url,
    secure: url.startsWith('https:'),
    bitrateKbps: Number.isFinite(br) && br > 0 && br < 10000 ? Math.round(br) : 0,
    codec: type.replace('audio/', '').toUpperCase(),
  };
  register({ url, type, info });
  return info;
}

function register(entry: StreamEntry): void {
  // Teniamo solo le ultime 20 stazioni aperte
  if (streams.size >= 20) streams.delete(streams.keys().next().value!);
  streams.set(entry.info.token, entry);
}

// ------------------------------------------------------------- HLS

const HLS_PLAYLIST_MAX = 256 * 1024;
const HLS_SEGMENT_MAX = 10 * 1024 * 1024;

async function fetchText(url: string): Promise<{ text: string; url: string }> {
  const { res, req, url: finalUrl } = await request(url, 12000);
  try {
    return { text: await readLimited(res, HLS_PLAYLIST_MAX), url: finalUrl };
  } finally {
    req.destroy();
  }
}

async function fetchBuf(url: string): Promise<Buffer> {
  const { res, req } = await request(url, 20000);
  try {
    return await readLimitedBuf(res, HLS_SEGMENT_MAX);
  } finally {
    req.destroy();
  }
}

const HLS_TYPES = { ts: 'audio/aac', aac: 'audio/aac', mp3: 'audio/mpeg', fmp4: 'audio/mp4' } as const;

/** Apre uno stream HLS: sceglie la variante audio, controlla cifratura e formato dei segmenti. */
async function openHls(firstUrl: string, firstText: string, nameHint: unknown): Promise<RadioInfo> {
  let url = firstUrl;
  let pl = parseHls(firstText, url);
  for (let i = 0; pl.kind === 'master' && i < 2; i++) {
    const v = pickVariant(pl);
    if (!v) throw new Error('Lo stream HLS non contiene varianti riproducibili');
    const r = await fetchText(v);
    url = r.url;
    pl = parseHls(r.text, url);
  }
  if (pl.kind !== 'media') throw new Error('Playlist HLS non valida');
  if (pl.encrypted) throw new Error('Questo stream HLS è cifrato (DRM) e non può essere riprodotto');
  if (!pl.segments.length) throw new Error('Lo stream HLS non contiene segmenti');
  const probeUrl = pl.mapUrl ?? pl.segments[pl.segments.length - 1]!.url;
  const probe = await fetchBuf(probeUrl);
  const format = detectSegmentFormat(probe);
  if (!format) throw new Error('Formato dei segmenti HLS non supportato');
  let type: string = HLS_TYPES[format];
  if (format === 'ts') {
    const d = new TsAudioDemuxer();
    d.push(probe);
    if (!d.codec) throw new Error('Nessuna traccia audio AAC/MP3 nello stream HLS');
    type = d.codec === 'mp3' ? 'audio/mpeg' : 'audio/aac';
  }
  const token = randomUUID();
  const info: RadioInfo = {
    token,
    name: cleanText(nameHint, 120) || new URL(firstUrl).hostname,
    url: firstUrl,
    secure: firstUrl.startsWith('https:') && url.startsWith('https:'),
    bitrateKbps: 0,
    codec: `HLS ${type.replace('audio/', '').toUpperCase()}`,
  };
  register({ url, type, info, hls: { format } });
  return info;
}

/** Scarica i segmenti HLS man mano che escono e li unisce in un unico flusso audio. */
function hlsResponse(entry: StreamEntry, token: string): Response {
  const out = new PassThrough({ highWaterMark: 1024 * 1024 });
  let cancelled = false;
  const stop = () => {
    cancelled = true;
    out.destroy();
  };
  active = { token, stop };
  out.on('close', () => {
    cancelled = true;
    if (active?.token === token) active = null;
  });
  const format = entry.hls!.format;
  const demux = new TsAudioDemuxer();
  let lastTitle = '';
  const write = async (chunk: Uint8Array) => {
    if (cancelled || !chunk.length) return;
    if (!out.write(Buffer.from(chunk))) {
      await new Promise<void>((r) => {
        out.once('drain', r);
        out.once('close', r);
      });
    }
  };

  void (async () => {
    let lastSeq = -1;
    let mapSent = false;
    let failures = 0;
    while (!cancelled) {
      let waitS = 2;
      try {
        const { text, url } = await fetchText(entry.url);
        const pl = parseHls(text, url);
        if (pl.kind !== 'media' || pl.encrypted) break;
        waitS = Math.min(10, Math.max(1, pl.targetDuration / 2));
        if (format === 'fmp4' && !mapSent && pl.mapUrl) {
          await write(await fetchBuf(pl.mapUrl));
          mapSent = true;
        }
        let segs = lastSeq < 0 ? pl.segments.slice(-3) : pl.segments.filter((sg) => sg.seq > lastSeq);
        segs = segs.slice(0, 10);
        for (const sg of segs) {
          if (cancelled) break;
          const buf = await fetchBuf(sg.url);
          lastSeq = sg.seq;
          const { data, title } = stripId3(buf);
          if (title && title !== lastTitle) {
            lastTitle = title;
            notifyTitle(token, title);
          }
          if (format === 'ts') for (const part of demux.push(data)) await write(part);
          else await write(format === 'fmp4' ? buf : data);
        }
        failures = 0;
        if (pl.endList && !segs.length) break;
      } catch {
        if (++failures >= 4) break;
      }
      await new Promise((r) => setTimeout(r, waitS * 1000));
    }
    out.end();
  })();

  return new Response(Readable.toWeb(out) as unknown as ReadableStream, {
    status: 200,
    headers: { 'Content-Type': entry.type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

/** Handler di app://nastro/stream/<token>: collega lo stream e lo inoltra (senza metadati ICY). */
export async function handleStreamRequest(token: string): Promise<Response> {
  const entry = streams.get(token);
  if (!entry) return new Response('not found', { status: 404 });
  // Una sola radio alla volta
  if (active) active.stop();
  if (entry.hls) return hlsResponse(entry, token);
  let conn: { res: http.IncomingMessage; req: http.ClientRequest };
  try {
    conn = await request(entry.url, 15000);
  } catch {
    return new Response('bad gateway', { status: 502 });
  }
  const { res, req } = conn;
  active = { token, stop: () => req.destroy() };
  const type = normalizeAudioType(String(res.headers['content-type'] ?? '')) ?? entry.type;
  const metaint = Number(res.headers['icy-metaint'] ?? 0);
  const demux = Number.isInteger(metaint) && metaint > 0 && metaint <= 512 * 1024
    ? new IcyDemuxer(metaint, (t) => notifyTitle(token, t))
    : null;

  // Interrompe la connessione se lo stream resta fermo troppo a lungo
  let stall: NodeJS.Timeout | undefined;
  const bump = () => {
    clearTimeout(stall);
    stall = setTimeout(() => req.destroy(new Error('stream fermo')), 30000);
  };
  bump();
  const strip = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bump();
      if (!demux) return cb(null, chunk);
      for (const part of demux.push(chunk)) this.push(Buffer.from(part));
      cb();
    },
  });
  res.pipe(strip);
  res.on('error', (e) => strip.destroy(e));
  strip.on('close', () => {
    clearTimeout(stall);
    req.destroy();
    if (active?.token === token) active = null;
  });
  return new Response(Readable.toWeb(strip) as unknown as ReadableStream, {
    status: 200,
    headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}

export function stopRadio(): void {
  if (active) active.stop();
  active = null;
}

// ------------------------------------------------------------- catalogo Radio Browser

export async function searchStations(query: unknown, countryCode: unknown): Promise<Station[]> {
  const q = typeof query === 'string' ? query.trim().slice(0, 80) : '';
  const cc = typeof countryCode === 'string' && /^[A-Z]{2}$/.test(countryCode) ? countryCode : '';
  const params = new URLSearchParams({ limit: '60', hidebroken: 'true', order: 'clickcount', reverse: 'true' });
  if (q) params.set('name', q);
  if (cc) params.set('countrycode', cc);
  for (const host of RADIO_BROWSER_HOSTS) {
    const res = await safeFetch(`https://${host}/json/stations/search?${params.toString()}`, {
      maxBytes: 2 * 1024 * 1024,
      timeoutMs: 10000,
      accept: 'application/json',
    });
    if (!res) continue;
    try {
      return sanitizeStations(JSON.parse(res.body.toString('utf8')), 60);
    } catch {
      continue;
    }
  }
  throw new Error('Il catalogo Radio Browser non è raggiungibile in questo momento');
}

// ------------------------------------------------------------- preferiti

const favFile = () => dataDir('stations.json');

export async function loadFavorites(): Promise<Station[]> {
  try {
    const st = await fs.stat(favFile());
    if (!st.isFile() || st.size > 1024 * 1024) return [];
    return sanitizeStations(JSON.parse(await fs.readFile(favFile(), 'utf8')));
  } catch {
    return [];
  }
}

export async function saveFavorites(list: unknown): Promise<Station[]> {
  const clean = sanitizeStations(list);
  await writeFileAtomic(favFile(), JSON.stringify(clean, null, 2));
  return clean;
}
