// Funzioni pure per la radio web (senza Electron): validazione URL, IP privati,
// parsing di playlist M3U/PLS, metadati ICY e dati del catalogo Radio Browser. Testate in test/radio.test.ts.
import { cleanText, isPlainObject } from './validate';

export interface Station {
  name: string;
  url: string;
  country: string;
  codec: string;
  bitrate: number;
  tags: string;
}

/** true se l'indirizzo IP (v4 o v6) è locale, privato, riservato o non instradabile su Internet. */
export function isPrivateIp(ip: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true; // multicast e riservati
    return false;
  }
  const s = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (!s.includes(':')) return true; // formato sconosciuto: per prudenza è "privato"
  if (s === '::' || s === '::1') return true;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (mapped) return isPrivateIp(mapped[1]!);
  if (/^::ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4}$/.test(s)) return true; // IPv4-mapped esadecimale: blocca
  if (/^f[cd]/.test(s)) return true; // unique local
  if (/^fe[89ab]/.test(s)) return true; // link-local
  if (/^ff/.test(s)) return true; // multicast
  if (/^(64:ff9b|2001:db8|2002:)/.test(s)) return true; // NAT64, documentazione, 6to4
  return false;
}

/**
 * Valida un URL di stream inserito dall'utente o preso dal catalogo.
 * Solo http/https, niente credenziali, niente host locali. La risoluzione DNS
 * viene ricontrollata al momento della connessione (contro il DNS rebinding).
 */
export function validateStreamUrl(raw: string): { ok: true; url: URL } | { ok: false; reason: string } {
  if (typeof raw !== 'string' || raw.length > 2000) return { ok: false, reason: 'Indirizzo non valido' };
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, reason: 'Indirizzo non valido' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'Sono ammessi solo indirizzi http:// o https://' };
  if (u.username || u.password) return { ok: false, reason: 'Gli indirizzi con nome utente e password non sono ammessi' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'Indirizzo non valido' };
  if (host === 'localhost' || host.endsWith('.localhost') || /\.(local|lan|home|internal|intranet|corp|home\.arpa)$/.test(host) || !host.includes('.') && !host.includes(':')) {
    return { ok: false, reason: 'Gli indirizzi della rete locale non sono ammessi' };
  }
  const literal = host.replace(/^\[|\]$/g, '');
  if ((/^[\d.]+$/.test(literal) || literal.includes(':')) && isPrivateIp(literal)) {
    return { ok: false, reason: 'Gli indirizzi della rete locale non sono ammessi' };
  }
  if (/^\d+$/.test(literal) || /^0x/i.test(literal)) return { ok: false, reason: 'Indirizzo non valido' };
  u.hash = '';
  return { ok: true, url: u };
}

/** Estrae gli URL da una playlist M3U o PLS (al massimo 10, solo http/https). */
export function parseStreamPlaylist(text: string): string[] {
  const out: string[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, 2000);
  for (const line of lines) {
    let l = line.trim();
    if (!l || l.startsWith('#') || l.startsWith(';') || l.startsWith('[')) continue;
    const pls = /^File\d+\s*=\s*(.+)$/i.exec(l);
    if (pls) l = pls[1]!.trim();
    else if (l.includes('=') && !/^https?:\/\//i.test(l)) continue; // altre chiavi PLS (Title1=, Length1=...)
    if (!/^https?:\/\//i.test(l) || l.length > 2000) continue;
    if (!out.includes(l)) out.push(l);
    if (out.length >= 10) break;
  }
  return out;
}

export function isHlsPlaylist(text: string): boolean {
  return /#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/.test(text);
}

const AUDIO_TYPES: Record<string, string> = {
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/aac': 'audio/aac',
  'audio/aacp': 'audio/aac',
  'audio/x-aac': 'audio/aac',
  'audio/ogg': 'audio/ogg',
  'application/ogg': 'audio/ogg',
  'audio/opus': 'audio/ogg',
  'audio/flac': 'audio/flac',
  'audio/x-flac': 'audio/flac',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/webm': 'audio/webm',
  'audio/mp4': 'audio/mp4',
};

/** Tipo audio "pulito" da usare nella risposta al renderer, o null se il contenuto non è audio supportato. */
export function normalizeAudioType(contentType: string): string | null {
  const t = contentType.split(';')[0]!.trim().toLowerCase();
  return AUDIO_TYPES[t] ?? null;
}

export function isPlaylistType(contentType: string, url: string): boolean {
  const t = contentType.split(';')[0]!.trim().toLowerCase();
  if (/mpegurl|scpls|x-pls|pls\+xml/.test(t)) return true;
  return /\.(m3u8?|pls)(\?|$)/i.test(url) && (t.startsWith('text/') || t === 'application/octet-stream' || t === '');
}

/** Estrae il titolo da un blocco di metadati ICY ("StreamTitle='Artista - Brano';"). */
export function parseIcyTitle(meta: string): string | null {
  const m = /StreamTitle='(.*?)';/s.exec(meta);
  if (!m) return null;
  return cleanText(m[1], 200);
}

/**
 * Separa audio e metadati ICY. Ogni `metaint` byte di audio arriva un byte di lunghezza (×16)
 * seguito dai metadati. Ritorna i blocchi audio e chiama onTitle quando cambia il titolo.
 */
export class IcyDemuxer {
  private remaining: number;
  private metaLeft = -1;
  private meta: number[] = [];
  private lastTitle: string | null = null;

  constructor(private readonly metaint: number, private readonly onTitle: (t: string) => void) {
    this.remaining = metaint;
  }

  push(chunk: Uint8Array): Uint8Array[] {
    const out: Uint8Array[] = [];
    let i = 0;
    while (i < chunk.length) {
      if (this.metaLeft === -1 && this.remaining > 0) {
        const n = Math.min(this.remaining, chunk.length - i);
        out.push(chunk.subarray(i, i + n));
        i += n;
        this.remaining -= n;
      } else if (this.metaLeft === -1) {
        this.metaLeft = chunk[i]! * 16;
        this.meta = [];
        i++;
        if (this.metaLeft === 0) this.finishMeta();
      } else {
        const n = Math.min(this.metaLeft, chunk.length - i);
        for (let k = 0; k < n; k++) this.meta.push(chunk[i + k]!);
        i += n;
        this.metaLeft -= n;
        if (this.metaLeft === 0) this.finishMeta();
      }
    }
    return out;
  }

  private finishMeta(): void {
    if (this.meta.length) {
      const text = new TextDecoder('utf-8').decode(new Uint8Array(this.meta)).replace(/\0+$/, '');
      const title = parseIcyTitle(text);
      if (title !== null && title !== this.lastTitle) {
        this.lastTitle = title;
        this.onTitle(title);
      }
    }
    this.metaLeft = -1;
    this.remaining = this.metaint;
  }
}

/** Normalizza una stazione (dal catalogo Radio Browser o dal file dei preferiti). */
export function sanitizeStation(raw: unknown): Station | null {
  if (!isPlainObject(raw)) return null;
  const urlRaw = typeof raw.url_resolved === 'string' && raw.url_resolved ? raw.url_resolved : raw.url;
  if (typeof urlRaw !== 'string') return null;
  const v = validateStreamUrl(urlRaw);
  if (!v.ok) return null;
  const name = cleanText(raw.name, 120);
  if (!name) return null;
  const bitrate = typeof raw.bitrate === 'number' && Number.isFinite(raw.bitrate) ? Math.max(0, Math.min(10000, Math.round(raw.bitrate))) : 0;
  return {
    name,
    url: v.url.toString(),
    country: cleanText(raw.country, 60),
    codec: cleanText(raw.codec, 20),
    bitrate,
    tags: cleanText(raw.tags, 120),
  };
}

export function sanitizeStations(raw: unknown, max = 500): Station[] {
  if (!Array.isArray(raw)) return [];
  const out: Station[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const s = sanitizeStation(r);
    if (s && !seen.has(s.url)) {
      seen.add(s.url);
      out.push(s);
      if (out.length >= max) break;
    }
  }
  return out;
}

export const RADIO_BROWSER_HOSTS = ['de1.api.radio-browser.info', 'fi1.api.radio-browser.info', 'de2.api.radio-browser.info'] as const;
