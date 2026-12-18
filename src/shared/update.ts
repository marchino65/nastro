// Logica pura (testabile) dell'aggiornamento automatico da GitHub Releases.
// Tutto ciò che arriva dall'API di GitHub viene trattato come non attendibile e validato qui.

export const UPDATE_OWNER = 'marchino65';
export const UPDATE_REPO = 'nastro';
export const LATEST_RELEASE_API = `https://api.github.com/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`;
export const RELEASES_PAGE = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases`;

/** Come è installato Nastro: con l'installer (aggiornabile da solo) o in altro modo (solo avviso). */
export type InstallKind = 'nsis' | 'portable' | 'mac' | 'other';

export interface UpdateAsset {
  name: string;
  url: string;
  size: number;
  sha256: string;
}

export interface UpdateInfo {
  version: string;
  notes: string;
  pageUrl: string;
  /** File da scaricare e installare da soli; assente se l'aggiornamento è solo manuale. */
  asset: UpdateAsset | null;
}

const SEMVER_RE = /^v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;

export function parseVersion(v: string): [number, number, number] | null {
  const m = SEMVER_RE.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** >0 se a è più recente di b, 0 se uguali, <0 se più vecchia. Versioni non valide = più vecchie. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa) return pb ? -1 : 0;
  if (!pb) return 1;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i]! - pb[i]!;
  return 0;
}

function hostAndPath(raw: string): { host: string; path: string } | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
    return { host: u.hostname, path: u.pathname };
  } catch {
    return null;
  }
}

/**
 * URL ammessi per l'aggiornamento: l'API della release più recente, i download della release
 * di QUESTO repository e i server di GitHub verso cui quei download vengono reindirizzati.
 */
export function isAllowedUpdateUrl(raw: string): boolean {
  const u = hostAndPath(raw);
  if (!u) return false;
  if (u.host === 'api.github.com') return u.path === `/repos/${UPDATE_OWNER}/${UPDATE_REPO}/releases/latest`;
  if (u.host === 'github.com') return u.path.startsWith(`/${UPDATE_OWNER}/${UPDATE_REPO}/releases/download/`);
  return u.host === 'objects.githubusercontent.com' || u.host === 'release-assets.githubusercontent.com';
}

/** Pagina di una release di questo repository (unico URL che apriamo nel browser). */
export function isReleasePageUrl(raw: string): boolean {
  const u = hostAndPath(raw);
  return !!u && u.host === 'github.com' && /^\/marchino65\/nastro\/releases(\/tag\/v?\d{1,4}\.\d{1,4}\.\d{1,4})?$/.test(u.path);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Note di rilascio ripulite: solo testo, niente caratteri di controllo, lunghezza limitata. */
export function cleanNotes(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4000);
}

/** Nome del file da installare in automatico per questo tipo di installazione. */
export function installerAssetName(kind: InstallKind, version: string): string | null {
  return kind === 'nsis' ? `Nastro-Setup-${version}.exe` : null;
}

/**
 * Interpreta la risposta di /releases/latest. Restituisce null se non c'è nulla di più nuovo
 * o se la risposta non è valida. L'installer viene proposto solo se GitHub ne dichiara
 * l'impronta SHA-256 (campo "digest"), che verrà verificata dopo il download.
 */
export function parseLatestRelease(json: unknown, currentVersion: string, kind: InstallKind): UpdateInfo | null {
  if (!isObj(json) || json.draft === true || json.prerelease === true) return null;
  const tag = typeof json.tag_name === 'string' ? json.tag_name : '';
  const ver = parseVersion(tag);
  if (!ver) return null;
  const version = ver.join('.');
  if (compareVersions(version, currentVersion) <= 0) return null;
  const html = typeof json.html_url === 'string' && isReleasePageUrl(json.html_url) ? json.html_url : RELEASES_PAGE;

  let asset: UpdateAsset | null = null;
  const wanted = installerAssetName(kind, version);
  if (wanted && Array.isArray(json.assets)) {
    for (const a of json.assets) {
      if (!isObj(a) || a.name !== wanted || a.state !== 'uploaded') continue;
      const url = typeof a.browser_download_url === 'string' ? a.browser_download_url : '';
      const expectedUrl = `https://github.com/${UPDATE_OWNER}/${UPDATE_REPO}/releases/download/${tag}/${wanted}`;
      const digest = typeof a.digest === 'string' ? /^sha256:([0-9a-f]{64})$/.exec(a.digest) : null;
      const size = typeof a.size === 'number' ? a.size : 0;
      if (url !== expectedUrl || !digest || size < 1024 * 1024 || size > 400 * 1024 * 1024) continue;
      asset = { name: wanted, url, size, sha256: digest[1]! };
    }
  }
  return { version, notes: cleanNotes(json.body), pageUrl: html, asset };
}
