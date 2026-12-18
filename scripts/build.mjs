// Build con esbuild: main + preload (CommonJS per Electron), renderer (IIFE per browser).
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/renderer', { recursive: true });

const common = { bundle: true, sourcemap: false, minify: false, logLevel: 'info', legalComments: 'none' };

const mainResult = await build({
  ...common,
  metafile: true,
  entryPoints: ['src/main/main.ts'],
  outfile: 'dist/main.js',
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
});

await build({
  ...common,
  entryPoints: ['src/preload/preload.ts'],
  outfile: 'dist/preload.js',
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
});

// Licenze di terze parti: pacchetti npm effettivamente inclusi nel bundle.
const pkgs = new Map();
for (const input of Object.keys(mainResult.metafile.inputs)) {
  const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
  if (!m) continue;
  const dir = input.slice(0, input.lastIndexOf(m[1]) + m[1].length);
  if (pkgs.has(dir)) continue;
  const pj = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const licFile = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  pkgs.set(dir, { name: pj.name, version: pj.version, license: typeof pj.license === 'string' ? pj.license : 'vedi file', text: licFile ? readFileSync(join(dir, licFile), 'utf8') : '' });
}
const list = [...pkgs.values()].sort((a, b) => a.name.localeCompare(b.name));
const electronVersion = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version;
const notices = [
  'Nastro - Avvisi di terze parti / Third-party notices',
  '====================================================',
  '',
  `Electron ${electronVersion} - MIT License - https://www.electronjs.org`,
  'Chromium e i suoi componenti: vedi LICENSES.chromium.html nella cartella del programma.',
  'Dati: MusicBrainz (https://musicbrainz.org) - dati principali CC0. Copertine: Cover Art Archive',
  '(https://coverartarchive.org); ogni immagine resta dei rispettivi titolari dei diritti.',
  '',
  ...list.flatMap((p) => [`---------------------------------------------------------------`, `${p.name} ${p.version} - ${p.license}`, '', p.text.trim(), '']),
].join('\r\n');
writeFileSync('dist/THIRD_PARTY_NOTICES.txt', notices);
mkdirSync('src/renderer/generated', { recursive: true });
const appPkg = JSON.parse(readFileSync('package.json', 'utf8'));
writeFileSync('src/renderer/generated/credits.ts', `// File generato da scripts/build.mjs: non modificare.\nexport const APP_VERSION = ${JSON.stringify(appPkg.version)};\nexport const LICENSE_TEXT = ${JSON.stringify(readFileSync('LICENSE', 'utf8'))};\nexport const ELECTRON_VERSION = ${JSON.stringify(electronVersion)};\nexport const CREDITS: { name: string; version: string; license: string }[] = ${JSON.stringify(list.map(({ name, version, license }) => ({ name, version, license })), null, 2)};\n`);

await build({
  ...common,
  entryPoints: ['src/renderer/app.ts'],
  outfile: 'dist/renderer/app.js',
  platform: 'browser',
  format: 'iife',
  target: 'chrome130',
});

cpSync('src/renderer/index.html', 'dist/renderer/index.html');
cpSync('src/renderer/style.css', 'dist/renderer/style.css');
cpSync('assets', 'dist/assets', { recursive: true });
