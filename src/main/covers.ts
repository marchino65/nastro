// Copertine: prima quella incorporata nei tag, poi la cache locale, poi (se consentito)
// MusicBrainz + Cover Art Archive. Nessuna API key necessaria.
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { parseFile } from 'music-metadata';
import { escapeLucene, isPlainObject } from '../shared/validate';
import { sanitizeImage, toDataUrl } from './image-safe';
import { safeFetch } from './net-safe';
import { getEntry } from './media';
import { dataDir, writeFileAtomic } from './store';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IMG_OPTS = { maxInputBytes: 15 * 1024 * 1024, maxSide: 600, output: 'jpeg' as const };
const misses = new Set<string>();
const inflight = new Map<string, Promise<string | null>>();

// MusicBrainz chiede massimo 1 richiesta al secondo: serializziamo le chiamate.
let mbQueue: Promise<void> = Promise.resolve();
let lastMbCall = 0;
function mbThrottle<T>(fn: () => Promise<T>): Promise<T> {
  const run = mbQueue.then(async () => {
    const wait = lastMbCall + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastMbCall = Date.now();
    return fn();
  });
  mbQueue = run.then(() => undefined, () => undefined);
  return run;
}

function cacheKey(artist: string, album: string): string {
  return createHash('sha256').update(`${artist.toLowerCase()}\u0000${album.toLowerCase()}`).digest('hex');
}

async function embeddedCover(filePath: string): Promise<string | null> {
  try {
    const meta = await Promise.race([
      parseFile(filePath, { duration: false, skipCovers: false }),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000)),
    ]);
    const pic = meta.common.picture?.[0];
    if (!pic) return null;
    const clean = sanitizeImage(Buffer.from(pic.data), IMG_OPTS);
    return clean ? toDataUrl(clean, 'image/jpeg') : null;
  } catch {
    return null;
  }
}

async function findReleaseGroup(artist: string, album: string): Promise<string | null> {
  const q = `releasegroup:"${escapeLucene(album)}" AND artist:"${escapeLucene(artist)}"`;
  const url = `https://musicbrainz.org/ws/2/release-group/?fmt=json&limit=5&query=${encodeURIComponent(q)}`;
  const res = await mbThrottle(() => safeFetch(url, { maxBytes: 512 * 1024, timeoutMs: 10000, accept: 'application/json' }));
  if (!res) return null;
  let json: unknown;
  try {
    json = JSON.parse(res.body.toString('utf8'));
  } catch {
    return null;
  }
  const groups = isPlainObject(json) ? json['release-groups'] : null;
  if (!Array.isArray(groups)) return null;
  for (const g of groups) {
    const id = (g as { id?: unknown }).id;
    const score = (g as { score?: unknown }).score;
    if (typeof id === 'string' && UUID_RE.test(id) && typeof score === 'number' && score >= 85) return id;
  }
  return null;
}

async function onlineCover(artist: string, album: string): Promise<string | null> {
  const key = cacheKey(artist, album);
  const cacheFile = dataDir('covers', `${key}.jpg`);
  try {
    const cached = await fs.readFile(cacheFile);
    const clean = sanitizeImage(cached, IMG_OPTS); // anche la cache viene ri-validata
    if (clean) return toDataUrl(clean, 'image/jpeg');
  } catch {
    // non in cache
  }
  if (misses.has(key)) return null;

  const mbid = await findReleaseGroup(artist, album);
  if (!mbid) {
    misses.add(key);
    return null;
  }
  const img = await safeFetch(`https://coverartarchive.org/release-group/${mbid}/front-500`, {
    maxBytes: IMG_OPTS.maxInputBytes,
    timeoutMs: 20000,
    accept: 'image/jpeg,image/png',
  });
  if (!img) {
    misses.add(key);
    return null;
  }
  const clean = sanitizeImage(img.body, IMG_OPTS);
  if (!clean) {
    misses.add(key);
    return null;
  }
  await writeFileAtomic(cacheFile, clean).catch(() => undefined);
  return toDataUrl(clean, 'image/jpeg');
}

export async function getCover(token: string, allowOnline: boolean): Promise<string | null> {
  const entry = getEntry(token);
  if (!entry) return null;
  const embedded = await embeddedCover(entry.path);
  if (embedded) return embedded;
  const { artist, album } = entry.info;
  if (!allowOnline || !artist || !album) return null;
  const key = cacheKey(artist, album);
  let p = inflight.get(key);
  if (!p) {
    p = onlineCover(artist, album).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}
