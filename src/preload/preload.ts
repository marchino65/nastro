// Preload: espone al renderer un'API minima e tipizzata tramite contextBridge.
// Nessun accesso diretto a ipcRenderer, Node o al filesystem.
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { NastroApi, PlayerCommand, PlayerState, Settings, SkinDraft, StationInfo } from '../shared/types';

const COMMANDS: readonly PlayerCommand[] = ['toggle', 'stop', 'next', 'prev', 'mini'];

const TOKEN_RE = /^[0-9a-f-]{36}$/;

const api: NastroApi = {
  openFiles: () => ipcRenderer.invoke('tracks:openFiles'),
  openFolder: () => ipcRenderer.invoke('tracks:openFolder'),
  addDroppedFiles: (files: File[]) => {
    const paths = Array.from(files).slice(0, 500).map((f) => {
      try {
        return webUtils.getPathForFile(f);
      } catch {
        return '';
      }
    }).filter(Boolean);
    return ipcRenderer.invoke('tracks:addPaths', paths);
  },
  mediaUrl: (token: string) => (TOKEN_RE.test(token) ? `app://nastro/media/${token}` : ''),
  getCover: (token: string, allowOnline: boolean) => ipcRenderer.invoke('cover:get', String(token), allowOnline === true),
  savePlaylist: (tokens: string[]) => ipcRenderer.invoke('playlist:save', Array.from(tokens, String)),
  loadPlaylist: () => ipcRenderer.invoke('playlist:load'),
  restoreSession: () => ipcRenderer.invoke('session:restore'),
  rememberSession: (tokens: string[]) => ipcRenderer.invoke('session:remember', Array.from(tokens, String)),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (s: Settings) => ipcRenderer.invoke('settings:save', s),
  listSkins: () => ipcRenderer.invoke('skins:list'),
  getSkin: (id: string) => ipcRenderer.invoke('skins:get', String(id)),
  installSkin: () => ipcRenderer.invoke('skins:install'),
  removeSkin: (id: string) => ipcRenderer.invoke('skins:remove', String(id)),
  editorPickImage: () => ipcRenderer.invoke('editor:pickImage'),
  editorSave: (draft: SkinDraft, mode: 'install' | 'export') => ipcRenderer.invoke('editor:save', draft, mode === 'export' ? 'export' : 'install'),
  listPlugins: () => ipcRenderer.invoke('plugins:list'),
  installPlugin: () => ipcRenderer.invoke('plugins:install'),
  setPluginEnabled: (id: string, enabled: boolean) => ipcRenderer.invoke('plugins:setEnabled', String(id), enabled === true),
  getPluginCode: (id: string) => ipcRenderer.invoke('plugins:code', String(id)),
  removePlugin: (id: string) => ipcRenderer.invoke('plugins:remove', String(id)),
  radioOpen: (url: string, name?: string) => ipcRenderer.invoke('radio:open', String(url).slice(0, 2000), String(name ?? '').slice(0, 200)),
  radioStreamUrl: (token: string) => (TOKEN_RE.test(token) ? `app://nastro/stream/${token}` : ''),
  radioStop: () => ipcRenderer.send('radio:stop'),
  radioSearch: (query: string, countryCode: string) => ipcRenderer.invoke('radio:search', String(query).slice(0, 80), String(countryCode).slice(0, 2)),
  radioFavorites: () => ipcRenderer.invoke('radio:favorites'),
  radioSaveFavorites: (list: StationInfo[]) => ipcRenderer.invoke('radio:saveFavorites', JSON.parse(JSON.stringify(list))),
  onRadioTitle: (cb: (token: string, title: string) => void) => {
    ipcRenderer.removeAllListeners('radio:title');
    ipcRenderer.on('radio:title', (_e, token: unknown, title: unknown) => {
      if (typeof token === 'string' && typeof title === 'string') cb(token, title.slice(0, 200));
    });
  },
  windowMinimize: () => ipcRenderer.send('win:minimize'),
  windowClose: () => ipcRenderer.send('win:close'),
  setAlwaysOnTop: (on: boolean) => ipcRenderer.send('win:alwaysOnTop', on === true),
  showError: (message: string) => ipcRenderer.send('ui:error', String(message).slice(0, 300)),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openReleasePage: () => ipcRenderer.send('update:openPage'),
  onUpdateProgress: (cb: (pct: number) => void) => {
    ipcRenderer.removeAllListeners('update:progress');
    ipcRenderer.on('update:progress', (_e, pct: unknown) => {
      if (typeof pct === 'number' && Number.isFinite(pct)) cb(Math.max(0, Math.min(100, Math.round(pct))));
    });
  },
  setMiniMode: (on: boolean) => ipcRenderer.send('win:mini', on === true),
  onPlayerCommand: (cb: (cmd: PlayerCommand) => void) => {
    ipcRenderer.removeAllListeners('player:command');
    ipcRenderer.on('player:command', (_e, cmd: unknown) => {
      if (COMMANDS.includes(cmd as PlayerCommand)) cb(cmd as PlayerCommand);
    });
  },
  reportPlayerState: (state: PlayerState) =>
    ipcRenderer.send('player:state', { title: String(state.title).slice(0, 200), playing: state.playing === true }),
};

contextBridge.exposeInMainWorld('nastro', Object.freeze(api));
