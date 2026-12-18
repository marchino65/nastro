// Icona nell'area di notifica (accanto all'orologio) con i comandi del lettore.
import { Menu, Tray, nativeImage, type BrowserWindow } from 'electron';
import path from 'node:path';
import { t } from '../shared/i18n';
import type { PlayerCommand, PlayerState } from '../shared/types';

let tray: Tray | null = null;
let state: PlayerState = { title: '', playing: false };
let getWindow: () => BrowserWindow | null = () => null;
let send: (cmd: PlayerCommand) => void = () => undefined;
let isMini: () => boolean = () => false;

export function initTray(opts: { window: () => BrowserWindow | null; send: (cmd: PlayerCommand) => void; isMini: () => boolean }): void {
  getWindow = opts.window;
  send = opts.send;
  isMini = opts.isMini;
}

export function hasTray(): boolean {
  return !!tray && !tray.isDestroyed();
}

export function showWindow(): void {
  const win = getWindow();
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function toggleWindow(): void {
  const win = getWindow();
  if (!win) return;
  if (win.isVisible() && !win.isMinimized() && win.isFocused()) win.hide();
  else showWindow();
}

function rebuild(): void {
  if (!hasTray()) return;
  const win = getWindow();
  const visible = !!win && win.isVisible();
  const menu = Menu.buildFromTemplate([
    { label: state.title ? state.title.slice(0, 60) : t('tray.nothing'), enabled: false },
    { type: 'separator' },
    { label: state.playing ? t('tray.pause') : t('tray.play'), click: () => send('toggle') },
    { label: t('tray.stop'), click: () => send('stop') },
    { label: t('tray.next'), click: () => send('next') },
    { label: t('tray.prev'), click: () => send('prev') },
    { type: 'separator' },
    { label: t('tray.mini'), type: 'checkbox', checked: isMini(), click: () => {
      showWindow();
      send('mini');
    } },
    { label: visible ? t('tray.hide') : t('tray.show'), click: () => (visible ? win?.hide() : showWindow()) },
    { type: 'separator' },
    { label: t('tray.quit'), role: 'quit' },
  ]);
  tray!.setContextMenu(menu);
  tray!.setToolTip(state.title ? `Nastro \u2014 ${state.title}`.slice(0, 120) : 'Nastro');
}

export function setTrayEnabled(on: boolean): void {
  if (on && !hasTray()) {
    const file = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png';
    const img = nativeImage.createFromPath(path.join(__dirname, 'assets', file));
    if (process.platform === 'darwin') img.setTemplateImage(true);
    tray = new Tray(img);
    // Windows/Linux: clic sinistro mostra/nasconde. macOS: il clic apre il menu.
    if (process.platform !== 'darwin') tray.on('click', toggleWindow);
    rebuild();
  } else if (!on && hasTray()) {
    tray!.destroy();
    tray = null;
  }
}

export function updateTray(next?: PlayerState): void {
  if (next) state = next;
  rebuild();
}
