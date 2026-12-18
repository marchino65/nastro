// Aggiornamento automatico da GitHub Releases.
// - Controllo: solo l'API "releases/latest" di marchino65/nastro, via la sessione di rete con allowlist.
// - Installazione (solo versione installata con l'installer): scarica Nastro-Setup-x.y.z.exe dalla
//   release, verifica dimensione e impronta SHA-256 dichiarata da GitHub, poi avvia l'installer in
//   modalità silenziosa e chiude Nastro. Versione portatile e Mac: solo avviso + pagina della release.
import { app, shell } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  LATEST_RELEASE_API,
  RELEASES_PAGE,
  isAllowedUpdateUrl,
  isReleasePageUrl,
  parseLatestRelease,
  type InstallKind,
  type UpdateInfo,
} from '../shared/update';
import type { UpdateCheckResult } from '../shared/types';
import { getNetSession, safeFetch, USER_AGENT } from './net-safe';

let latest: UpdateInfo | null = null;
let busy = false;

export function installKind(): InstallKind {
  if (process.platform === 'darwin') return 'mac';
  if (process.platform !== 'win32') return 'other';
  if (process.env.PORTABLE_EXECUTABLE_DIR) return 'portable';
  // L'installer NSIS mette il programma di disinstallazione accanto all'eseguibile.
  return existsSync(path.join(path.dirname(process.execPath), 'Uninstall Nastro.exe')) ? 'nsis' : 'portable';
}

async function fetchLatestJson(): Promise<unknown> {
  // Solo in sviluppo: risposta finta da file, per provare l'interfaccia senza rete.
  if (!app.isPackaged && process.env.NASTRO_DEV_UPDATE_JSON) {
    return JSON.parse(await fs.readFile(process.env.NASTRO_DEV_UPDATE_JSON, 'utf8'));
  }
  const res = await safeFetch(LATEST_RELEASE_API, { maxBytes: 1024 * 1024, timeoutMs: 15000, accept: 'application/vnd.github+json' });
  if (!res) throw new Error('offline');
  return JSON.parse(res.body.toString('utf8'));
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const kind = installKind();
  try {
    const info = parseLatestRelease(await fetchLatestJson(), app.getVersion(), kind);
    latest = info;
    if (!info) return { status: 'none', current: app.getVersion() };
    return { status: 'available', version: info.version, notes: info.notes, canInstall: !!info.asset, kind };
  } catch {
    return { status: 'error', current: app.getVersion() };
  }
}

export async function openReleasePage(): Promise<void> {
  const url = latest?.pageUrl ?? RELEASES_PAGE;
  if (isReleasePageUrl(url)) await shell.openExternal(url);
}

/** Scarica e verifica l'installer, poi lo avvia. Restituisce un codice d'errore o null se è partito. */
export async function downloadAndInstall(onProgress: (pct: number) => void): Promise<string | null> {
  const asset = latest?.asset;
  const ses = getNetSession();
  if (!asset || installKind() !== 'nsis' || !ses) return 'unavailable';
  if (busy) return 'busy';
  busy = true;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nastro-update-'));
  const file = path.join(dir, asset.name);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20 * 60 * 1000);
  let ok = false;
  try {
    if (!isAllowedUpdateUrl(asset.url)) return 'blocked';
    const res = await ses.fetch(asset.url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/octet-stream' },
      credentials: 'omit',
      cache: 'no-store',
    } as RequestInit);
    if (!isAllowedUpdateUrl(res.url || asset.url) || !res.ok || !res.body) return 'download';
    const declared = Number(res.headers.get('content-length') ?? asset.size);
    if (declared !== asset.size) return 'size';
    const hash = createHash('sha256');
    const fh = await fs.open(file, 'wx', 0o600);
    let size = 0;
    let lastPct = -1;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > asset.size) {
          await reader.cancel();
          return 'size';
        }
        hash.update(value);
        await fh.write(value);
        const pct = Math.floor((size / asset.size) * 100);
        if (pct !== lastPct) {
          lastPct = pct;
          onProgress(pct);
        }
      }
    } finally {
      await fh.close();
    }
    if (size !== asset.size) return 'size';
    if (hash.digest('hex') !== asset.sha256) return 'hash';
    const head = Buffer.alloc(2);
    const rh = await fs.open(file, 'r');
    await rh.read(head, 0, 2, 0);
    await rh.close();
    if (head.toString('latin1') !== 'MZ') return 'hash';

    // Installazione silenziosa nella stessa cartella; l'installer riapre Nastro alla fine.
    const child = spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    ok = true;
    setTimeout(() => app.quit(), 400);
    return null;
  } catch {
    return 'download';
  } finally {
    clearTimeout(timer);
    busy = false;
    if (!ok) await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
