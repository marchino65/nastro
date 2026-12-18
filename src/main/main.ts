// Processo principale di Nastro: finestra, protocolli, IPC e hardening di Electron.
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell, type IpcMainInvokeEvent, type Session } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { hasAudioExtension, isAllowedCoverUrl, isAllowedServiceUrl, parseM3u, serializeM3u } from '../shared/validate';
import type { PlayerCommand, Settings, TrackInfo } from '../shared/types';
import { resolveLanguage, setLanguage, t } from '../shared/i18n';
import * as tray from './tray';
import * as updater from './updater';
import { getCover } from './covers';
import { getEntry, handleMediaRequest, registerPaths, scanFolder } from './media';
import { setNetSession } from './net-safe';
import * as radio from './radio';
import * as pkg from './packages';
import { editorPickImage, editorSave } from './skin-editor';
import { loadSessionPaths, loadSettings, saveSessionPaths, saveSettings } from './store';

const APP_ORIGIN = 'app://nastro';
const RENDERER_DIR = path.join(__dirname, 'renderer');
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "media-src 'self'",
  "worker-src blob:",
  "connect-src 'none'",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join('; ');

// Solo in sviluppo: cartella dati alternativa (usata dai test automatici).
if (!app.isPackaged && process.env.NASTRO_USER_DATA) app.setPath('userData', process.env.NASTRO_USER_DATA);

// Il sandbox di Chromium per tutti i renderer.
app.enableSandbox();

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let currentSettings: Settings | null = null;
let quitting = false;
let miniMode = false;
let normalBounds: Electron.Rectangle | null = null;

const MINI_HEIGHT = 96;

function applySettings(s: Settings): void {
  const prevLang = currentSettings?.language;
  currentSettings = s;
  setLanguage(resolveLanguage(s.language, app.getLocale()));
  tray.setTrayEnabled(s.tray);
  if (prevLang !== s.language) tray.updateTray();
}

function sendCommand(cmd: PlayerCommand): void {
  mainWindow?.webContents.send('player:command', cmd);
}

function setMiniMode(on: boolean): void {
  const win = mainWindow;
  if (!win || on === miniMode) return;
  miniMode = on;
  if (on) {
    normalBounds = win.getBounds();
    win.setMinimumSize(300, MINI_HEIGHT);
    win.setMaximumSize(900, MINI_HEIGHT);
    win.setBounds({ x: normalBounds.x, y: normalBounds.y, width: Math.max(300, Math.min(normalBounds.width, 440)), height: MINI_HEIGHT });
    win.setAlwaysOnTop(true);
  } else {
    win.setMaximumSize(900, 10000);
    win.setMinimumSize(440, 300);
    if (normalBounds) win.setBounds(normalBounds);
    win.setAlwaysOnTop(currentSettings?.alwaysOnTop ?? false);
  }
  tray.updateTray();
}

// ------------------------------------------------------------- protocollo app://

const STATIC_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

async function handleAppRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (url.host !== 'nastro') return new Response('not found', { status: 404 });
  const media = /^\/media\/([0-9a-f-]{36})$/.exec(url.pathname);
  if (media) return handleMediaRequest(req, media[1]!);
  const stream = /^\/stream\/([0-9a-f-]{36})$/.exec(url.pathname);
  if (stream) return radio.handleStreamRequest(stream[1]!);

  // File statici dell'interfaccia: solo dentro RENDERER_DIR e solo tipi noti.
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  const full = path.resolve(RENDERER_DIR, rel);
  if (!full.startsWith(RENDERER_DIR + path.sep)) return new Response('forbidden', { status: 403 });
  const type = STATIC_TYPES[path.extname(full)];
  if (!type) return new Response('not found', { status: 404 });
  try {
    const body = await fs.readFile(full);
    return new Response(body, {
      headers: {
        'Content-Type': type,
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Referrer-Policy': 'no-referrer',
      },
    });
  } catch {
    return new Response('not found', { status: 404 });
  }
}

// ------------------------------------------------------------- sessioni

function hardenUiSession(ses: Session): void {
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  // L'interfaccia non deve MAI parlare con la rete: solo app:// e data:/blob: locali.
  ses.webRequest.onBeforeRequest((details, cb) => {
    const ok = /^(app:\/\/nastro\/|data:|blob:app:\/\/nastro\/|devtools:)/.test(details.url);
    cb({ cancel: !ok });
  });
  ses.on('will-download', (e) => e.preventDefault());
  ses.setSpellCheckerEnabled(false);
  ses.protocol.handle('app', handleAppRequest);
}

function hardenNetSession(ses: Session): void {
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  // Difesa in profondità: anche a livello di sessione solo host in allowlist e solo HTTPS.
  ses.webRequest.onBeforeRequest((details, cb) => cb({ cancel: !isAllowedServiceUrl(details.url) }));
  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    const headers = { ...details.requestHeaders };
    delete headers.Cookie;
    delete headers.Referer;
    cb({ requestHeaders: headers });
  });
  ses.on('will-download', (e) => e.preventDefault());
}

// ------------------------------------------------------------- IPC sicuro

function assertTrustedSender(e: IpcMainInvokeEvent | Electron.IpcMainEvent): void {
  const url = e.senderFrame?.url ?? '';
  if (!mainWindow || e.sender !== mainWindow.webContents || !url.startsWith(`${APP_ORIGIN}/`)) {
    throw new Error('IPC da mittente non attendibile');
  }
}

function handle<A extends unknown[], R>(channel: string, fn: (win: BrowserWindow, ...args: A) => Promise<R> | R): void {
  ipcMain.handle(channel, async (e, ...args) => {
    assertTrustedSender(e);
    return fn(mainWindow!, ...(args as A));
  });
}

/** Esegue un'azione mostrando un errore leggibile invece di propagare eccezioni. */
async function withErrorBox<R>(title: string, fn: () => Promise<R>, fallback: R): Promise<R> {
  try {
    return await fn();
  } catch (err) {
    dialog.showErrorBox(title, err instanceof Error ? err.message.slice(0, 500) : t('err.unknown'));
    return fallback;
  }
}

const isStr = (v: unknown, max = 100): v is string => typeof v === 'string' && v.length <= max;
const isTokenList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 20000 && v.every((t) => isStr(t, 64));

function registerIpc(): void {
  handle('tracks:openFiles', async (win) => {
    const r = await dialog.showOpenDialog(win, {
      title: t('dlg.addTracks'),
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'flac', 'ogg', 'oga', 'opus', 'wav', 'm4a', 'aac', 'webm'] }],
    });
    return r.canceled ? [] : registerPaths(r.filePaths);
  });

  handle('tracks:openFolder', async (win) => {
    const r = await dialog.showOpenDialog(win, { title: t('dlg.addFolder'), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return [];
    return registerPaths(await scanFolder(r.filePaths[0]));
  });

  handle('tracks:addPaths', async (_win, paths: unknown) => {
    // Percorsi da drag & drop: accettati solo file audio regolari (controlli in registerPath).
    if (!Array.isArray(paths)) return [];
    const list = paths.filter((p): p is string => isStr(p, 1000));
    const out: string[] = [];
    for (const p of list.slice(0, 500)) {
      try {
        const st = await fs.lstat(p);
        if (st.isDirectory()) out.push(...(await scanFolder(p)));
        else if (hasAudioExtension(p)) out.push(p);
      } catch {
        // ignorato
      }
    }
    return registerPaths(out);
  });

  handle('cover:get', async (_win, token: unknown, allowOnline: unknown) => {
    if (!isStr(token, 64)) return null;
    return getCover(token, allowOnline === true);
  });

  handle('playlist:save', async (win, tokens: unknown) => {
    if (!isTokenList(tokens)) return false;
    const r = await dialog.showSaveDialog(win, { title: t('dlg.savePlaylist'), defaultPath: 'playlist.m3u8', filters: [{ name: 'Playlist M3U8', extensions: ['m3u8'] }] });
    if (r.canceled || !r.filePath) return false;
    const entries = tokens.map(getEntry).filter((e): e is NonNullable<typeof e> => !!e)
      .map((e) => ({ path: e.path, title: [e.info.artist, e.info.title].filter(Boolean).join(' - '), durationSec: e.info.durationSec }));
    await fs.writeFile(r.filePath, serializeM3u(entries), 'utf8');
    return true;
  });

  handle('playlist:load', async (win) => {
    const r = await dialog.showOpenDialog(win, { title: t('dlg.openPlaylist'), properties: ['openFile'], filters: [{ name: 'Playlist', extensions: ['m3u', 'm3u8'] }] });
    if (r.canceled || !r.filePaths[0]) return [];
    const file = r.filePaths[0];
    const st = await fs.stat(file);
    if (!st.isFile() || st.size > 5 * 1024 * 1024) return [];
    const base = path.dirname(file);
    const paths = parseM3u(await fs.readFile(file, 'utf8')).map((p) => (path.isAbsolute(p) ? p : path.resolve(base, p)));
    return registerPaths(paths);
  });

  handle('session:restore', async (): Promise<TrackInfo[]> => registerPaths(await loadSessionPaths()));
  handle('session:remember', async (_win, tokens: unknown) => {
    if (!isTokenList(tokens)) return;
    await saveSessionPaths(tokens.map((t) => getEntry(t)?.path).filter((p): p is string => !!p));
  });

  handle('settings:get', () => loadSettings());
  handle('settings:save', async (_win, s: unknown) => {
    const clean = await saveSettings(s);
    applySettings(clean);
    return clean;
  });

  handle('update:check', () => updater.checkForUpdate());
  handle('update:install', () => updater.downloadAndInstall((pct) => mainWindow?.webContents.send('update:progress', pct)));
  ipcMain.on('update:openPage', (e) => {
    assertTrustedSender(e);
    void updater.openReleasePage();
  });
  ipcMain.on('win:mini', (e, on: unknown) => {
    assertTrustedSender(e);
    setMiniMode(on === true);
  });
  ipcMain.on('player:state', (e, st: unknown) => {
    assertTrustedSender(e);
    if (typeof st !== 'object' || st === null) return;
    const { title, playing } = st as Record<string, unknown>;
    tray.updateTray({ title: typeof title === 'string' ? title.slice(0, 200) : '', playing: playing === true });
  });

  handle('skins:list', () => pkg.listSkins());
  handle('skins:get', (_win, id: unknown) => (isStr(id, 40) ? pkg.getSkin(id) : null));
  handle('skins:install', (win) => withErrorBox(t('err.skinInvalid'), () => pkg.installSkins(win), null));
  handle('editor:pickImage', (win) => withErrorBox(t('err.imageInvalid'), () => editorPickImage(win), null));
  handle('editor:save', (win, draft: unknown, mode: unknown) =>
    withErrorBox(t('err.skinInvalid'), () => editorSave(win, draft, mode === 'export' ? 'export' : 'install'), null));
  handle('skins:remove', (win, id: unknown) => (isStr(id, 40) ? pkg.removeSkin(win, id) : false));

  handle('plugins:list', () => pkg.listPlugins());
  handle('plugins:install', (win) => withErrorBox(t('err.pluginInvalid'), () => pkg.installPlugin(win), null));
  handle('plugins:setEnabled', (win, id: unknown, enabled: unknown) => (isStr(id, 40) && typeof enabled === 'boolean' ? pkg.setPluginEnabled(win, id, enabled) : false));
  handle('plugins:code', (_win, id: unknown) => (isStr(id, 40) ? pkg.getPluginCode(id) : null));
  handle('plugins:remove', (win, id: unknown) => (isStr(id, 40) ? pkg.removePlugin(win, id) : false));

  handle('radio:open', async (_win, url: unknown, name: unknown) => {
    try {
      return await radio.openStation(url, name);
    } catch (err) {
      return { error: err instanceof Error ? err.message.slice(0, 200) : t('err.streamUnreachable') };
    }
  });
  handle('radio:search', async (_win, q: unknown, cc: unknown) => {
    try {
      return await radio.searchStations(q, cc);
    } catch (err) {
      return { error: err instanceof Error ? err.message.slice(0, 200) : t('err.searchFailed') };
    }
  });
  handle('radio:favorites', () => radio.loadFavorites());
  handle('radio:saveFavorites', (_win, list: unknown) => radio.saveFavorites(list));
  ipcMain.on('radio:stop', (e) => {
    assertTrustedSender(e);
    radio.stopRadio();
  });
  radio.setTitleNotifier((token, title) => mainWindow?.webContents.send('radio:title', token, title));

  ipcMain.on('win:minimize', (e) => {
    assertTrustedSender(e);
    mainWindow?.minimize();
  });
  ipcMain.on('win:close', (e) => {
    assertTrustedSender(e);
    mainWindow?.close();
  });
  ipcMain.on('win:alwaysOnTop', (e, on: unknown) => {
    assertTrustedSender(e);
    if (!miniMode) mainWindow?.setAlwaysOnTop(on === true);
  });
  ipcMain.on('ui:error', (e, msg: unknown) => {
    assertTrustedSender(e);
    if (!app.isPackaged && process.env.NASTRO_DEV_SCREENSHOT) console.log(`[ui:error] ${String(msg)}`);
    if (mainWindow && typeof msg === 'string') {
      void dialog.showMessageBox(mainWindow, { type: 'error', message: msg.slice(0, 300) });
    }
  });
}

// ------------------------------------------------------------- finestra

async function createWindow(uiSession: Session): Promise<void> {
  const settings = await loadSettings();
  mainWindow = new BrowserWindow({
    icon: process.platform === 'darwin' ? undefined : path.join(__dirname, 'assets', 'tray@2x.png'),
    width: 440,
    height: 760,
    minWidth: 440,
    minHeight: 300,
    maxWidth: 900,
    frame: false,
    backgroundColor: '#1b1d22',
    title: 'Nastro',
    show: false,
    alwaysOnTop: settings.alwaysOnTop,
    webPreferences: {
      session: uiSession,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      spellcheck: false,
      devTools: !app.isPackaged,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  mainWindow.removeMenu();
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  // Con "chiudi nella tray" la X nasconde la finestra; si esce dal menu dell'icona.
  mainWindow.on('close', (e) => {
    if (!quitting && currentSettings?.closeToTray && tray.hasTray()) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });
  mainWindow.on('show', () => tray.updateTray());
  mainWindow.on('hide', () => tray.updateTray());
  await mainWindow.loadURL(`${APP_ORIGIN}/index.html`);

  // Solo in sviluppo: log della console e screenshot automatico per i test di fumo.
  if (!app.isPackaged && process.env.NASTRO_DEV_SCREENSHOT) {
    const win = mainWindow;
    win.webContents.on('console-message', (e) => console.log(`[renderer:${e.level}] ${e.message}`));
    if (process.env.NASTRO_DEV_JS) await win.webContents.executeJavaScript(process.env.NASTRO_DEV_JS).catch((err) => console.log('dev js error', err));
    if (process.env.NASTRO_DEV_DBLCLICK) {
      // Doppio clic "reale" (eventi di input attendibili) alle coordinate x,y
      const [x, y] = process.env.NASTRO_DEV_DBLCLICK.split(',').map(Number) as [number, number];
      setTimeout(() => {
        for (const clickCount of [1, 2]) {
          win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount });
          win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount });
        }
      }, 1500);
    }
    setTimeout(async () => {
      const img = await win.webContents.capturePage();
      await fs.writeFile(process.env.NASTRO_DEV_SCREENSHOT!, img.toPNG());
      app.quit();
    }, Number(process.env.NASTRO_DEV_DELAY ?? 4000));
  }
}

// Regole globali per ogni webContents: niente nuove finestre, navigazione, webview.
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    // Unico caso ammesso: link https verso MusicBrainz aperti nel browser di sistema.
    if (isAllowedCoverUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${APP_ORIGIN}/`)) e.preventDefault();
  });
  contents.on('will-redirect', (e, url) => {
    if (!url.startsWith(`${APP_ORIGIN}/`)) e.preventDefault();
  });
  contents.on('will-attach-webview', (e) => e.preventDefault());
});

app.on('second-instance', () => tray.showWindow());

app.on('before-quit', () => {
  quitting = true;
});
app.on('window-all-closed', () => app.quit());
// macOS: clic sull'icona nel Dock con la finestra nascosta.
app.on('activate', () => tray.showWindow());

app.whenReady().then(async () => {
  const uiSession = session.fromPartition('nastro-ui', { cache: false });
  const netSession = session.fromPartition('nastro-net', { cache: false });
  hardenUiSession(uiSession);
  hardenNetSession(netSession);
  setNetSession(netSession);
  // La sessione di default non viene usata: blocchiamo tutto per sicurezza.
  session.defaultSession.webRequest.onBeforeRequest((_d, cb) => cb({ cancel: true }));
  session.defaultSession.setSpellCheckerEnabled(false);
  netSession.setSpellCheckerEnabled(false);
  // macOS: menu dell'applicazione minimo (Esci con Cmd+Q, copia/incolla nei campi di testo).
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  } else {
    Menu.setApplicationMenu(null);
  }
  registerIpc();
  tray.initTray({ window: () => mainWindow, send: sendCommand, isMini: () => miniMode });
  applySettings(await loadSettings());
  await createWindow(uiSession);
});
