import { describe, expect, it } from 'vitest';
import {
  escapeLucene,
  isAllowedCoverUrl,
  isSafeArchiveEntryName,
  parseM3u,
  sanitizeSettings,
  sniffImage,
  validatePluginManifest,
  validateSkinManifest,
} from '../src/shared/validate';

describe('isSafeArchiveEntryName (zip-slip)', () => {
  it.each(['skin.json', 'texture.png', 'miaskin/skin.json', 'miaskin/'])('accetta %s', (n) => {
    expect(isSafeArchiveEntryName(n)).toBe(true);
  });
  it.each([
    '../evil.js', '..', 'a/../../x', '/etc/passwd', 'C:/Windows/x.js', 'c:evil', 'a\\..\\b', 'a/b/c.json',
    'evil.', ' spazio.json', '.hidden', 'a//b', '', 'x\0y', '/',
  ])('rifiuta %j', (n) => {
    expect(isSafeArchiveEntryName(n)).toBe(false);
  });
});

describe('isAllowedCoverUrl', () => {
  it('accetta solo HTTPS verso host consentiti', () => {
    expect(isAllowedCoverUrl('https://musicbrainz.org/ws/2/release-group/?query=x')).toBe(true);
    expect(isAllowedCoverUrl('https://coverartarchive.org/release-group/x/front-500')).toBe(true);
    expect(isAllowedCoverUrl('https://ia800300.us.archive.org/1/items/x.jpg')).toBe(true);
  });
  it.each([
    'http://musicbrainz.org/',
    'https://musicbrainz.org.evil.com/',
    'https://evilarchive.org/',
    'https://user:pw@musicbrainz.org/',
    'https://musicbrainz.org:8443/',
    'file:///C:/Windows/win.ini',
    'javascript:alert(1)',
    'https://127.0.0.1/',
    'non un url',
  ])('rifiuta %s', (u) => {
    expect(isAllowedCoverUrl(u)).toBe(false);
  });
});

describe('sniffImage', () => {
  it('riconosce i magic bytes', () => {
    expect(sniffImage(Buffer.from('89504e470d0a1a0a0000000d', 'hex'))).toBe('png');
    expect(sniffImage(Buffer.from('ffd8ffe000104a4649460001', 'hex'))).toBe('jpeg');
    expect(sniffImage(Buffer.from('<svg onload=alert(1)>   '))).toBeNull();
    expect(sniffImage(Buffer.from('<html><script>x</script>'))).toBeNull();
  });
});

describe('validateSkinManifest', () => {
  const base = { id: 'prova', name: 'Prova', version: '1.0.0' };
  it('accetta una skin valida', () => {
    const m = validateSkinManifest({ ...base, colors: { accent: '#FF0000' }, images: { logo: 'logo.png' } });
    expect(m.colors.accent).toBe('#ff0000');
  });
  it('rifiuta iniezioni CSS nei colori', () => {
    expect(() => validateSkinManifest({ ...base, colors: { accent: 'red; background:url(https://evil)' } })).toThrow();
    expect(() => validateSkinManifest({ ...base, colors: { accent: 'url(x)' } })).toThrow();
  });
  it('rifiuta campi e percorsi non ammessi', () => {
    expect(() => validateSkinManifest({ ...base, css: 'body{}' })).toThrow();
    expect(() => validateSkinManifest({ ...base, images: { logo: '../../x.png' } })).toThrow();
    expect(() => validateSkinManifest({ ...base, images: { logo: 'x.svg' } })).toThrow();
    expect(() => validateSkinManifest({ ...base, id: '../x' })).toThrow();
    expect(() => validateSkinManifest({ ...base, id: 'default' })).toThrow();
  });
  it('ripulisce i testi', () => {
    expect(validateSkinManifest({ ...base, name: 'A\u202eB\u0007' }).name).toBe('AB');
  });
});

describe('validatePluginManifest', () => {
  it('accetta solo visualizer con plugin.js', () => {
    expect(validatePluginManifest({ id: 'abc', name: 'X', version: '1.0.0', type: 'visualizer' }).main).toBe('plugin.js');
    expect(() => validatePluginManifest({ id: 'abc', name: 'X', version: '1.0.0', type: 'native' })).toThrow();
    expect(() => validatePluginManifest({ id: 'abc', name: 'X', version: '1.0.0', type: 'visualizer', main: '../main.js' })).toThrow();
    expect(() => validatePluginManifest({ id: 'abc', name: 'X', version: '1.0.0', type: 'visualizer', permissions: ['fs'] })).toThrow();
  });
});

describe('sanitizeSettings', () => {
  it('limita i valori e scarta tipi errati', () => {
    const s = sanitizeSettings({ volume: 7, eqGainsDb: [99, -99, 0, 0, 0, 0, 0, 0, 0, 0], skinId: '../../x', visualizer: 'plugin:../x', repeat: 'boh', enabledPlugins: ['ok-1', 3, '../x'] });
    expect(s.volume).toBe(1);
    expect(s.eqGainsDb[0]).toBe(12);
    expect(s.eqGainsDb[1]).toBe(-12);
    expect(s.skinId).toBe('default');
    expect(s.visualizer).toBe('bars');
    expect(s.repeat).toBe('off');
    expect(s.enabledPlugins).toEqual(['ok-1']);
    expect(sanitizeSettings('spazzatura').volume).toBe(0.8);
    expect(sanitizeSettings(JSON.parse('{"__proto__":{"x":1}}')).volume).toBe(0.8);
  });
});

describe('parseM3u', () => {
  it('tiene solo percorsi locali', () => {
    const text = '\uFEFF#EXTM3U\r\n#EXTINF:10,X\r\nC:\\Musica\\a.mp3\r\nhttp://evil/x.mp3\r\nfile:///etc/passwd\r\n\\\\server\\share\\b.mp3\r\nrel/c.flac\r\n';
    expect(parseM3u(text)).toEqual(['C:\\Musica\\a.mp3', 'rel/c.flac']);
  });
});

describe('escapeLucene', () => {
  it('neutralizza la sintassi di query', () => {
    expect(escapeLucene('AC/DC "Back" (in) Black*')).toBe('AC\\/DC \\"Back\\" \\(in\\) Black\\*');
  });
});
