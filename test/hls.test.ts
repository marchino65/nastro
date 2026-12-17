import { describe, expect, it } from 'vitest';
import { TsAudioDemuxer, detectSegmentFormat, parseAttributes, parseHls, pickVariant, stripId3 } from '../src/shared/hls';

describe('parseHls', () => {
  it('legge una master playlist e preferisce la variante solo audio', () => {
    const p = parseHls('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,CODECS="avc1.4d401f,mp4a.40.2"\nvideo.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.5"\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=128000,CODECS="mp4a.40.2"\nhigh.m3u8\n', 'https://r.example.com/live/play.m3u8');
    expect(p.kind).toBe('master');
    if (p.kind === 'master') expect(pickVariant(p)).toBe('https://r.example.com/live/high.m3u8');
  });
  it('usa la traccia audio alternativa se presente', () => {
    const p = parseHls('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="it",URI="audio/it.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=900000,AUDIO="a"\nv.m3u8\n', 'https://r.example.com/x/');
    if (p.kind === 'master') expect(pickVariant(p)).toBe('https://r.example.com/x/audio/it.m3u8');
  });
  it('legge una media playlist live con sequenza, cifratura e segmenti non validi', () => {
    const p = parseHls('#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXT-X-MEDIA-SEQUENCE:500\n#EXTINF:10,\nseg500.aac\n#EXTINF:10,\njavascript:alert(1)\n#EXTINF:10,\nhttps://cdn.example.com/seg502.aac\n', 'https://r.example.com/live/a.m3u8');
    expect(p.kind).toBe('media');
    if (p.kind !== 'media') return;
    expect(p.targetDuration).toBe(10);
    expect(p.segments).toEqual([
      { url: 'https://r.example.com/live/seg500.aac', duration: 10, seq: 500 },
      { url: 'https://cdn.example.com/seg502.aac', duration: 10, seq: 502 },
    ]);
    expect(p.encrypted).toBe(false);
    const enc = parseHls('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k"\n#EXTINF:4,\na.ts\n', 'https://r.example.com/');
    expect(enc.kind === 'media' && enc.encrypted).toBe(true);
  });
  it('rifiuta testo che non è HLS', () => {
    expect(() => parseHls('<html>', 'https://x.example.com/')).toThrow();
  });
  it('gestisce attributi tra virgolette', () => {
    expect(parseAttributes('BANDWIDTH=1,CODECS="mp4a.40.2,avc1",NAME="a b"')).toEqual({ BANDWIDTH: '1', CODECS: 'mp4a.40.2,avc1', NAME: 'a b' });
  });
});

describe('ID3 e formati', () => {
  function id3(frames: [string, string][]): Buffer {
    const body = Buffer.concat(frames.map(([id, text]) => {
      const data = Buffer.concat([Buffer.from([3]), Buffer.from(text, 'utf8')]);
      const h = Buffer.alloc(10);
      h.write(id, 0, 'latin1');
      h.writeUInt32BE(data.length, 4);
      return Buffer.concat([h, data]);
    }));
    const sz = body.length;
    const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (sz >> 21) & 0x7f, (sz >> 14) & 0x7f, (sz >> 7) & 0x7f, sz & 0x7f]);
    return Buffer.concat([head, body]);
  }
  it('estrae artista e titolo e rimuove il tag', () => {
    const adts = Buffer.from([0xff, 0xf1, 0x50, 0x80, 0x01, 0x7f, 0xfc]);
    const r = stripId3(Buffer.concat([id3([['TPE1', 'Artista'], ['TIT2', 'Brano\u202e']]), adts]));
    expect(r.title).toBe('Artista - Brano');
    expect(Buffer.from(r.data)).toEqual(adts);
    expect(detectSegmentFormat(Buffer.concat([id3([['TIT2', 'x']]), adts]))).toBe('aac');
  });
  it('non si blocca su dati corrotti', () => {
    const bad = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f, 1, 2, 3]);
    expect(() => stripId3(bad)).not.toThrow();
    expect(new TsAudioDemuxer().push(Buffer.alloc(1000, 0x47))).toBeInstanceOf(Array);
    expect(detectSegmentFormat(Buffer.from('<html></html>'))).toBeNull();
  });
});
