import { describe, expect, it } from 'vitest';
import {
  IcyDemuxer,
  isHlsPlaylist,
  isPlaylistType,
  isPrivateIp,
  normalizeAudioType,
  parseIcyTitle,
  parseStreamPlaylist,
  sanitizeStation,
  sanitizeStations,
  validateStreamUrl,
} from '../src/shared/radio';
import { isAllowedServiceUrl } from '../src/shared/validate';

describe('isPrivateIp', () => {
  it.each(['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.1', '172.31.255.255', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', '::ffff:192.168.0.1', '::ffff:7f00:1', 'ff02::1', '2001:db8::1'])('privato: %s', (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });
  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '93.184.216.34', '2a00:1450:4001::1', '::ffff:8.8.8.8'])('pubblico: %s', (ip) => {
    expect(isPrivateIp(ip)).toBe(false);
  });
});

describe('validateStreamUrl', () => {
  it.each(['https://icecast.example.com/radio.mp3', 'http://stream.example.it:8000/live', 'https://8.8.8.8/x'])('accetta %s', (u) => {
    expect(validateStreamUrl(u).ok).toBe(true);
  });
  it.each([
    'file:///C:/Windows/win.ini', 'javascript:alert(1)', 'ftp://example.com/a.mp3', 'smb://server/share',
    'http://localhost:8000/', 'http://127.0.0.1/', 'http://192.168.1.10:8000/stream', 'http://[::1]/', 'http://169.254.169.254/latest/meta-data',
    'http://router.local/', 'http://nas.lan/', 'http://intranet/', 'https://user:pw@example.com/', 'http://2130706433/', 'http://0x7f000001/', 'non un url',
  ])('rifiuta %s', (u) => {
    expect(validateStreamUrl(u).ok).toBe(false);
  });
});

describe('parseStreamPlaylist', () => {
  it('legge M3U e PLS e scarta il resto', () => {
    expect(parseStreamPlaylist('#EXTM3U\n#EXTINF:-1,Radio\nhttp://a.example.com/s\nfile:///etc/passwd\n\\\\server\\x\n')).toEqual(['http://a.example.com/s']);
    expect(parseStreamPlaylist('[playlist]\nNumberOfEntries=2\nFile1=https://b.example.com/1\nTitle1=Uno\nFile2=javascript:alert(1)\nVersion=2')).toEqual(['https://b.example.com/1']);
  });
  it('riconosce HLS e i tipi di playlist', () => {
    expect(isHlsPlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:6\nseg1.ts')).toBe(true);
    expect(isPlaylistType('audio/x-mpegurl', 'https://x/a')).toBe(true);
    expect(isPlaylistType('audio/x-scpls', 'https://x/a')).toBe(true);
    expect(isPlaylistType('text/plain', 'https://x/radio.pls')).toBe(true);
    expect(isPlaylistType('audio/mpeg', 'https://x/radio.mp3')).toBe(false);
  });
});

describe('normalizeAudioType', () => {
  it('accetta solo audio', () => {
    expect(normalizeAudioType('audio/mpeg')).toBe('audio/mpeg');
    expect(normalizeAudioType('audio/aacp; charset=x')).toBe('audio/aac');
    expect(normalizeAudioType('application/ogg')).toBe('audio/ogg');
    expect(normalizeAudioType('text/html')).toBeNull();
    expect(normalizeAudioType('application/javascript')).toBeNull();
    expect(normalizeAudioType('')).toBeNull();
  });
});

describe('ICY', () => {
  it('estrae e ripulisce il titolo', () => {
    expect(parseIcyTitle("StreamTitle='Artista - Brano';StreamUrl='';")).toBe('Artista - Brano');
    expect(parseIcyTitle("StreamTitle='<script>\u202e\u0007x';")).toBe('<script>x');
    expect(parseIcyTitle('niente')).toBeNull();
  });
  it('separa audio e metadati anche spezzati in più blocchi', () => {
    const titles: string[] = [];
    const d = new IcyDemuxer(4, (t) => titles.push(t));
    const meta = Buffer.from("StreamTitle='Ciao';");
    const padded = Buffer.alloc(32);
    meta.copy(padded);
    const all = Buffer.concat([Buffer.from([1, 2, 3, 4]), Buffer.from([2]), padded, Buffer.from([5, 6, 7, 8]), Buffer.from([0]), Buffer.from([9])]);
    const audio: number[] = [];
    for (let i = 0; i < all.length; i += 3) for (const part of d.push(all.subarray(i, i + 3))) audio.push(...part);
    expect(audio).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(titles).toEqual(['Ciao']);
  });
});

describe('stazioni', () => {
  it('normalizza i dati del catalogo', () => {
    const s = sanitizeStation({ name: 'Radio <b>Uno</b>\u202e', url: 'http://x.example.com/a', url_resolved: 'https://y.example.com/b', country: 'Italy', bitrate: 128, codec: 'MP3', tags: 'pop' });
    expect(s).toEqual({ name: 'Radio <b>Uno</b>', url: 'https://y.example.com/b', country: 'Italy', codec: 'MP3', bitrate: 128, tags: 'pop' });
    expect(sanitizeStation({ name: 'Locale', url: 'http://192.168.1.5/stream' })).toBeNull();
    expect(sanitizeStation({ name: 'File', url: 'file:///C:/x.mp3' })).toBeNull();
    expect(sanitizeStations([{ name: 'A', url: 'https://a.example.com' }, { name: 'A2', url: 'https://a.example.com' }, 'x']).length).toBe(1);
  });
  it('consente solo i server ufficiali di Radio Browser', () => {
    expect(isAllowedServiceUrl('https://de1.api.radio-browser.info/json/stations')).toBe(true);
    expect(isAllowedServiceUrl('http://de1.api.radio-browser.info/json')).toBe(false);
    expect(isAllowedServiceUrl('https://api.radio-browser.info.evil.com/')).toBe(false);
  });
});
