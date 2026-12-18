// HLS (HTTP Live Streaming) per la radio: parsing delle playlist .m3u8, demux dei segmenti
// MPEG-TS in audio "puro" (AAC ADTS o MP3) e lettura dei tag ID3 con il titolo in onda.
// Funzioni pure, testate in test/hls.test.ts.
import { cleanText } from './validate';
import { t } from './i18n';

export interface HlsVariant {
  url: string;
  bandwidth: number;
  codecs: string;
  audioOnly: boolean;
}

export interface HlsSegment {
  url: string;
  duration: number;
  seq: number;
}

export type HlsPlaylist =
  | { kind: 'master'; variants: HlsVariant[]; audioRenditions: string[] }
  | { kind: 'media'; targetDuration: number; segments: HlsSegment[]; endList: boolean; encrypted: boolean; mapUrl: string | null };

/** Legge una lista di attributi HLS: CHIAVE=valore,CHIAVE="valore, con virgole". */
export function parseAttributes(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out[m[1]!] = m[3] !== undefined ? m[3] : m[2]!;
  return out;
}

function resolve(ref: string, base: string): string | null {
  try {
    const u = new URL(ref.trim(), base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function parseHls(text: string, baseUrl: string): HlsPlaylist {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 5000);
  if (lines[0] !== '#EXTM3U') throw new Error(t('radio.hlsInvalid'));
  if (lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'))) {
    const variants: HlsVariant[] = [];
    const audioRenditions: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]!;
      if (l.startsWith('#EXT-X-MEDIA:')) {
        const a = parseAttributes(l.slice(13));
        if (a.TYPE === 'AUDIO' && a.URI) {
          const u = resolve(a.URI, baseUrl);
          if (u) audioRenditions.push(u);
        }
      } else if (l.startsWith('#EXT-X-STREAM-INF:')) {
        const a = parseAttributes(l.slice(18));
        const next = lines[i + 1];
        if (!next || next.startsWith('#')) continue;
        const u = resolve(next, baseUrl);
        if (!u) continue;
        const codecs = (a.CODECS ?? '').toLowerCase();
        const bw = Number(a.BANDWIDTH ?? 0);
        variants.push({ url: u, bandwidth: Number.isFinite(bw) ? bw : 0, codecs, audioOnly: !!codecs && !/avc|hvc|hev|vp0|av01/.test(codecs) });
      }
    }
    return { kind: 'master', variants: variants.slice(0, 50), audioRenditions: audioRenditions.slice(0, 10) };
  }
  let targetDuration = 6;
  let seq = 0;
  let duration = 0;
  let encrypted = false;
  let endList = false;
  let mapUrl: string | null = null;
  const segments: HlsSegment[] = [];
  for (const l of lines) {
    if (l.startsWith('#EXT-X-TARGETDURATION:')) targetDuration = Number(l.slice(22)) || 6;
    else if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) seq = Number(l.slice(22)) || 0;
    else if (l.startsWith('#EXTINF:')) duration = parseFloat(l.slice(8)) || 0;
    else if (l.startsWith('#EXT-X-KEY:')) {
      const a = parseAttributes(l.slice(11));
      if (a.METHOD && a.METHOD !== 'NONE') encrypted = true;
    } else if (l.startsWith('#EXT-X-MAP:')) {
      const a = parseAttributes(l.slice(11));
      if (a.URI) mapUrl = resolve(a.URI, baseUrl);
    } else if (l === '#EXT-X-ENDLIST') endList = true;
    else if (!l.startsWith('#')) {
      const u = resolve(l, baseUrl);
      if (u) segments.push({ url: u, duration, seq });
      seq++;
      duration = 0;
    }
  }
  return { kind: 'media', targetDuration: Math.min(30, Math.max(1, targetDuration)), segments: segments.slice(-500), endList, encrypted, mapUrl };
}

/** Sceglie la variante migliore: prima solo-audio, poi la banda più alta fino a 512 kbit/s. */
export function pickVariant(p: Extract<HlsPlaylist, { kind: 'master' }>): string | null {
  if (p.audioRenditions.length) return p.audioRenditions[0]!;
  const pool = p.variants.filter((v) => v.audioOnly).length ? p.variants.filter((v) => v.audioOnly) : p.variants;
  if (!pool.length) return null;
  const sorted = [...pool].sort((a, b) => a.bandwidth - b.bandwidth);
  const ok = sorted.filter((v) => v.bandwidth <= 512000);
  return (ok.length ? ok[ok.length - 1]! : sorted[0]!).url;
}

// ------------------------------------------------------------- ID3

function id3Size(b: Uint8Array, o: number): number {
  return ((b[o]! & 0x7f) << 21) | ((b[o + 1]! & 0x7f) << 14) | ((b[o + 2]! & 0x7f) << 7) | (b[o + 3]! & 0x7f);
}

function decodeId3Text(b: Uint8Array): string {
  const enc = b[0];
  const body = b.subarray(1);
  let s: string;
  if (enc === 1 || enc === 2) s = new TextDecoder(enc === 1 ? 'utf-16' : 'utf-16be').decode(body);
  else if (enc === 3) s = new TextDecoder('utf-8').decode(body);
  else s = new TextDecoder('latin1').decode(body);
  return s.replace(/\0+$/, '').split('\0')[0] ?? '';
}

/** Rimuove i tag ID3v2 in testa al segmento e ne estrae "Artista - Titolo" se presente. */
export function stripId3(buf: Uint8Array): { data: Uint8Array; title: string | null } {
  let off = 0;
  let artist = '';
  let title = '';
  while (buf.length - off >= 10 && buf[off] === 0x49 && buf[off + 1] === 0x44 && buf[off + 2] === 0x33) {
    const ver = buf[off + 3]!;
    const size = id3Size(buf, off + 6);
    const end = Math.min(buf.length, off + 10 + size + (buf[off + 5]! & 0x10 ? 10 : 0));
    let p = off + 10;
    while (ver >= 3 && p + 10 <= end) {
      const id = String.fromCharCode(buf[p]!, buf[p + 1]!, buf[p + 2]!, buf[p + 3]!);
      const fsize = ver === 4 ? id3Size(buf, p + 4) : ((buf[p + 4]! << 24) | (buf[p + 5]! << 16) | (buf[p + 6]! << 8) | buf[p + 7]!) >>> 0;
      if (!/^[A-Z0-9]{4}$/.test(id) || fsize <= 0 || p + 10 + fsize > end) break;
      const frame = buf.subarray(p + 10, p + 10 + fsize);
      if (id === 'TIT2') title = decodeId3Text(frame);
      else if (id === 'TPE1') artist = decodeId3Text(frame);
      p += 10 + fsize;
    }
    off = end;
  }
  const t = cleanText([artist, title].filter(Boolean).join(' - '), 200);
  return { data: buf.subarray(off), title: t || null };
}

// ------------------------------------------------------------- MPEG-TS

/**
 * Estrae il flusso audio (AAC ADTS o MP3) da segmenti MPEG-TS consecutivi.
 * Lo stato (PID audio, PES in corso) resta valido tra un segmento e l'altro.
 */
export class TsAudioDemuxer {
  private pmtPid = -1;
  private audioPid = -1;
  codec: 'aac' | 'mp3' | null = null;
  private pesHeaderPending = false;

  push(seg: Uint8Array): Uint8Array[] {
    const out: Uint8Array[] = [];
    let start = 0;
    while (start < seg.length && seg[start] !== 0x47) start++;
    for (let o = start; o + 188 <= seg.length; o += 188) {
      if (seg[o] !== 0x47) continue;
      const pusi = (seg[o + 1]! & 0x40) !== 0;
      const pid = ((seg[o + 1]! & 0x1f) << 8) | seg[o + 2]!;
      const afc = (seg[o + 3]! >> 4) & 3;
      let p = o + 4;
      if (afc === 2 || afc === 0) continue;
      if (afc === 3) p += 1 + seg[p]!;
      if (p >= o + 188) continue;
      const payload = seg.subarray(p, o + 188);
      if (pid === 0 && pusi) this.parsePat(payload);
      else if (pid === this.pmtPid && pusi) this.parsePmt(payload);
      else if (pid === this.audioPid) {
        let data = payload;
        if (pusi) {
          // Inizio di un PES: 00 00 01 id len(2) flag(2) hdrlen(1)
          if (data.length >= 9 && data[0] === 0 && data[1] === 0 && data[2] === 1) {
            const hdl = data[8]!;
            data = data.subarray(Math.min(data.length, 9 + hdl));
          } else {
            this.pesHeaderPending = true;
            continue;
          }
        } else if (this.pesHeaderPending) continue;
        this.pesHeaderPending = false;
        if (data.length) out.push(data);
      }
    }
    return out;
  }

  private section(payload: Uint8Array): Uint8Array | null {
    const ptr = payload[0]!;
    const s = payload.subarray(1 + ptr);
    if (s.length < 8) return null;
    const len = ((s[1]! & 0x0f) << 8) | s[2]!;
    return s.subarray(0, Math.min(s.length, 3 + len));
  }

  private parsePat(payload: Uint8Array): void {
    const s = this.section(payload);
    if (!s) return;
    for (let i = 8; i + 4 <= s.length - 4; i += 4) {
      const prog = (s[i]! << 8) | s[i + 1]!;
      if (prog !== 0) {
        this.pmtPid = ((s[i + 2]! & 0x1f) << 8) | s[i + 3]!;
        return;
      }
    }
  }

  private parsePmt(payload: Uint8Array): void {
    const s = this.section(payload);
    if (!s || s.length < 12) return;
    const pil = ((s[10]! & 0x0f) << 8) | s[11]!;
    for (let i = 12 + pil; i + 5 <= s.length - 4;) {
      const type = s[i]!;
      const pid = ((s[i + 1]! & 0x1f) << 8) | s[i + 2]!;
      const esl = ((s[i + 3]! & 0x0f) << 8) | s[i + 4]!;
      if (type === 0x0f && this.audioPid < 0) {
        this.audioPid = pid;
        this.codec = 'aac';
      } else if ((type === 0x03 || type === 0x04) && this.audioPid < 0) {
        this.audioPid = pid;
        this.codec = 'mp3';
      }
      i += 5 + esl;
    }
  }
}

export type SegmentFormat = 'ts' | 'aac' | 'mp3' | 'fmp4' | null;

/** Riconosce il formato di un segmento dai primi byte. */
export function detectSegmentFormat(buf: Uint8Array): SegmentFormat {
  const { data } = stripId3(buf);
  if (data.length >= 188 * 2 && data[0] === 0x47 && data[188] === 0x47) return 'ts';
  if (data.length >= 2 && data[0] === 0xff && (data[1]! & 0xf6) === 0xf0) return 'aac'; // ADTS
  if (data.length >= 2 && data[0] === 0xff && (data[1]! & 0xe0) === 0xe0) return 'mp3';
  if (data.length >= 8) {
    const box = String.fromCharCode(data[4]!, data[5]!, data[6]!, data[7]!);
    if (box === 'ftyp' || box === 'moof' || box === 'styp' || box === 'sidx') return 'fmp4';
  }
  return null;
}
