// Crea i pacchetti di esempio: una .nastroskin per ogni cartella in examples/skins e il plugin stelle.
// Le skin si rigenerano con: python3 scripts/make-skins.py
import yazl from 'yazl';
import { createWriteStream, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function pack(out, entries) {
  return new Promise((resolve) => {
    const zip = new yazl.ZipFile();
    for (const [name, data] of entries) zip.addBuffer(data, name);
    zip.outputStream.pipe(createWriteStream(out)).on('close', resolve);
    zip.end();
  });
}

mkdirSync('release/examples/skin', { recursive: true });
const skinDirs = readdirSync('examples/skins', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
for (const id of skinDirs) {
  const dir = join('examples/skins', id);
  await pack(`release/examples/skin/${id}.nastroskin`, readdirSync(dir).filter((f) => /\.(json|png)$/.test(f)).map((f) => [f, readFileSync(join(dir, f))]));
}
await pack('release/examples/stelle.nastroplugin', [
  ['manifest.json', readFileSync('examples/plugins/stelle/manifest.json')],
  ['plugin.js', readFileSync('examples/plugins/stelle/plugin.js')],
]);
console.log(`Create ${skinDirs.length} skin in release/examples/skin/ e il plugin release/examples/stelle.nastroplugin`);
