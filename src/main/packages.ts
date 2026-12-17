// Installazione e caricamento di skin e plugin.
// Le skin sono SOLO dati (JSON con colori validati + immagini ricodificate): nessun CSS, HTML o JS.
// I plugin contengono JS, che però viene eseguito solo in un Web Worker isolato nel renderer
// (niente DOM, niente Node, niente rete), e solo dopo un consenso esplicito dell'utente.
import { BrowserWindow, dialog } from 'electron';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { PluginSummary, SkinData, SkinSummary } from '../shared/types';
import { SKIN_IMAGE_KEYS } from '../shared/types';
import { ID_RE, isPlainObject, validatePluginManifest, validateSkinManifest } from '../shared/validate';
import { readZipSafely } from './archive';
import { sanitizeImage, toDataUrl } from './image-safe';
import { dataDir, loadSettings, saveSettings } from './store';

const MAX_PACKAGE_BYTES = 20 * 1024 * 1024;
const MAX_PLUGIN_JS_BYTES = 512 * 1024;

function parseJsonBuffer(buf: Buffer | undefined, what: string): unknown {
  if (!buf) throw new Error(`${what} mancante nel pacchetto`);
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error(`${what} non è JSON valido`);
  }
}

async function pickPackage(win: BrowserWindow, title: string, ext: string): Promise<Buffer | null> {
  const r = await dialog.showOpenDialog(win, {
    title,
    properties: ['openFile'],
    filters: [{ name: title, extensions: [ext, 'zip'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const st = await fs.stat(r.filePaths[0]);
  if (!st.isFile() || st.size > MAX_PACKAGE_BYTES) throw new Error('Pacchetto troppo grande o non valido');
  return fs.readFile(r.filePaths[0]);
}

/** Sostituisce atomicamente la cartella di destinazione con i file preparati in una cartella temporanea. */
async function commitDir(kind: 'skins' | 'plugins', id: string, files: Record<string, Buffer | string>): Promise<void> {
  if (!ID_RE.test(id)) throw new Error('id non valido');
  const base = dataDir(kind);
  await fs.mkdir(base, { recursive: true });
  const tmp = path.join(base, `.tmp-${id}-${Date.now()}`);
  await fs.mkdir(tmp);
  for (const [name, data] of Object.entries(files)) {
    // i nomi sono scelti da noi (costanti), mai presi dall'archivio
    if (!/^[a-zA-Z0-9_-]+\.(json|png|js)$/.test(name)) throw new Error('nome file interno non valido');
    await fs.writeFile(path.join(tmp, name), data, { mode: 0o600 });
  }
  const dest = path.join(base, id);
  await fs.rm(dest, { recursive: true, force: true });
  await fs.rename(tmp, dest);
}

async function confirm(win: BrowserWindow, message: string, detail: string, okLabel: string): Promise<boolean> {
  const r = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: [okLabel, 'Annulla'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    message,
    detail,
  });
  return r.response === 0;
}

// ---------------------------------------------------------------- SKIN

/** Installa una o più skin scelte dall'utente (selezione multipla). Ritorna l'ultima installata. */
export async function installSkins(win: BrowserWindow): Promise<SkinSummary | null> {
  const r = await dialog.showOpenDialog(win, {
    title: 'Skin Nastro',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Skin Nastro', extensions: ['nastroskin', 'zip'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  let last: SkinSummary | null = null;
  const errors: string[] = [];
  for (const file of r.filePaths.slice(0, 200)) {
    try {
      const st = await fs.stat(file);
      if (!st.isFile() || st.size > MAX_PACKAGE_BYTES) throw new Error('pacchetto troppo grande o non valido');
      last = (await installSkinFromBuffer(win, await fs.readFile(file))) ?? last;
    } catch (err) {
      errors.push(`${path.basename(file)}: ${err instanceof Error ? err.message : 'errore'}`);
    }
  }
  if (errors.length) dialog.showErrorBox('Alcune skin non sono state installate', errors.slice(0, 20).join('\n'));
  return last;
}

export async function installSkinFromBuffer(win: BrowserWindow, buf: Buffer): Promise<SkinSummary | null> {
  const files = await readZipSafely(buf);
  const manifest = validateSkinManifest(parseJsonBuffer(files.get('skin.json'), 'skin.json'));
  const out: Record<string, Buffer | string> = {};
  const storedImages: Record<string, string> = {};
  for (const key of SKIN_IMAGE_KEYS) {
    const fileName = manifest.images[key];
    if (!fileName) continue;
    const raw = files.get(fileName);
    if (!raw) throw new Error(`Immagine mancante nel pacchetto: ${fileName}`);
    const clean = sanitizeImage(raw, { maxInputBytes: 4 * 1024 * 1024, maxSide: 1024, output: 'png' });
    if (!clean) throw new Error(`Immagine non valida: ${fileName}`);
    out[`${key}.png`] = clean;
    storedImages[key] = `${key}.png`;
  }
  out['skin.json'] = JSON.stringify({ ...manifest, images: storedImages }, null, 2);
  try {
    await fs.access(dataDir('skins', manifest.id));
    const ok = await confirm(win, `La skin "${manifest.name}" è già installata.`, 'Vuoi sostituirla con questa versione?', 'Sostituisci');
    if (!ok) return null;
  } catch {
    // non installata
  }
  await commitDir('skins', manifest.id, out);
  return { id: manifest.id, name: manifest.name, author: manifest.author, version: manifest.version };
}

async function readStoredSkin(id: string): Promise<SkinData | null> {
  if (!ID_RE.test(id)) return null;
  const dir = dataDir('skins', id);
  try {
    const manifest = validateSkinManifest(JSON.parse(await fs.readFile(path.join(dir, 'skin.json'), 'utf8')));
    if (manifest.id !== id) return null;
    const images: SkinData['images'] = {};
    for (const key of SKIN_IMAGE_KEYS) {
      if (manifest.images[key] !== `${key}.png`) continue;
      const clean = sanitizeImage(await fs.readFile(path.join(dir, `${key}.png`)), { maxInputBytes: 4 * 1024 * 1024, maxSide: 1024, output: 'png' });
      if (clean) images[key] = toDataUrl(clean, 'image/png');
    }
    return { id, name: manifest.name, author: manifest.author, version: manifest.version, font: manifest.font, colors: manifest.colors, images };
  } catch {
    return null;
  }
}

export async function listSkins(): Promise<SkinSummary[]> {
  const out: SkinSummary[] = [];
  let names: string[] = [];
  try {
    names = await fs.readdir(dataDir('skins'));
  } catch {
    return out;
  }
  for (const n of names) {
    if (!ID_RE.test(n)) continue;
    try {
      const m = validateSkinManifest(JSON.parse(await fs.readFile(dataDir('skins', n, 'skin.json'), 'utf8')));
      if (m.id === n) out.push({ id: m.id, name: m.name, author: m.author, version: m.version });
    } catch {
      // skin corrotta: ignorata
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export const getSkin = readStoredSkin;

export async function removeSkin(win: BrowserWindow, id: string): Promise<boolean> {
  if (!ID_RE.test(id)) return false;
  const ok = await confirm(win, 'Rimuovere la skin?', `La skin "${id}" verrà eliminata.`, 'Rimuovi');
  if (!ok) return false;
  await fs.rm(dataDir('skins', id), { recursive: true, force: true });
  return true;
}

// ---------------------------------------------------------------- PLUGIN

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export async function installPlugin(win: BrowserWindow): Promise<PluginSummary | null> {
  const buf = await pickPackage(win, 'Plugin Nastro', 'nastroplugin');
  if (!buf) return null;
  const files = await readZipSafely(buf);
  const manifest = validatePluginManifest(parseJsonBuffer(files.get('manifest.json'), 'manifest.json'));
  const code = files.get('plugin.js');
  if (!code || code.length === 0) throw new Error('plugin.js mancante');
  if (code.length > MAX_PLUGIN_JS_BYTES) throw new Error('plugin.js troppo grande');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(code); // lancia se non è UTF-8 valido

  const ok = await confirm(
    win,
    `Installare il plugin "${manifest.name}" ${manifest.version}?`,
    `Autore: ${manifest.author || 'sconosciuto'}\n${manifest.description}\n\n` +
      'Il codice del plugin verrà eseguito in una sandbox senza accesso a file, rete o al resto dell\'app, ' +
      'ma installa solo plugin di cui ti fidi. Il plugin resterà disattivato finché non lo attivi.\n\n' +
      `SHA-256: ${sha256(code)}`,
    'Installa',
  );
  if (!ok) return null;
  await commitDir('plugins', manifest.id, {
    'manifest.json': JSON.stringify(manifest, null, 2),
    'plugin.js': text,
    'integrity.json': JSON.stringify({ sha256: sha256(text) }),
  });
  // Una reinstallazione (codice potenzialmente diverso) disattiva il plugin.
  const s = await loadSettings();
  if (s.enabledPlugins.includes(manifest.id)) {
    s.enabledPlugins = s.enabledPlugins.filter((p) => p !== manifest.id);
    if (s.visualizer === `plugin:${manifest.id}`) s.visualizer = 'bars';
    await saveSettings(s);
  }
  return { ...manifest, enabled: false };
}

async function readPluginManifest(id: string) {
  if (!ID_RE.test(id)) return null;
  try {
    const m = validatePluginManifest(JSON.parse(await fs.readFile(dataDir('plugins', id, 'manifest.json'), 'utf8')));
    return m.id === id ? m : null;
  } catch {
    return null;
  }
}

export async function listPlugins(): Promise<PluginSummary[]> {
  const s = await loadSettings();
  let names: string[] = [];
  try {
    names = await fs.readdir(dataDir('plugins'));
  } catch {
    return [];
  }
  const out: PluginSummary[] = [];
  for (const n of names) {
    const m = await readPluginManifest(n);
    if (m) out.push({ id: m.id, name: m.name, author: m.author, version: m.version, description: m.description, type: m.type, enabled: s.enabledPlugins.includes(m.id) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export async function setPluginEnabled(win: BrowserWindow, id: string, enabled: boolean): Promise<boolean> {
  const m = await readPluginManifest(id);
  if (!m) return false;
  const s = await loadSettings();
  if (enabled && !s.enabledPlugins.includes(id)) {
    // Il consenso è chiesto dal processo main con una finestra nativa:
    // un renderer compromesso non può attivare plugin di nascosto.
    const ok = await confirm(win, `Attivare il plugin "${m.name}"?`, 'Il plugin verrà eseguito in una sandbox isolata (Web Worker senza rete, file o DOM).', 'Attiva');
    if (!ok) return false;
    s.enabledPlugins.push(id);
  } else if (!enabled) {
    s.enabledPlugins = s.enabledPlugins.filter((p) => p !== id);
    if (s.visualizer === `plugin:${id}`) s.visualizer = 'bars';
  }
  await saveSettings(s);
  return true;
}

export async function getPluginCode(id: string): Promise<string | null> {
  const m = await readPluginManifest(id);
  if (!m) return null;
  const s = await loadSettings();
  if (!s.enabledPlugins.includes(id)) return null;
  try {
    const dir = dataDir('plugins', id);
    const code = await fs.readFile(path.join(dir, 'plugin.js'), 'utf8');
    const integrity: unknown = JSON.parse(await fs.readFile(path.join(dir, 'integrity.json'), 'utf8'));
    if (!isPlainObject(integrity) || integrity.sha256 !== sha256(code)) return null; // file modificato dopo l'installazione
    return code;
  } catch {
    return null;
  }
}

export async function removePlugin(win: BrowserWindow, id: string): Promise<boolean> {
  const m = await readPluginManifest(id);
  if (!m) return false;
  const ok = await confirm(win, `Rimuovere il plugin "${m.name}"?`, 'Il plugin verrà eliminato dal disco.', 'Rimuovi');
  if (!ok) return false;
  await setPluginEnabled(win, id, false);
  await fs.rm(dataDir('plugins', id), { recursive: true, force: true });
  return true;
}
