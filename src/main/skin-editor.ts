// Editor di skin: il renderer invia una bozza, il main la tratta come input NON fidato.
// La bozza viene ri-validata (stesso schema di skin.json), le immagini vengono decodificate
// e ricodificate, poi si crea un vero pacchetto .nastroskin che passa dallo stesso percorso
// di installazione dei pacchetti scaricati (readZipSafely + validazione completa).
import { BrowserWindow, dialog } from 'electron';
import { promises as fs } from 'node:fs';
import yazl from 'yazl';
import { SKIN_IMAGE_KEYS, type SkinSummary } from '../shared/types';
import { isPlainObject, validateSkinManifest } from '../shared/validate';
import { sanitizeImage, toDataUrl } from './image-safe';
import { installSkinFromBuffer } from './packages';

const IMG_OPTS = { maxInputBytes: 4 * 1024 * 1024, maxSide: 1024, output: 'png' as const };
const DATA_URL_RE = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+=*)$/;

export async function editorPickImage(win: BrowserWindow): Promise<string | null> {
  const r = await dialog.showOpenDialog(win, {
    title: 'Scegli un\'immagine per la skin',
    properties: ['openFile'],
    filters: [{ name: 'Immagini', extensions: ['png', 'jpg', 'jpeg'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const st = await fs.stat(r.filePaths[0]);
  if (!st.isFile() || st.size > IMG_OPTS.maxInputBytes) throw new Error('Immagine troppo grande (massimo 4 MB)');
  const clean = sanitizeImage(await fs.readFile(r.filePaths[0]), IMG_OPTS);
  if (!clean) throw new Error('Il file non è un\'immagine PNG o JPEG valida');
  return toDataUrl(clean, 'image/png');
}

function zipBuffer(entries: [string, Buffer][]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const z = new yazl.ZipFile();
    for (const [name, data] of entries) z.addBuffer(data, name);
    const chunks: Buffer[] = [];
    z.outputStream.on('data', (c: Buffer) => chunks.push(c));
    z.outputStream.on('end', () => resolve(Buffer.concat(chunks)));
    z.outputStream.on('error', reject);
    z.end();
  });
}

/** Costruisce il pacchetto .nastroskin a partire dalla bozza (non fidata). */
export async function buildSkinPackage(draft: unknown): Promise<{ buf: Buffer; id: string; name: string }> {
  if (!isPlainObject(draft)) throw new Error('Bozza non valida');
  const rawImages = isPlainObject(draft.images) ? draft.images : {};
  const files: [string, Buffer][] = [];
  const images: Record<string, string> = {};
  for (const key of SKIN_IMAGE_KEYS) {
    const v = rawImages[key];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string' || v.length > 8 * 1024 * 1024) throw new Error(`Immagine non valida: ${key}`);
    const m = DATA_URL_RE.exec(v);
    if (!m) throw new Error(`Immagine non valida: ${key}`);
    const clean = sanitizeImage(Buffer.from(m[2]!, 'base64'), IMG_OPTS);
    if (!clean) throw new Error(`Immagine non valida: ${key}`);
    files.push([`${key}.png`, clean]);
    images[key] = `${key}.png`;
  }
  const manifest = validateSkinManifest({
    id: draft.id,
    name: draft.name,
    author: draft.author,
    version: draft.version,
    font: draft.font,
    colors: draft.colors,
    images,
  });
  files.unshift(['skin.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8')]);
  return { buf: await zipBuffer(files), id: manifest.id, name: manifest.name };
}

export async function editorSave(win: BrowserWindow, draft: unknown, mode: 'install' | 'export'): Promise<SkinSummary | boolean | null> {
  const pkg = await buildSkinPackage(draft);
  if (mode === 'install') return installSkinFromBuffer(win, pkg.buf);
  const r = await dialog.showSaveDialog(win, {
    title: 'Esporta skin',
    defaultPath: `${pkg.id}.nastroskin`,
    filters: [{ name: 'Skin Nastro', extensions: ['nastroskin'] }],
  });
  if (r.canceled || !r.filePath) return false;
  await fs.writeFile(r.filePath, pkg.buf);
  return true;
}
