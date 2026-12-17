// Lettura sicura di pacchetti zip (skin e plugin).
// Nessun file viene estratto su disco a partire dai nomi contenuti nell'archivio:
// i contenuti finiscono in memoria e poi vengono riscritti con nomi fissi scelti da noi.
// Questo rende impossibile lo zip-slip; i controlli sui nomi sono una difesa in più.
import yauzl from 'yauzl';
import { isSafeArchiveEntryName } from '../shared/validate';

export interface ArchiveLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
  maxRatio: number; // rapporto massimo di compressione (anti zip-bomb)
  allowedExtensions: string[];
}

export const DEFAULT_LIMITS: ArchiveLimits = {
  maxEntries: 32,
  maxEntryBytes: 4 * 1024 * 1024,
  maxTotalBytes: 12 * 1024 * 1024,
  maxRatio: 100,
  allowedExtensions: ['.json', '.png', '.jpg', '.jpeg', '.js', '.txt', '.md'],
};

function openZip(buf: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buf, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true, decodeStrings: true }, (err, zip) => {
      if (err || !zip) reject(err ?? new Error('zip non valido'));
      else resolve(zip);
    });
  });
}

/**
 * Legge un archivio zip in memoria applicando i limiti.
 * Ritorna una mappa nomeFile -> contenuto, con l'eventuale cartella radice comune rimossa.
 */
export async function readZipSafely(buf: Buffer, limits: ArchiveLimits = DEFAULT_LIMITS): Promise<Map<string, Buffer>> {
  const zip = await openZip(buf);
  const files = new Map<string, Buffer>();
  let total = 0;
  let count = 0;

  await new Promise<void>((resolve, reject) => {
    const fail = (msg: string) => {
      zip.close();
      reject(new Error(msg));
    };
    zip.on('error', (e: Error) => fail(`zip corrotto: ${e.message}`));
    zip.on('end', () => resolve());
    zip.on('entry', (entry: yauzl.Entry) => {
      count++;
      if (count > limits.maxEntries) return fail('troppi file nell\'archivio');
      const name = entry.fileName;
      if (!isSafeArchiveEntryName(name)) return fail(`nome file non sicuro nell'archivio: ${name.slice(0, 80)}`);
      // Attributi Unix: rifiuta link simbolici e file speciali
      const unixMode = (entry.externalFileAttributes >>> 16) & 0xffff;
      const type = unixMode & 0o170000;
      if (type !== 0 && type !== 0o100000 && type !== 0o040000) return fail(`tipo di file non ammesso: ${name.slice(0, 80)}`);
      if (name.endsWith('/')) {
        zip.readEntry();
        return;
      }
      if (entry.isEncrypted()) return fail('archivi cifrati non supportati');
      const lower = name.toLowerCase();
      if (!limits.allowedExtensions.some((e) => lower.endsWith(e))) return fail(`estensione non ammessa: ${name.slice(0, 80)}`);
      if (entry.uncompressedSize > limits.maxEntryBytes) return fail(`file troppo grande: ${name.slice(0, 80)}`);
      if (entry.compressedSize > 0 && entry.uncompressedSize / entry.compressedSize > limits.maxRatio) return fail('rapporto di compressione sospetto (zip bomb?)');
      total += entry.uncompressedSize;
      if (total > limits.maxTotalBytes) return fail('archivio troppo grande una volta decompresso');

      zip.openReadStream(entry, (err, stream) => {
        if (err || !stream) return fail('impossibile leggere una voce dell\'archivio');
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on('data', (c: Buffer) => {
          size += c.length;
          // Non ci fidiamo della dimensione dichiarata: contiamo i byte reali
          if (size > limits.maxEntryBytes) {
            stream.destroy();
            fail(`file troppo grande: ${name.slice(0, 80)}`);
            return;
          }
          chunks.push(c);
        });
        stream.on('error', () => fail('errore di decompressione'));
        stream.on('end', () => {
          if (files.has(name)) return fail('voce duplicata nell\'archivio');
          files.set(name, Buffer.concat(chunks));
          zip.readEntry();
        });
      });
    });
    zip.readEntry();
  });

  // Rimuove la cartella radice comune, se presente ("miaskin/skin.json" -> "skin.json")
  const names = [...files.keys()];
  const roots = new Set(names.map((n) => (n.includes('/') ? n.split('/')[0] : '')));
  if (roots.size === 1 && !roots.has('')) {
    const stripped = new Map<string, Buffer>();
    for (const [k, v] of files) stripped.set(k.slice(k.indexOf('/') + 1), v);
    return stripped;
  }
  if ([...files.keys()].some((n) => n.includes('/'))) throw new Error('struttura dell\'archivio non valida: usa una sola cartella radice');
  return files;
}
