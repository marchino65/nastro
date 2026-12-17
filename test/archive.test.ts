import { describe, expect, it } from 'vitest';
import yazl from 'yazl';
import { readZipSafely } from '../src/main/archive';

function makeZip(entries: [string, Buffer | string, { mode?: number; compress?: boolean }?][]): Promise<Buffer> {
  return new Promise((resolve) => {
    const z = new yazl.ZipFile();
    for (const [name, data, opt] of entries) {
      z.addBuffer(Buffer.isBuffer(data) ? data : Buffer.from(data), name, { mode: opt?.mode, compress: opt?.compress ?? true });
    }
    const chunks: Buffer[] = [];
    z.outputStream.on('data', (c: Buffer) => chunks.push(c));
    z.outputStream.on('end', () => resolve(Buffer.concat(chunks)));
    z.end();
  });
}

/** yazl rifiuta i nomi pericolosi: li sostituiamo a livello di byte (stessa lunghezza). */
function rename(zip: Buffer, from: string, to: string): Buffer {
  expect(from.length).toBe(to.length);
  const out = Buffer.from(zip);
  const f = Buffer.from(from);
  let i = out.indexOf(f);
  while (i >= 0) {
    Buffer.from(to).copy(out, i);
    i = out.indexOf(f, i + 1);
  }
  return out;
}

describe('readZipSafely', () => {
  it('legge un pacchetto valido e rimuove la cartella radice', async () => {
    const zip = await makeZip([['miaskin/skin.json', '{}'], ['miaskin/a.png', 'x']]);
    const files = await readZipSafely(zip);
    expect([...files.keys()].sort()).toEqual(['a.png', 'skin.json']);
  });

  it('blocca lo zip-slip con ../', async () => {
    const zip = rename(await makeZip([['xx/evil.js', 'boom']]), 'xx/evil.js', '../evil.js');
    await expect(readZipSafely(zip)).rejects.toThrow();
  });

  it('blocca percorsi assoluti e con backslash', async () => {
    const abs = rename(await makeZip([['xevil.json', '{}']]), 'xevil.json', '/evil.json');
    await expect(readZipSafely(abs)).rejects.toThrow();
    const bs = rename(await makeZip([['a_b.json', '{}']]), 'a_b.json', 'a\\b.json');
    await expect(readZipSafely(bs)).rejects.toThrow();
  });

  it('blocca i link simbolici', async () => {
    const zip = await makeZip([['link.json', '/etc/passwd', { mode: 0o120777 }]]);
    await expect(readZipSafely(zip)).rejects.toThrow(/tipo di file/);
  });

  it('blocca estensioni non ammesse', async () => {
    await expect(readZipSafely(await makeZip([['x.exe', 'MZ']]))).rejects.toThrow(/estensione/);
    await expect(readZipSafely(await makeZip([['x.svg', '<svg/>']]))).rejects.toThrow(/estensione/);
  });

  it('blocca zip bomb e file troppo grandi', async () => {
    const big = Buffer.alloc(5 * 1024 * 1024, 0);
    await expect(readZipSafely(await makeZip([['big.json', big]]))).rejects.toThrow();
    const ratio = Buffer.alloc(1024 * 1024, 0);
    await expect(readZipSafely(await makeZip([['r.json', ratio]]))).rejects.toThrow(/compressione/);
  });

  it('blocca troppi file', async () => {
    const entries: [string, string][] = Array.from({ length: 40 }, (_, i) => [`f${i}.json`, '{}']);
    await expect(readZipSafely(await makeZip(entries))).rejects.toThrow(/troppi/);
  });

  it('rifiuta dati che non sono zip', async () => {
    await expect(readZipSafely(Buffer.from('non sono uno zip'))).rejects.toThrow();
  });
});
