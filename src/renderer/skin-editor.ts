// Editor di skin integrato: anteprima dal vivo sull'interfaccia vera, poi salvataggio/esportazione.
// Il renderer prepara solo una bozza: validazione e ricodifica delle immagini avvengono nel main.
import { SKIN_COLOR_KEYS, SKIN_FONTS, SKIN_IMAGE_KEYS, type NastroApi, type SkinColorKey, type SkinData, type SkinDraft, type SkinFont, type SkinImageKey } from '../shared/types';
import { applySkin } from './skin';

const LABELS: Record<SkinColorKey, string> = {
  panel: 'Pannello', panelEdge: 'Bordo e ombre', text: 'Testo', textDim: 'Testo secondario',
  lcdBg: 'Sfondo display', lcdText: 'Testo display', accent: 'Accento', accent2: 'Accento 2',
  button: 'Pulsanti', buttonText: 'Testo pulsanti', playlistBg: 'Sfondo playlist', playlistText: 'Testo playlist',
  playlistSelected: 'Selezione playlist', vizBar: 'Barre visualizzatore', vizPeak: 'Picchi visualizzatore', vizBg: 'Sfondo visualizzatore',
};
const IMAGE_LABELS: Record<SkinImageKey, string> = { panelTexture: 'Sfondo pannello', lcdTexture: 'Sfondo display', logo: 'Logo (barra del titolo)' };
const FONT_LABELS: Record<SkinFont, string> = { pixel: 'Pixel / console', mono: 'Monospazio', sans: 'Moderno', serif: 'Classico (serif)' };

export const DEFAULT_COLORS: Record<SkinColorKey, string> = {
  panel: '#2a2d34', panelEdge: '#121318', text: '#d9dce3', textDim: '#8a8f9c', lcdBg: '#0d1210', lcdText: '#ffb347',
  accent: '#ff8a1f', accent2: '#36d1c4', button: '#3a3e48', buttonText: '#e6e8ee', playlistBg: '#14161b',
  playlistText: '#9fe8c9', playlistSelected: '#2f4b6b', vizBar: '#36d1c4', vizPeak: '#ff8a1f', vizBg: '#0a0d0c',
};

const HEX_RE = /^#[0-9a-f]{6}$/i;

function hsl(h: number, s: number, l: number): string {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function hueOf(hex: string): { h: number; s: number } {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const l = (max + min) / 2;
  return { h: h * 60, s: d ? (d / (1 - Math.abs(2 * l - 1))) * 100 : 0 };
}

/** Genera una tavolozza completa e leggibile a partire da un solo colore. */
export function paletteFrom(base: string, mode: 'scura' | 'chiara'): Record<SkinColorKey, string> {
  const { h, s } = hueOf(base);
  const sat = Math.max(35, s);
  const h2 = h + 150;
  if (mode === 'scura') {
    return {
      panel: hsl(h, sat * 0.35, 18), panelEdge: hsl(h, sat * 0.4, 7), text: hsl(h, 25, 90), textDim: hsl(h, 15, 60),
      lcdBg: hsl(h, 40, 6), lcdText: hsl(h, 95, 68), accent: hsl(h, Math.max(70, sat), 58), accent2: hsl(h2, 75, 62),
      button: hsl(h, sat * 0.3, 27), buttonText: hsl(h, 20, 93), playlistBg: hsl(h, 35, 8), playlistText: hsl(h, 65, 78),
      playlistSelected: hsl(h, 45, 30), vizBar: hsl(h2, 75, 62), vizPeak: hsl(h, Math.max(70, sat), 62), vizBg: hsl(h, 40, 5),
    };
  }
  return {
    panel: hsl(h, sat * 0.45, 88), panelEdge: hsl(h, sat * 0.5, 45), text: hsl(h, 50, 15), textDim: hsl(h, 25, 40),
    lcdBg: hsl(h, 45, 14), lcdText: hsl(h, 90, 80), accent: hsl(h, Math.max(70, sat), 45), accent2: hsl(h2, 70, 38),
    button: hsl(h, sat * 0.4, 80), buttonText: hsl(h, 55, 15), playlistBg: hsl(h, 40, 97), playlistText: hsl(h, 60, 22),
    playlistSelected: hsl(h, 60, 82), vizBar: hsl(h, Math.max(70, sat), 55), vizPeak: hsl(h2, 70, 45), vizBg: hsl(h, 45, 10),
  };
}

function slugify(name: string): string {
  const s = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s.length >= 2 && s !== 'default' ? s : 'mia-skin';
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class SkinEditor {
  private draft: SkinDraft = this.blank();
  private idTouched = false;
  private colorInputs = new Map<SkinColorKey, HTMLInputElement>();

  constructor(
    private readonly api: NastroApi,
    private readonly currentSkinId: () => string,
    private readonly restore: () => Promise<void>,
    private readonly onInstalled: (id: string) => Promise<void>,
    private readonly onPreview: () => void,
  ) {
    this.build();
  }

  private blank(): SkinDraft {
    return { id: 'mia-skin', name: 'La mia skin', author: '', version: '1.0.0', font: 'pixel', colors: { ...DEFAULT_COLORS }, images: {} };
  }

  private preview(): void {
    const data: SkinData = { ...this.draft, colors: { ...this.draft.colors }, images: { ...this.draft.images } };
    applySkin(data);
    this.onPreview();
  }

  async open(): Promise<void> {
    await this.loadFrom(this.currentSkinId());
    const sel = $<HTMLSelectElement>('edBase');
    sel.replaceChildren();
    const add = (value: string, label: string) => {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = label;
      sel.append(o);
    };
    add('default', 'Grafite & Ambra (predefinita)');
    for (const s of await this.api.listSkins()) add(s.id, s.name);
    sel.value = this.currentSkinId();
    const deck = document.querySelector('.deck') as HTMLElement;
    $('editor').style.top = `${Math.round(deck.getBoundingClientRect().bottom)}px`;
    $('settings').hidden = true;
    $('editor').hidden = false;
  }

  private async close(): Promise<void> {
    $('editor').hidden = true;
    await this.restore();
  }

  private async loadFrom(id: string): Promise<void> {
    const d = this.blank();
    if (id !== 'default') {
      const skin = await this.api.getSkin(id);
      if (skin) {
        d.id = skin.id;
        d.name = skin.name;
        d.author = skin.author;
        d.version = skin.version;
        d.font = skin.font;
        d.colors = { ...DEFAULT_COLORS, ...skin.colors };
        d.images = { ...skin.images };
      }
    }
    // Cambiando il nome si crea una skin nuova; lasciandolo si aggiorna quella esistente (con conferma).
    this.idTouched = false;
    this.draft = d;
    this.syncInputs();
    this.preview();
  }

  private syncInputs(): void {
    $<HTMLInputElement>('edName').value = this.draft.name;
    $<HTMLInputElement>('edId').value = this.draft.id;
    $<HTMLInputElement>('edAuthor').value = this.draft.author;
    $<HTMLInputElement>('edVersion').value = this.draft.version;
    $<HTMLSelectElement>('edFont').value = this.draft.font;
    for (const [k, input] of this.colorInputs) {
      const v = (this.draft.colors[k] ?? DEFAULT_COLORS[k]).slice(0, 7);
      input.value = HEX_RE.test(v) ? v : DEFAULT_COLORS[k];
      (input.nextElementSibling as HTMLElement).textContent = input.value;
    }
    for (const key of SKIN_IMAGE_KEYS) {
      const img = $<HTMLImageElement>(`edImg-${key}`);
      const url = this.draft.images[key];
      if (url) {
        img.src = url;
        img.hidden = false;
      } else {
        img.removeAttribute('src');
        img.hidden = true;
      }
    }
  }

  private build(): void {
    const font = $<HTMLSelectElement>('edFont');
    for (const f of SKIN_FONTS) {
      const o = document.createElement('option');
      o.value = f;
      o.textContent = FONT_LABELS[f];
      font.append(o);
    }
    const grid = $('edColors');
    for (const k of SKIN_COLOR_KEYS) {
      const row = document.createElement('label');
      row.className = 'ed-color';
      const name = document.createElement('span');
      name.textContent = LABELS[k];
      const input = document.createElement('input');
      input.type = 'color';
      const hex = document.createElement('code');
      input.addEventListener('input', () => {
        this.draft.colors[k] = input.value;
        hex.textContent = input.value;
        this.preview();
      });
      row.append(name, input, hex);
      grid.append(row);
      this.colorInputs.set(k, input);
    }
    const imgs = $('edImages');
    for (const key of SKIN_IMAGE_KEYS) {
      const row = document.createElement('div');
      row.className = 'ed-image';
      const name = document.createElement('span');
      name.textContent = IMAGE_LABELS[key];
      const thumb = document.createElement('img');
      thumb.id = `edImg-${key}`;
      thumb.alt = '';
      thumb.hidden = true;
      const pick = document.createElement('button');
      pick.className = 'toggle';
      pick.textContent = 'SCEGLI\u2026';
      pick.addEventListener('click', async () => {
        const url = await this.api.editorPickImage();
        if (!url) return;
        this.draft.images[key] = url;
        this.syncInputs();
        this.preview();
      });
      const clear = document.createElement('button');
      clear.className = 'toggle';
      clear.textContent = '\u2715';
      clear.title = 'Rimuovi immagine';
      clear.addEventListener('click', () => {
        delete this.draft.images[key];
        this.syncInputs();
        this.preview();
      });
      row.append(name, thumb, pick, clear);
      imgs.append(row);
    }

    $('edName').addEventListener('input', () => {
      this.draft.name = $<HTMLInputElement>('edName').value;
      if (!this.idTouched) {
        this.draft.id = slugify(this.draft.name);
        $<HTMLInputElement>('edId').value = this.draft.id;
      }
    });
    $('edId').addEventListener('input', () => {
      this.idTouched = true;
      this.draft.id = $<HTMLInputElement>('edId').value.toLowerCase();
    });
    $('edAuthor').addEventListener('input', () => {
      this.draft.author = $<HTMLInputElement>('edAuthor').value;
    });
    $('edVersion').addEventListener('input', () => {
      this.draft.version = $<HTMLInputElement>('edVersion').value;
    });
    font.addEventListener('change', () => {
      this.draft.font = font.value as SkinFont;
      this.preview();
    });
    $('edBase').addEventListener('change', () => void this.loadFrom($<HTMLSelectElement>('edBase').value));
    const gen = (mode: 'scura' | 'chiara') => {
      this.draft.colors = paletteFrom($<HTMLInputElement>('edSeed').value, mode);
      this.syncInputs();
      this.preview();
    };
    $('edGenDark').addEventListener('click', () => gen('scura'));
    $('edGenLight').addEventListener('click', () => gen('chiara'));
    $('edRandom').addEventListener('click', () => {
      const seed = hsl(Math.random() * 360, 60 + Math.random() * 40, 45 + Math.random() * 15);
      $<HTMLInputElement>('edSeed').value = seed;
      gen(Math.random() < 0.7 ? 'scura' : 'chiara');
    });
    $('edReset').addEventListener('click', () => {
      this.draft.colors = { ...DEFAULT_COLORS };
      this.syncInputs();
      this.preview();
    });
    $('edClose').addEventListener('click', () => void this.close());
    $('edCancel').addEventListener('click', () => void this.close());
    $('edExport').addEventListener('click', () => void this.api.editorSave(this.draft, 'export'));
    $('edSave').addEventListener('click', async () => {
      const r = await this.api.editorSave(this.draft, 'install');
      if (r && typeof r === 'object') {
        $('editor').hidden = true;
        await this.onInstalled(r.id);
      }
    });
  }
}
