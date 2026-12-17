// Validazione e "sanificazione" delle immagini non fidate (copertine, immagini delle skin).
// 1) magic bytes  2) decodifica reale con il decoder di Chromium  3) limiti di dimensione
// 4) ricodifica in PNG/JPEG pulito: metadati, chunk extra e payload polyglot vengono scartati.
import { nativeImage } from 'electron';
import { sniffImage } from '../shared/validate';

export interface SafeImageOptions {
  maxInputBytes: number;
  maxSide: number; // il lato più lungo viene ridotto a questo valore
  output: 'png' | 'jpeg';
}

export function sanitizeImage(buf: Buffer, opts: SafeImageOptions): Buffer | null {
  if (buf.length === 0 || buf.length > opts.maxInputBytes) return null;
  const kind = sniffImage(buf);
  // nativeImage decodifica in modo affidabile PNG e JPEG; il resto viene rifiutato.
  if (kind !== 'png' && kind !== 'jpeg') return null;
  let img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  if (width < 1 || height < 1 || width > 8000 || height > 8000) return null;
  const longest = Math.max(width, height);
  if (longest > opts.maxSide) {
    const scale = opts.maxSide / longest;
    img = img.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' });
  }
  const out = opts.output === 'png' ? img.toPNG() : img.toJPEG(88);
  return out.length > 0 ? out : null;
}

export function toDataUrl(buf: Buffer, mime: 'image/png' | 'image/jpeg'): string {
  return `data:${mime};base64,${buf.toString('base64')}`;
}
