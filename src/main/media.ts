// Registro dei brani: il renderer conosce solo token opachi, mai i percorsi.
// Il protocollo nastro-media:// serve esclusivamente file registrati qui.
import { randomUUID } from 'node:crypto';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { parseFile } from 'music-metadata';
import { cleanText, hasAudioExtension } from '../shared/validate';
import type { TrackInfo } from '../shared/types';

interface Entry {
  path: string;
  info: TrackInfo;
}

const byToken = new Map<string, Entry>();
const byPath = new Map<string, string>();
const MAX_TRACKS = 20000;
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

const MIME: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm',
};

export function getEntry(token: string): Entry | undefined {
  return typeof token === 'string' ? byToken.get(token) : undefined;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

/** Verifica che il percorso sia un file audio regolare (niente cartelle, device, link a cartelle, UNC). */
async function checkAudioFile(p: string): Promise<string | null> {
  if (typeof p !== 'string' || p.length > 1000 || p.includes('\0')) return null;
  if (!path.isAbsolute(p)) return null;
  if (p.startsWith('\\\\') || p.startsWith('//')) return null; // UNC: niente accessi di rete impliciti
  if (!hasAudioExtension(p)) return null;
  try {
    const real = await fs.realpath(p);
    if (!hasAudioExtension(real)) return null;
    const st = await fs.stat(real);
    if (!st.isFile() || st.size === 0 || st.size > MAX_FILE_BYTES) return null;
    return real;
  } catch {
    return null;
  }
}

export async function registerPath(p: string): Promise<TrackInfo | null> {
  const real = await checkAudioFile(p);
  if (!real) return null;
  const existing = byPath.get(real);
  if (existing) return byToken.get(existing)!.info;
  if (byToken.size >= MAX_TRACKS) return null;

  const fileName = cleanText(path.basename(real), 200);
  const info: TrackInfo = {
    token: randomUUID(),
    title: fileName.replace(/\.[^.]+$/, ''),
    artist: '',
    album: '',
    fileName,
    durationSec: 0,
    bitrateKbps: 0,
    sampleRateHz: 0,
  };
  try {
    const meta = await withTimeout(parseFile(real, { duration: false, skipCovers: true }), 5000);
    info.title = cleanText(meta.common.title, 200) || info.title;
    info.artist = cleanText(meta.common.artist, 200);
    info.album = cleanText(meta.common.album, 200);
    const d = meta.format.duration;
    info.durationSec = typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : 0;
    const br = meta.format.bitrate;
    info.bitrateKbps = typeof br === 'number' && Number.isFinite(br) ? Math.round(br / 1000) : 0;
    const sr = meta.format.sampleRate;
    info.sampleRateHz = typeof sr === 'number' && Number.isFinite(sr) ? Math.round(sr) : 0;
  } catch {
    // tag illeggibili o malformati: si usa il nome del file
  }
  byToken.set(info.token, { path: real, info });
  byPath.set(real, info.token);
  return info;
}

export async function registerPaths(paths: string[]): Promise<TrackInfo[]> {
  const out: TrackInfo[] = [];
  for (const p of paths.slice(0, 5000)) {
    const t = await registerPath(p);
    if (t) out.push(t);
  }
  return out;
}

/** Scansione di una cartella: non segue i link simbolici, profondità e numero di file limitati. */
export async function scanFolder(root: string, maxDepth = 6, maxFiles = 5000): Promise<string[]> {
  const found: string[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > maxDepth || found.length >= maxFiles) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const e of entries) {
      if (found.length >= maxFiles) return;
      const full = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) await walk(full, depth + 1);
      else if (e.isFile() && hasAudioExtension(e.name)) found.push(full);
    }
  }
  await walk(root, 0);
  return found;
}

/** Risponde a app://nastro/media/<token> con supporto Range (necessario per il seek). */
export async function handleMediaRequest(req: Request, token: string): Promise<Response> {
  if (req.method !== 'GET') return new Response('method not allowed', { status: 405 });
  const entry = getEntry(token);
  if (!entry) return new Response('not found', { status: 404 });

  let size: number;
  try {
    const st = await fs.stat(entry.path);
    if (!st.isFile()) return new Response('not found', { status: 404 });
    size = st.size;
  } catch {
    return new Response('not found', { status: 404 });
  }
  const mime = MIME[path.extname(entry.path).toLowerCase()] ?? 'application/octet-stream';
  const baseHeaders: Record<string, string> = {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };

  const range = req.headers.get('range');
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === '' && m[2] === '')) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    if (m[1] === '') {
      const suffix = Math.min(Number(m[2]), size);
      start = size - suffix;
    } else {
      start = Number(m[1]);
      if (m[2] !== '') end = Math.min(Number(m[2]), size - 1);
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    status = 206;
    baseHeaders['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  baseHeaders['Content-Length'] = String(end - start + 1);
  const stream = Readable.toWeb(createReadStream(entry.path, { start, end })) as unknown as ReadableStream;
  return new Response(stream, { status, headers: baseHeaders });
}
