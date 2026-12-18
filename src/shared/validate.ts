// Validatori puri (senza Electron) — testati in test/*.test.ts.
import { isAllowedUpdateUrl } from './update';
import {
  DEFAULT_SETTINGS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  SKIN_COLOR_KEYS,
  SKIN_FONTS,
  SKIN_IMAGE_KEYS,
  type Settings,
  type SkinColorKey,
  type SkinFont,
  type SkinImageKey,
} from './types';
import { t } from './i18n';

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const COLOR_RE = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const IMAGE_FILE_RE = /^[a-zA-Z0-9_-]{1,40}\.(png|jpe?g)$/;

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/** Rimuove caratteri di controllo / bidi e tronca. Il testo viene poi mostrato solo via textContent. */
export function cleanText(v: unknown, max = 200): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max);
}

function clamp(n: unknown, min: number, max: number, def: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

/** Normalizza le impostazioni lette da disco o ricevute dal renderer. */
export function sanitizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (!isPlainObject(raw)) return structuredClone(d);
  const gains = Array.isArray(raw.eqGainsDb) && raw.eqGainsDb.length === 10
    ? raw.eqGainsDb.map((g) => clamp(g, EQ_MIN_DB, EQ_MAX_DB, 0))
    : [...d.eqGainsDb];
  const viz = typeof raw.visualizer === 'string' && /^(bars|scope|off|plugin:[a-z0-9][a-z0-9-]{1,39})$/.test(raw.visualizer)
    ? raw.visualizer : d.visualizer;
  const plugins = Array.isArray(raw.enabledPlugins)
    ? [...new Set(raw.enabledPlugins.filter((p): p is string => typeof p === 'string' && ID_RE.test(p)))].slice(0, 50)
    : [];
  return {
    volume: clamp(raw.volume, 0, 1, d.volume),
    balance: clamp(raw.balance, -1, 1, d.balance),
    eqEnabled: typeof raw.eqEnabled === 'boolean' ? raw.eqEnabled : d.eqEnabled,
    eqPreampDb: clamp(raw.eqPreampDb, EQ_MIN_DB, EQ_MAX_DB, 0),
    eqGainsDb: gains,
    skinId: typeof raw.skinId === 'string' && (raw.skinId === 'default' || ID_RE.test(raw.skinId)) ? raw.skinId : 'default',
    onlineCovers: typeof raw.onlineCovers === 'boolean' ? raw.onlineCovers : d.onlineCovers,
    visualizer: viz,
    shuffle: typeof raw.shuffle === 'boolean' ? raw.shuffle : d.shuffle,
    repeat: raw.repeat === 'all' || raw.repeat === 'one' ? raw.repeat : 'off',
    alwaysOnTop: typeof raw.alwaysOnTop === 'boolean' ? raw.alwaysOnTop : false,
    enabledPlugins: plugins,
    checkUpdates: typeof raw.checkUpdates === 'boolean' ? raw.checkUpdates : d.checkUpdates,
    tray: typeof raw.tray === 'boolean' ? raw.tray : d.tray,
    closeToTray: typeof raw.closeToTray === 'boolean' ? raw.closeToTray : d.closeToTray,
    miniMode: typeof raw.miniMode === 'boolean' ? raw.miniMode : d.miniMode,
    language: raw.language === 'it' || raw.language === 'en' ? raw.language : 'auto',
  };
}

export interface SkinManifest {
  id: string;
  name: string;
  author: string;
  version: string;
  font: SkinFont;
  colors: Partial<Record<SkinColorKey, string>>;
  images: Partial<Record<SkinImageKey, string>>; // nomi file nel pacchetto
}

/** Valida skin.json. Ritorna il manifest normalizzato oppure lancia un Error con messaggio leggibile. */
export function validateSkinManifest(raw: unknown): SkinManifest {
  if (!isPlainObject(raw)) throw new Error(t('man.skinNotObject'));
  const allowed = new Set(['id', 'name', 'author', 'version', 'font', 'colors', 'images', '$schema']);
  for (const k of Object.keys(raw)) if (!allowed.has(k)) throw new Error(t('man.skinField', { field: k.slice(0, 40) }));
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id) || raw.id === 'default') throw new Error(t('man.skinId'));
  const name = cleanText(raw.name, 60);
  if (!name) throw new Error(t('man.skinName'));
  const version = typeof raw.version === 'string' && VERSION_RE.test(raw.version) ? raw.version : '';
  if (!version) throw new Error(t('man.version'));
  const font = (SKIN_FONTS as readonly string[]).includes(raw.font as string) ? (raw.font as SkinFont) : 'pixel';

  const colors: Partial<Record<SkinColorKey, string>> = {};
  if (raw.colors !== undefined) {
    if (!isPlainObject(raw.colors)) throw new Error(t('man.colorsObject'));
    for (const [k, v] of Object.entries(raw.colors)) {
      if (!(SKIN_COLOR_KEYS as readonly string[]).includes(k)) throw new Error(t('man.colorUnknown', { key: k.slice(0, 40) }));
      if (typeof v !== 'string' || !COLOR_RE.test(v)) throw new Error(t('man.colorInvalid', { key: k }));
      colors[k as SkinColorKey] = v.toLowerCase();
    }
  }
  const images: Partial<Record<SkinImageKey, string>> = {};
  if (raw.images !== undefined) {
    if (!isPlainObject(raw.images)) throw new Error(t('man.imagesObject'));
    for (const [k, v] of Object.entries(raw.images)) {
      if (!(SKIN_IMAGE_KEYS as readonly string[]).includes(k)) throw new Error(t('man.imageUnknown', { key: k.slice(0, 40) }));
      if (typeof v !== 'string' || !IMAGE_FILE_RE.test(v)) throw new Error(t('man.imageFile', { key: k }));
      images[k as SkinImageKey] = v;
    }
  }
  return { id: raw.id, name, author: cleanText(raw.author, 60), version, font, colors, images };
}

export interface PluginManifest {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  type: 'visualizer';
  main: 'plugin.js';
}

export function validatePluginManifest(raw: unknown): PluginManifest {
  if (!isPlainObject(raw)) throw new Error(t('man.pluginNotObject'));
  const allowed = new Set(['id', 'name', 'author', 'version', 'description', 'type', 'main', 'apiVersion', '$schema']);
  for (const k of Object.keys(raw)) if (!allowed.has(k)) throw new Error(t('man.pluginField', { field: k.slice(0, 40) }));
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) throw new Error(t('man.pluginId'));
  const name = cleanText(raw.name, 60);
  if (!name) throw new Error(t('man.pluginName'));
  if (typeof raw.version !== 'string' || !VERSION_RE.test(raw.version)) throw new Error(t('man.version'));
  if (raw.type !== 'visualizer') throw new Error(t('man.pluginType'));
  if (raw.main !== undefined && raw.main !== 'plugin.js') throw new Error(t('man.pluginMain'));
  if (raw.apiVersion !== undefined && raw.apiVersion !== 1) throw new Error(t('man.apiVersion'));
  return {
    id: raw.id,
    name,
    author: cleanText(raw.author, 60),
    version: raw.version,
    description: cleanText(raw.description, 300),
    type: 'visualizer',
    main: 'plugin.js',
  };
}

/** Controllo dei nomi di voce di un archivio zip (protezione zip-slip). */
export function isSafeArchiveEntryName(name: string): boolean {
  if (!name || name.length > 120) return false;
  if (name.includes('\\') || name.includes('\0') || name.includes(':')) return false;
  if (name.startsWith('/')) return false;
  const parts = name.split('/');
  // Consentiamo al massimo una cartella radice (es. "miaskin/skin.json") e niente ".."/"."
  if (parts.length > 2) return false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!;
    if (p === '') {
      if (i !== parts.length - 1 || i === 0) return false; // solo "cartella/" finale è ammesso
      continue;
    }
    if (p === '.' || p === '..') return false;
    if (/^[. ]|[. ]$/.test(p)) return false; // niente nomi Windows ambigui ("a.", " a", ".htaccess")
  }
  return true;
}

export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp';

/** Riconosce il formato dai magic bytes (non dall'estensione o dal Content-Type). */
export function sniffImage(buf: Uint8Array): ImageKind | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'gif';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'webp';
  return null;
}

export const COVER_HOSTS = ['musicbrainz.org', 'coverartarchive.org', 'archive.org'] as const;

/** Solo HTTPS, porta standard, niente credenziali, host in allowlist (o sottodominio di archive.org). */
export function isAllowedCoverUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== '443') return false;
  const h = u.hostname.toLowerCase();
  if (h === 'musicbrainz.org' || h === 'coverartarchive.org') return true;
  if (h === 'archive.org' || h.endsWith('.archive.org')) return true;
  return false;
}

/** Servizi web usati dal main: copertine + catalogo Radio Browser (solo HTTPS). */
export function isAllowedServiceUrl(raw: string): boolean {
  if (isAllowedCoverUrl(raw) || isAllowedUpdateUrl(raw)) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443') && /^[a-z0-9-]+\.api\.radio-browser\.info$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** Escape dei caratteri speciali Lucene usati dalla ricerca MusicBrainz. */
export function escapeLucene(s: string): string {
  return s.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1');
}

export const AUDIO_EXTENSIONS = ['.mp3', '.flac', '.ogg', '.oga', '.opus', '.wav', '.m4a', '.aac', '.webm'] as const;

export function hasAudioExtension(p: string): boolean {
  const lower = p.toLowerCase();
  return AUDIO_EXTENSIONS.some((e) => lower.endsWith(e));
}

/** Estrae dalle righe di un file M3U/M3U8 solo percorsi locali (niente URL, niente righe strane). */
export function parseM3u(text: string): string[] {
  const out: string[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const line of lines.slice(0, 20000)) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(l)) continue; // URL di qualsiasi tipo ignorati
    if (l.startsWith('\\\\')) continue; // percorsi UNC (\\server\share) ignorati: evitano leak NTLM
    if (l.length > 1000 || l.includes('\0')) continue;
    out.push(l);
  }
  return out;
}

export function serializeM3u(entries: { path: string; title: string; durationSec: number }[]): string {
  const lines = ['#EXTM3U'];
  for (const e of entries) {
    lines.push(`#EXTINF:${Math.round(e.durationSec) || -1},${cleanText(e.title, 200)}`);
    lines.push(e.path);
  }
  return lines.join('\r\n') + '\r\n';
}
