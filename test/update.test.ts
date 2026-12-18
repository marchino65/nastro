import { describe, expect, it } from 'vitest';
import { compareVersions, isAllowedUpdateUrl, isReleasePageUrl, parseLatestRelease } from '../src/shared/update';
import { isAllowedServiceUrl } from '../src/shared/validate';
import { resolveLanguage, setLanguage, t } from '../src/shared/i18n';
import { STRINGS_EN, STRINGS_IT } from '../src/shared/strings';

const sha = 'a'.repeat(64);
const release = (over: Record<string, unknown> = {}) => ({
  tag_name: 'v2.0.0',
  html_url: 'https://github.com/marchino65/nastro/releases/tag/v2.0.0',
  draft: false,
  prerelease: false,
  body: 'Novità\r\n\u202Etesto\u0007',
  assets: [
    { name: 'Nastro-Setup-2.0.0.exe', state: 'uploaded', size: 90_000_000, digest: `sha256:${sha}`,
      browser_download_url: 'https://github.com/marchino65/nastro/releases/download/v2.0.0/Nastro-Setup-2.0.0.exe' },
  ],
  ...over,
});

describe('aggiornamenti', () => {
  it('confronta le versioni', () => {
    expect(compareVersions('2.0.0', '1.1.1')).toBeGreaterThan(0);
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v1.1.1', '1.1.1')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0);
    expect(compareVersions('rotto', '1.0.0')).toBeLessThan(0);
  });

  it('propone l\'installer solo con impronta e URL corretti', () => {
    const u = parseLatestRelease(release(), '1.1.1', 'nsis')!;
    expect(u.version).toBe('2.0.0');
    expect(u.asset?.sha256).toBe(sha);
    expect(u.notes).toBe('Novità\ntesto');
    // portatile e Mac: solo avviso
    expect(parseLatestRelease(release(), '1.1.1', 'portable')!.asset).toBeNull();
    expect(parseLatestRelease(release(), '1.1.1', 'mac')!.asset).toBeNull();
    // senza digest, con URL di un altro repo o con dimensione assurda: niente installazione automatica
    const a = release().assets[0]!;
    expect(parseLatestRelease(release({ assets: [{ ...a, digest: undefined }] }), '1.1.1', 'nsis')!.asset).toBeNull();
    expect(parseLatestRelease(release({ assets: [{ ...a, browser_download_url: 'https://github.com/evil/nastro/releases/download/v2.0.0/Nastro-Setup-2.0.0.exe' }] }), '1.1.1', 'nsis')!.asset).toBeNull();
    expect(parseLatestRelease(release({ assets: [{ ...a, size: 10 }] }), '1.1.1', 'nsis')!.asset).toBeNull();
    expect(parseLatestRelease(release({ assets: [{ ...a, digest: 'sha1:abc' }] }), '1.1.1', 'nsis')!.asset).toBeNull();
  });

  it('ignora release vecchie, bozze, pre-release e dati non validi', () => {
    expect(parseLatestRelease(release(), '2.0.0', 'nsis')).toBeNull();
    expect(parseLatestRelease(release({ draft: true }), '1.0.0', 'nsis')).toBeNull();
    expect(parseLatestRelease(release({ prerelease: true }), '1.0.0', 'nsis')).toBeNull();
    expect(parseLatestRelease(release({ tag_name: 'v2.0.0-beta' }), '1.0.0', 'nsis')).toBeNull();
    expect(parseLatestRelease(null, '1.0.0', 'nsis')).toBeNull();
    expect(parseLatestRelease(release({ html_url: 'https://evil.example/' }), '1.0.0', 'nsis')!.pageUrl).toBe('https://github.com/marchino65/nastro/releases');
  });

  it('consente solo gli URL di GitHub di questo progetto', () => {
    expect(isAllowedUpdateUrl('https://api.github.com/repos/marchino65/nastro/releases/latest')).toBe(true);
    expect(isAllowedUpdateUrl('https://api.github.com/repos/marchino65/nastro/issues')).toBe(false);
    expect(isAllowedUpdateUrl('https://api.github.com/user')).toBe(false);
    expect(isAllowedUpdateUrl('https://github.com/marchino65/nastro/releases/download/v2.0.0/x.exe')).toBe(true);
    expect(isAllowedUpdateUrl('https://github.com/other/repo/releases/download/v1/x.exe')).toBe(false);
    expect(isAllowedUpdateUrl('http://github.com/marchino65/nastro/releases/download/v2.0.0/x.exe')).toBe(false);
    expect(isAllowedUpdateUrl('https://release-assets.githubusercontent.com/x')).toBe(true);
    expect(isAllowedUpdateUrl('https://evil.githubusercontent.com.example/x')).toBe(false);
    expect(isAllowedServiceUrl('https://api.github.com/repos/marchino65/nastro/releases/latest')).toBe(true);
    expect(isReleasePageUrl('https://github.com/marchino65/nastro/releases/tag/v2.0.0')).toBe(true);
    expect(isReleasePageUrl('https://github.com/marchino65/nastro/releases/tag/v2.0.0/../../x')).toBe(false);
    expect(isReleasePageUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('traduzioni', () => {
  it('sceglie la lingua', () => {
    expect(resolveLanguage('auto', 'it-IT')).toBe('it');
    expect(resolveLanguage('auto', 'en-US')).toBe('en');
    expect(resolveLanguage('auto', 'de')).toBe('en');
    expect(resolveLanguage('it', 'en-US')).toBe('it');
  });
  it('ha tutte le chiavi in entrambe le lingue, con gli stessi segnaposto', () => {
    for (const k of Object.keys(STRINGS_IT) as (keyof typeof STRINGS_IT)[]) {
      expect(STRINGS_EN[k], k).toBeTruthy();
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(vars(STRINGS_EN[k]), k).toBe(vars(STRINGS_IT[k]));
    }
  });
  it('sostituisce i segnaposto', () => {
    setLanguage('en');
    expect(t('u.available', { version: '2.0.0' })).toBe('Nastro 2.0.0 is available');
    setLanguage('it');
    expect(t('u.available', { version: '2.0.0' })).toBe('È disponibile Nastro 2.0.0');
  });
});
