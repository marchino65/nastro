// Applicazione delle skin: solo variabili CSS con valori già validati (colori esadecimali, data URL PNG).
import { SKIN_COLOR_KEYS, type SkinData } from '../shared/types';

const COLOR_RE = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
const PNG_DATA_RE = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;

const FONTS: Record<string, string> = {
  pixel: '"Lucida Console", Consolas, Menlo, Monaco, "Courier New", monospace',
  mono: 'Consolas, Menlo, "SF Mono", "Courier New", monospace',
  sans: '"Segoe UI", -apple-system, "Helvetica Neue", Tahoma, Verdana, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
};

export function applySkin(skin: SkinData | null): void {
  const root = document.documentElement.style;
  for (const k of SKIN_COLOR_KEYS) root.removeProperty(`--c-${k}`);
  root.removeProperty('--img-panel');
  root.removeProperty('--img-lcd');
  root.removeProperty('--font-lcd');
  const logo = document.getElementById('skinLogo') as HTMLImageElement;
  logo.hidden = true;
  logo.removeAttribute('src');
  if (!skin) return;

  for (const k of SKIN_COLOR_KEYS) {
    const v = skin.colors[k];
    if (typeof v === 'string' && COLOR_RE.test(v)) root.setProperty(`--c-${k}`, v);
  }
  const font = FONTS[skin.font];
  if (font) root.setProperty('--font-lcd', font);
  const img = (v: string | undefined) => (typeof v === 'string' && PNG_DATA_RE.test(v) ? `url("${v}")` : null);
  const panel = img(skin.images.panelTexture);
  if (panel) root.setProperty('--img-panel', panel);
  const lcd = img(skin.images.lcdTexture);
  if (lcd) root.setProperty('--img-lcd', lcd);
  if (skin.images.logo && PNG_DATA_RE.test(skin.images.logo)) {
    logo.src = skin.images.logo;
    logo.hidden = false;
  }
}

export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
