// Persistenza di impostazioni e sessione con scrittura atomica e validazione in lettura.
import { app } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { sanitizeSettings } from '../shared/validate';
import type { Settings } from '../shared/types';

export function dataDir(...p: string[]): string {
  return path.join(app.getPath('userData'), ...p);
}

export async function writeFileAtomic(file: string, data: string | Buffer): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, data, { mode: 0o600 });
  await fs.rename(tmp, file);
}

async function readJson(file: string, maxBytes = 2 * 1024 * 1024): Promise<unknown> {
  try {
    const st = await fs.stat(file);
    if (!st.isFile() || st.size > maxBytes) return null;
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export async function loadSettings(): Promise<Settings> {
  return sanitizeSettings(await readJson(dataDir('settings.json')));
}

export async function saveSettings(s: unknown): Promise<Settings> {
  const clean = sanitizeSettings(s);
  await writeFileAtomic(dataDir('settings.json'), JSON.stringify(clean, null, 2));
  return clean;
}

export async function loadSessionPaths(): Promise<string[]> {
  const raw = await readJson(dataDir('session.json'));
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is string => typeof p === 'string' && p.length < 1000).slice(0, 5000);
}

export async function saveSessionPaths(paths: string[]): Promise<void> {
  await writeFileAtomic(dataDir('session.json'), JSON.stringify(paths.slice(0, 5000)));
}
