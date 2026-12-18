// Interfaccia di Nastro. Tutto il testo proveniente da file/tag viene inserito con textContent (mai innerHTML).
import { EQ_BANDS_HZ, EQ_MAX_DB, EQ_MIN_DB, type NastroApi, type RadioInfo, type Settings, type StationInfo, type TrackInfo, type UpdateCheckResult } from '../shared/types';
import { AudioEngine, EQ_PRESETS } from './audio';
import { PluginHost } from './plugin-host';
import { applySkin, cssVar } from './skin';
import { SkinEditor } from './skin-editor';
import { APP_VERSION, CREDITS, ELECTRON_VERSION, LICENSE_TEXT } from './generated/credits';
import { BuiltinVisualizer, type BuiltinMode, type VizColors } from './visualizer';
import { getLanguage as getLang, resolveLanguage, setLanguage, t as tr } from '../shared/i18n';
import { PRESET_NAMES_EN } from '../shared/strings';
import { applyI18n } from './i18n-dom';

declare global {
  interface Window {
    nastro: NastroApi;
  }
}

const api = window.nastro;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ------------------------------------------------------------- stato
let settings: Settings;
let playlist: TrackInfo[] = [];
let current = -1;
let selected = new Set<number>();
let lastClicked = -1;
let showRemaining = false;
let seeking = false;
let shuffleHistory: number[] = [];
let coverRequest = 0;
// Radio web
let radioInfo: RadioInfo | null = null;
let radioTitle = '';
let favorites: StationInfo[] = [];
let searchResults: StationInfo[] = [];
let radioTab: 'fav' | 'search' = 'fav';
let radioRequest = 0;
let radioOffset = -1; // posizione iniziale dello stream: il tempo mostrato parte da 00:00

const engine = new AudioEngine();
const audio = engine.el;

// ------------------------------------------------------------- utilità
function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function displayName(t: TrackInfo): string {
  return t.artist ? `${t.artist} - ${t.title}` : t.title;
}

let saveTimer: number | undefined;
function persistSettings(): void {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    settings = await api.saveSettings(settings);
  }, 300);
}

let sessionTimer: number | undefined;
function persistSession(): void {
  window.clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(() => void api.rememberSession(playlist.map((t) => t.token)), 800);
}

// ------------------------------------------------------------- display
let titleText = '';
function setTitle(text: string): void {
  titleText = text;
  reportState();
  const span = $('title');
  span.textContent = text;
  const box = span.parentElement!;
  box.classList.remove('scroll');
  requestAnimationFrame(() => {
    if (span.scrollWidth > box.clientWidth) box.classList.add('scroll');
  });
}

function updateTime(): void {
  const d = Number.isFinite(audio.duration) ? audio.duration : playlist[current]?.durationSec ?? 0;
  if (radioInfo) {
    if (radioOffset < 0 && !audio.paused && audio.currentTime > 0) radioOffset = audio.currentTime;
    $('time').textContent = fmtTime(radioOffset < 0 ? 0 : audio.currentTime - radioOffset);
    return;
  }
  $('time').textContent = showRemaining && d ? `-${fmtTime(d - audio.currentTime)}` : fmtTime(audio.currentTime);
  if (!seeking && d > 0) ($('seek') as HTMLInputElement).value = String(Math.round((audio.currentTime / d) * 1000));
}

let lastReported = '';
/** Comunica al processo principale titolo e stato, per il menu e il suggerimento dell'icona nella tray. */
function reportState(): void {
  const playing = !audio.paused && !audio.ended;
  const key = `${playing ? 1 : 0}${titleText}`;
  if (key === lastReported) return;
  lastReported = key;
  api.reportPlayerState({ title: current >= 0 || radioInfo ? titleText : '', playing });
}

function updateStateIcon(): void {
  reportState();
  const playing = !audio.paused && !audio.ended;
  $('state').textContent = playing ? '\u25B6' : audio.currentTime > 0 && current >= 0 ? '\u2759\u2759' : '\u25A0';
  $('btnPlay').textContent = playing ? '\u23F8' : '\u25B6';
  document.body.classList.toggle('playing', playing);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
}

function updateFlags(): void {
  $('fEq').classList.toggle('on', settings.eqEnabled);
  $('fShuf').classList.toggle('on', settings.shuffle);
  $('fRep').classList.toggle('on', settings.repeat !== 'off');
  $('fRep').textContent = settings.repeat === 'one' ? 'REP1' : 'REP';
  $('tShuf').classList.toggle('on', settings.shuffle);
  $('tRep').classList.toggle('on', settings.repeat !== 'off');
  $('tRep').textContent = tr(settings.repeat === 'off' ? 'tg.repeatOff' : settings.repeat === 'all' ? 'tg.repeatAll' : 'tg.repeatOne');
  $('tEq').classList.toggle('on', !$('eqPanel').hidden);
  $('tPl').classList.toggle('on', !$('plPanel').hidden);
  $('tRadio').classList.toggle('on', !$('radioPanel').hidden);
  $('eqOn').classList.toggle('on', settings.eqEnabled);
  $('eqOn').textContent = tr(settings.eqEnabled ? 'eq.on' : 'eq.off');
}

async function showCover(t: TrackInfo | undefined): Promise<void> {
  const req = ++coverRequest;
  const img = $('coverImg') as HTMLImageElement;
  img.hidden = true;
  img.removeAttribute('src');
  $('coverEmpty').hidden = false;
  $('coverEmpty').textContent = '\u266B';
  if (!t) return;
  const url = await api.getCover(t.token, settings.onlineCovers).catch(() => null);
  if (req !== coverRequest || !url || !/^data:image\/(jpeg|png);base64,/.test(url)) return;
  img.src = url;
  img.hidden = false;
  $('coverEmpty').hidden = true;
  if ('mediaSession' in navigator && navigator.mediaSession.metadata) {
    navigator.mediaSession.metadata.artwork = [{ src: url, sizes: '600x600', type: url.startsWith('data:image/png') ? 'image/png' : 'image/jpeg' }];
  }
}

// ------------------------------------------------------------- riproduzione
async function playIndex(i: number): Promise<void> {
  const t = playlist[i];
  if (!t) return;
  leaveRadio();
  current = i;
  const url = api.mediaUrl(t.token);
  if (!url) return;
  audio.src = url;
  setTitle(`${i + 1}. ${displayName(t)}${t.durationSec ? ` (${fmtTime(t.durationSec)})` : ''}`);
  const kbps = t.bitrateKbps ? `${t.bitrateKbps} kbps` : '--- kbps';
  const khz = t.sampleRateHz ? `${Math.round(t.sampleRateHz / 100) / 10} kHz` : '-- kHz';
  $('techInfo').textContent = `${kbps} \u00B7 ${khz}${t.album ? ` \u00B7 ${t.album}` : ''}`;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album });
  }
  renderPlaylist();
  $('plList').querySelector('li.cur')?.scrollIntoView({ block: 'nearest' });
  void showCover(t);
  try {
    await engine.play();
  } catch {
    // file non decodificabile: passa al successivo
    if (playlist.length > 1) setTimeout(() => void next(true), 300);
  }
}

function pickShuffle(): number {
  if (playlist.length <= 1) return 0;
  let n = current;
  while (n === current) n = Math.floor(Math.random() * playlist.length);
  return n;
}

async function next(auto = false): Promise<void> {
  if (radioInfo) return stepStation(1);
  if (!playlist.length) return;
  if (auto && settings.repeat === 'one' && current >= 0) return playIndex(current);
  let n: number;
  if (settings.shuffle) {
    if (current >= 0) shuffleHistory.push(current);
    n = pickShuffle();
  } else {
    n = current + 1;
    if (n >= playlist.length) {
      if (auto && settings.repeat === 'off') {
        stop();
        return;
      }
      n = 0;
    }
  }
  return playIndex(n);
}

async function prev(): Promise<void> {
  if (radioInfo) return stepStation(-1);
  if (!playlist.length) return;
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  if (settings.shuffle && shuffleHistory.length) return playIndex(shuffleHistory.pop()!);
  return playIndex(current <= 0 ? playlist.length - 1 : current - 1);
}

function togglePlay(): void {
  if (radioInfo) {
    // Una radio in pausa si ricollega "in diretta" invece di riprendere dal buffer vecchio
    if (audio.paused) void playStation({ url: radioInfo.url, name: radioInfo.name });
    else stop();
    return;
  }
  if (current < 0) {
    if (playlist.length) void playIndex(selected.size ? Math.min(...selected) : 0);
    return;
  }
  if (audio.paused) void engine.play().catch(() => undefined);
  else audio.pause();
}

function stop(): void {
  if (radioInfo) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    api.radioStop();
    updateStateIcon();
    return;
  }
  audio.pause();
  if (current >= 0) audio.currentTime = 0;
  updateStateIcon();
  updateTime();
}

// ------------------------------------------------------------- radio web
function leaveRadio(): void {
  if (!radioInfo) return;
  radioInfo = null;
  radioTitle = '';
  api.radioStop();
  ($('seek') as HTMLInputElement).disabled = false;
  renderRadioList();
}

function setRadioStatus(text: string, kind: '' | 'warn' | 'err' = ''): void {
  const el = $('radioStatus');
  el.textContent = text;
  el.className = `radio-status${kind ? ` ${kind}` : ''}`;
}

function showRadioTitle(): void {
  if (!radioInfo) return;
  setTitle(radioTitle ? `${radioInfo.name} \u2014 ${radioTitle}` : radioInfo.name);
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: radioTitle || radioInfo.name, artist: radioTitle ? radioInfo.name : 'Radio', album: tr('r.webRadio') });
  }
}

async function playStation(st: { url: string; name: string }): Promise<void> {
  const req = ++radioRequest;
  setRadioStatus(tr('r.connecting'));
  setTitle(tr('r.connectingTo', { name: st.name || st.url }));
  const r = await api.radioOpen(st.url, st.name);
  if (req !== radioRequest) return;
  if ('error' in r) {
    setRadioStatus(r.error, 'err');
    setTitle(radioInfo ? radioInfo.name : tr('r.unreachable'));
    return;
  }
  const url = api.radioStreamUrl(r.token);
  if (!url) return;
  if (current >= 0) {
    current = -1;
    renderPlaylist();
  }
  radioInfo = r;
  radioTitle = '';
  radioOffset = -1;
  audio.src = url;
  ($('seek') as HTMLInputElement).disabled = true;
  ($('seek') as HTMLInputElement).value = '0';
  showRadioTitle();
  $('techInfo').textContent = `RADIO \u00B7 ${r.bitrateKbps ? `${r.bitrateKbps} kbps` : '--- kbps'} \u00B7 ${r.codec} \u00B7 ${r.secure ? '\u{1F512} HTTPS' : '\u26A0 HTTP'}`;
  ($('radioUrl') as HTMLInputElement).value = r.url;
  if (r.secure) setRadioStatus(tr('r.onAir', { name: r.name }));
  else setRadioStatus(tr('r.insecure'), 'warn');
  // Copertina: icona radio
  coverRequest++;
  ($('coverImg') as HTMLImageElement).hidden = true;
  $('coverEmpty').hidden = false;
  $('coverEmpty').textContent = '\u{1F4FB}';
  renderRadioList();
  try {
    await engine.play();
  } catch {
    if (req === radioRequest) setRadioStatus(tr('r.cannotPlay'), 'err');
  }
}

function stepStation(dir: number): Promise<void> {
  if (!favorites.length || !radioInfo) return Promise.resolve();
  const i = favorites.findIndex((f) => f.url === radioInfo!.url);
  const n = i < 0 ? 0 : (i + dir + favorites.length) % favorites.length;
  return playStation(favorites[n]!);
}

function isFavorite(url: string): boolean {
  return favorites.some((f) => f.url === url);
}

async function toggleFavorite(st: StationInfo): Promise<void> {
  const list = isFavorite(st.url) ? favorites.filter((f) => f.url !== st.url) : [...favorites, st];
  favorites = await api.radioSaveFavorites(list);
  renderRadioList();
}

function renderRadioList(): void {
  const list = $('radioList');
  const items = radioTab === 'fav' ? favorites : searchResults;
  const frag = document.createDocumentFragment();
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = tr(radioTab === 'fav' ? 'r.noFav' : 'r.searchHint');
    frag.append(li);
  }
  items.forEach((st, i) => {
    const li = document.createElement('li');
    li.dataset.index = String(i);
    if (radioInfo && radioInfo.url === st.url) li.classList.add('cur');
    const n = document.createElement('span');
    n.className = 'n';
    n.textContent = `${i + 1}.`;
    const t = document.createElement('span');
    t.className = 't';
    t.textContent = st.name;
    t.title = `${st.name}\n${[st.country, st.codec, st.bitrate ? `${st.bitrate} kbps` : '', st.tags].filter(Boolean).join(' \u00B7 ')}\n${st.url}\n${tr('r.itemHint')}`;
    const badge = document.createElement('span');
    const https = st.url.startsWith('https:');
    badge.className = `badge${https ? '' : ' http'}`;
    badge.textContent = `${st.bitrate ? `${st.bitrate}k ` : ''}${https ? '\u{1F512}' : '\u26A0 HTTP'}`;
    const play = document.createElement('button');
    play.className = 'rbtn';
    play.textContent = '\u25B6';
    play.title = tr('r.listenBtn');
    play.addEventListener('click', (e) => {
      e.stopPropagation();
      void playStation(st);
    });
    const fav = document.createElement('button');
    fav.className = `rbtn${isFavorite(st.url) ? ' on' : ''}`;
    fav.textContent = radioTab === 'fav' ? '\u2715' : isFavorite(st.url) ? '\u2605' : '\u2606';
    fav.title = tr(radioTab === 'fav' ? 'r.removeFav' : 'r.fav');
    fav.addEventListener('click', (e) => {
      e.stopPropagation();
      void toggleFavorite(st);
    });
    li.append(n, t, badge, play, fav);
    li.addEventListener('dblclick', () => void playStation(st));
    frag.append(li);
  });
  list.replaceChildren(frag);
}

async function runRadioSearch(): Promise<void> {
  setRadioStatus(tr('r.searching'));
  const r = await api.radioSearch(($('radioQuery') as HTMLInputElement).value, ($('radioIt') as HTMLInputElement).checked ? 'IT' : '');
  if ('error' in r) {
    setRadioStatus(r.error, 'err');
    return;
  }
  searchResults = r;
  setRadioStatus(r.length ? tr('r.found', { n: r.length }) : tr('r.noneFound'));
  renderRadioList();
}

function setRadioTab(tab: 'fav' | 'search'): void {
  radioTab = tab;
  $('radioTabFav').classList.toggle('on', tab === 'fav');
  $('radioTabSearch').classList.toggle('on', tab === 'search');
  $('radioSearchRow').hidden = tab !== 'search';
  renderRadioList();
  if (tab === 'search' && !searchResults.length) void runRadioSearch();
}

function bindRadio(): void {
  $('tRadio').addEventListener('click', () => {
    const show = $('radioPanel').hidden;
    $('radioPanel').hidden = !show;
    if (show) $('plPanel').hidden = true;
    updateFlags();
  });
  const go = () => {
    const url = ($('radioUrl') as HTMLInputElement).value.trim();
    if (url) void playStation({ url, name: '' });
  };
  $('radioGo').addEventListener('click', go);
  $('radioUrl').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
  });
  $('radioFav').addEventListener('click', async () => {
    if (radioInfo && !isFavorite(radioInfo.url)) {
      await toggleFavorite({ name: radioInfo.name, url: radioInfo.url, country: '', codec: radioInfo.codec, bitrate: radioInfo.bitrateKbps, tags: '' });
      if (isFavorite(radioInfo.url)) setRadioStatus(tr('r.favAdded', { name: radioInfo.name }));
      else setRadioStatus(tr('r.favFailed'), 'err');
    } else if (!radioInfo) {
      setRadioStatus(tr('r.favFirst'), 'warn');
    }
  });
  $('radioTabFav').addEventListener('click', () => setRadioTab('fav'));
  $('radioTabSearch').addEventListener('click', () => setRadioTab('search'));
  $('radioSearch').addEventListener('click', () => void runRadioSearch());
  $('radioQuery').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void runRadioSearch();
  });
  api.onRadioTitle((token, title) => {
    if (!radioInfo || radioInfo.token !== token) return;
    radioTitle = title;
    showRadioTitle();
  });
}

// ------------------------------------------------------------- playlist
function addTracks(tracks: TrackInfo[], playFirst = false): void {
  const known = new Set(playlist.map((t) => t.token));
  const fresh = tracks.filter((t) => !known.has(t.token));
  const start = playlist.length;
  playlist.push(...fresh);
  renderPlaylist();
  persistSession();
  if ((playFirst || current < 0) && fresh.length && audio.paused && current < 0) void playIndex(start);
}

function renderPlaylist(): void {
  const list = $('plList');
  const filter = ($('plFilter') as HTMLInputElement).value.trim().toLowerCase();
  const frag = document.createDocumentFragment();
  let total = 0;
  playlist.forEach((t, i) => {
    total += t.durationSec;
    const name = displayName(t);
    if (filter && !`${name} ${t.album} ${t.fileName}`.toLowerCase().includes(filter)) return;
    const li = document.createElement('li');
    li.dataset.index = String(i);
    li.draggable = !filter;
    if (selected.has(i)) li.classList.add('sel');
    if (i === current) li.classList.add('cur');
    const n = document.createElement('span');
    n.className = 'n';
    n.textContent = `${i + 1}.`;
    const tt = document.createElement('span');
    tt.className = 't';
    tt.textContent = name;
    tt.title = `${name}\n${t.album}\n${t.fileName}\n${tr('pl.itemHint')}`;
    const d = document.createElement('span');
    d.className = 'd';
    d.textContent = t.durationSec ? fmtTime(t.durationSec) : '';
    li.append(n, tt, d);
    frag.append(li);
  });
  list.replaceChildren(frag);
  $('plTotal').textContent = tr('pl.count', { n: playlist.length, time: fmtTime(total) });
}

function refreshSelection(): void {
  for (const li of $('plList').children) {
    const i = Number((li as HTMLElement).dataset.index);
    li.classList.toggle('sel', selected.has(i));
  }
}

function removeSelected(): void {
  if (!selected.size) return;
  const curToken = playlist[current]?.token;
  playlist = playlist.filter((_, i) => !selected.has(i));
  selected = new Set();
  current = curToken ? playlist.findIndex((t) => t.token === curToken) : -1;
  if (current < 0 && curToken) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    setTitle(tr('pl.noTrack'));
    void showCover(undefined);
    updateStateIcon();
  }
  shuffleHistory = [];
  renderPlaylist();
  persistSession();
}

function moveItem(from: number, to: number): void {
  if (from === to || from < 0 || to < 0 || from >= playlist.length || to > playlist.length) return;
  const curToken = playlist[current]?.token;
  const [item] = playlist.splice(from, 1);
  playlist.splice(to > from ? to - 1 : to, 0, item!);
  current = curToken ? playlist.findIndex((t) => t.token === curToken) : -1;
  selected = new Set();
  renderPlaylist();
  persistSession();
}

function sortPlaylist(by: string): void {
  const curToken = playlist[current]?.token;
  const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  if (by === 'shuffle') {
    for (let i = playlist.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [playlist[i], playlist[j]] = [playlist[j]!, playlist[i]!];
    }
  } else {
    const key = (t: TrackInfo) => (by === 'artist' ? `${t.artist}\u0000${t.album}\u0000${t.title}` : by === 'album' ? `${t.album}\u0000${t.title}` : by === 'file' ? t.fileName : t.title);
    playlist.sort((a, b) => cmp(key(a), key(b)));
  }
  current = curToken ? playlist.findIndex((t) => t.token === curToken) : -1;
  selected = new Set();
  renderPlaylist();
  persistSession();
}

// ------------------------------------------------------------- equalizzatore
function buildEq(): void {
  const wrap = $('eqSliders');
  const mk = (label: string, value: number, onInput: (v: number) => void, cls = '') => {
    const band = document.createElement('div');
    band.className = `band ${cls}`;
    const db = document.createElement('span');
    db.className = 'db';
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(EQ_MIN_DB);
    input.max = String(EQ_MAX_DB);
    input.step = '0.5';
    input.value = String(value);
    const lab = document.createElement('span');
    lab.textContent = label;
    const show = () => {
      const v = Number(input.value);
      db.textContent = `${v > 0 ? '+' : ''}${v}`;
    };
    input.addEventListener('input', () => {
      show();
      onInput(Number(input.value));
    });
    input.addEventListener('dblclick', () => {
      input.value = '0';
      show();
      onInput(0);
    });
    show();
    band.append(db, input, lab);
    return band;
  };
  wrap.replaceChildren(
    mk('PRE', settings.eqPreampDb, (v) => {
      settings.eqPreampDb = v;
      applyEq();
    }, 'preamp'),
    ...EQ_BANDS_HZ.map((hz, i) =>
      mk(hz >= 1000 ? `${hz / 1000}K` : String(hz), settings.eqGainsDb[i] ?? 0, (v) => {
        settings.eqGainsDb[i] = v;
        ($('eqPreset') as HTMLSelectElement).value = '';
        applyEq();
      }),
    ),
  );
}

function applyEq(): void {
  engine.setEq(settings.eqEnabled, settings.eqPreampDb, settings.eqGainsDb);
  updateFlags();
  persistSettings();
}

function presetLabel(name: string): string {
  return getLang() === 'en' ? PRESET_NAMES_EN[name] ?? name : name;
}

let presetsBound = false;
function setupEqPresets(): void {
  const sel = $('eqPreset') as HTMLSelectElement;
  sel.replaceChildren();
  const opt0 = document.createElement('option');
  opt0.value = '';
  opt0.textContent = tr('eq.preset');
  sel.append(opt0);
  // Gruppi nel menu a tendina, nell'ordine di EQ_PRESETS
  const starts: Record<string, string> = { Rock: tr('eq.groupGenres'), 'Bassi +': tr('eq.groupListening'), 'Radio Vintage': tr('eq.groupFx') };
  let target: HTMLElement = sel;
  for (const name of Object.keys(EQ_PRESETS)) {
    const g = starts[name];
    if (g) {
      const og = document.createElement('optgroup');
      og.label = g;
      sel.append(og);
      target = og;
    }
    const o = document.createElement('option');
    o.value = name;
    o.textContent = presetLabel(name);
    target.append(o);
  }
  if (presetsBound) return;
  presetsBound = true;
  sel.addEventListener('change', () => {
    const p = EQ_PRESETS[sel.value];
    if (!p) return;
    settings.eqGainsDb = [...p];
    // Preamplificazione automatica per evitare la distorsione con i preset molto spinti
    settings.eqPreampDb = -Math.round(Math.max(0, ...p) / 2);
    buildEq();
    applyEq();
  });
}

// ------------------------------------------------------------- visualizzatore
let builtinViz: BuiltinVisualizer;
const pluginHost = new PluginHost((msg) => {
  api.showError(msg);
  settings.visualizer = 'bars';
  persistSettings();
  resetVizCanvas();
});
const freqData = new Uint8Array(engine.analyser.frequencyBinCount);
const waveData = new Uint8Array(engine.analyser.fftSize);
let vizColors: VizColors = { bar: '#36d1c4', peak: '#ff8a1f', bg: '#0a0d0c' };

function refreshVizColors(): void {
  vizColors = { bar: cssVar('--c-vizBar') || vizColors.bar, peak: cssVar('--c-vizPeak') || vizColors.peak, bg: cssVar('--c-vizBg') || vizColors.bg };
}

function newCanvas(): HTMLCanvasElement {
  const old = $('viz') as HTMLCanvasElement;
  const c = document.createElement('canvas');
  c.id = 'viz';
  c.width = old.width;
  c.height = old.height;
  old.replaceWith(c);
  return c;
}

function resetVizCanvas(): void {
  pluginHost.stop();
  builtinViz = new BuiltinVisualizer(newCanvas());
}

async function startVisualizer(): Promise<void> {
  pluginHost.stop();
  const v = settings.visualizer;
  if (v.startsWith('plugin:')) {
    const id = v.slice(7);
    const code = await api.getPluginCode(id);
    if (!code) {
      settings.visualizer = 'bars';
      persistSettings();
      resetVizCanvas();
      return;
    }
    pluginHost.start(code, newCanvas());
  } else {
    resetVizCanvas();
  }
}

async function cycleVisualizer(): Promise<void> {
  const plugins = (await api.listPlugins()).filter((p) => p.enabled).map((p) => `plugin:${p.id}`);
  const modes = ['bars', 'scope', ...plugins, 'off'];
  const i = modes.indexOf(settings.visualizer);
  settings.visualizer = modes[(i + 1) % modes.length]!;
  persistSettings();
  await startVisualizer();
}

function loop(): void {
  updateTime();
  const active = !audio.paused;
  if (active) {
    engine.analyser.getByteFrequencyData(freqData);
    engine.analyser.getByteTimeDomainData(waveData);
  } else {
    freqData.fill(0);
    waveData.fill(128);
  }
  if (pluginHost.running) pluginHost.frame(freqData, waveData, vizColors);
  else builtinViz.draw(settings.visualizer as BuiltinMode, freqData, waveData, vizColors);
  requestAnimationFrame(loop);
}

// ------------------------------------------------------------- skin & plugin (impostazioni)
async function loadSkin(id: string): Promise<void> {
  const skin = id === 'default' ? null : await api.getSkin(id);
  applySkin(skin);
  if (id !== 'default' && !skin) settings.skinId = 'default';
  refreshVizColors();
}

function pkgRow(name: string, meta: string, active: boolean, buttons: [string, () => void, boolean?][]): HTMLLIElement {
  const li = document.createElement('li');
  if (active) li.classList.add('active');
  const n = document.createElement('span');
  n.className = 'pk-name';
  n.textContent = name;
  const m = document.createElement('span');
  m.className = 'pk-meta';
  m.textContent = meta;
  li.append(n, m);
  for (const [label, fn, on] of buttons) {
    const b = document.createElement('button');
    b.className = `toggle${on ? ' on' : ''}`;
    b.textContent = label;
    b.addEventListener('click', fn);
    li.append(b);
  }
  return li;
}

async function renderSettings(): Promise<void> {
  const skins = await api.listSkins();
  const sl = $('skinList');
  sl.replaceChildren(
    pkgRow(tr('s.defaultSkin'), tr('s.builtin'), settings.skinId === 'default', [
      [tr('s.use'), async () => {
        settings.skinId = 'default';
        await loadSkin('default');
        persistSettings();
        void renderSettings();
      }, settings.skinId === 'default'],
    ]),
    ...skins.map((s) =>
      pkgRow(s.name, `${s.author || tr('s.anonymous')} \u00B7 v${s.version}`, settings.skinId === s.id, [
        [tr('s.use'), async () => {
          settings.skinId = s.id;
          await loadSkin(s.id);
          persistSettings();
          void renderSettings();
        }, settings.skinId === s.id],
        ['\u2715', async () => {
          if (await api.removeSkin(s.id)) {
            if (settings.skinId === s.id) {
              settings.skinId = 'default';
              await loadSkin('default');
              persistSettings();
            }
            void renderSettings();
          }
        }],
      ]),
    ),
  );

  const plugins = await api.listPlugins();
  const pl = $('pluginList');
  if (!plugins.length) {
    const li = document.createElement('li');
    li.className = 'note';
    li.textContent = tr('s.noPlugins');
    pl.replaceChildren(li);
  } else {
    pl.replaceChildren(
      ...plugins.map((p) =>
        pkgRow(p.name, `${p.author || tr('s.anonymous')} \u00B7 v${p.version}`, settings.visualizer === `plugin:${p.id}`, [
          [tr(p.enabled ? 's.on' : 's.off'), async () => {
            if (await api.setPluginEnabled(p.id, !p.enabled)) {
              settings = await api.getSettings();
              if (!p.enabled) settings.visualizer = `plugin:${p.id}`;
              persistSettings();
              await startVisualizer();
            }
            void renderSettings();
          }, p.enabled],
          ['\u2715', async () => {
            if (await api.removePlugin(p.id)) {
              settings = await api.getSettings();
              await startVisualizer();
              void renderSettings();
            }
          }],
        ]),
      ),
    );
  }
  ($('optOnline') as HTMLInputElement).checked = settings.onlineCovers;
  ($('optTop') as HTMLInputElement).checked = settings.alwaysOnTop;
  ($('optTray') as HTMLInputElement).checked = settings.tray;
  ($('optCloseTray') as HTMLInputElement).checked = settings.closeToTray;
  ($('optCloseTray') as HTMLInputElement).disabled = !settings.tray;
  ($('optUpdates') as HTMLInputElement).checked = settings.checkUpdates;
  ($('optLang') as HTMLSelectElement).value = settings.language;
}

function credits(): void {
  const list = $('creditsList');
  list.replaceChildren();
  const credit = (name: string, detail: string) => {
    const li = document.createElement('li');
    const b = document.createElement('strong');
    b.textContent = name;
    li.append(b, document.createTextNode(` \u2014 ${detail}`));
    list.append(li);
  };
  credit('Electron', `${ELECTRON_VERSION} \u00B7 MIT`);
  credit('Chromium', tr('a.chromium'));
  for (const c of CREDITS) credit(c.name, `${c.version} \u00B7 ${c.license}`);
}

// ------------------------------------------------------------- eventi
function bindUi(): void {
  $('btnMin').addEventListener('click', () => api.windowMinimize());
  $('btnClose').addEventListener('click', () => api.windowClose());
  $('btnPlay').addEventListener('click', togglePlay);
  $('btnStop').addEventListener('click', stop);
  $('btnNext').addEventListener('click', () => void next());
  $('btnPrev').addEventListener('click', () => void prev());
  $('btnOpen').addEventListener('click', async () => addTracks(await api.openFiles(), true));
  $('time').addEventListener('click', () => {
    showRemaining = !showRemaining;
    updateTime();
  });
  $('vizWrap').addEventListener('click', () => void cycleVisualizer());

  const seek = $('seek') as HTMLInputElement;
  seek.addEventListener('input', () => {
    seeking = true;
  });
  seek.addEventListener('change', () => {
    const d = audio.duration;
    if (Number.isFinite(d)) audio.currentTime = (Number(seek.value) / 1000) * d;
    seeking = false;
  });

  const vol = $('volume') as HTMLInputElement;
  vol.value = String(Math.round(settings.volume * 100));
  vol.addEventListener('input', () => {
    settings.volume = Number(vol.value) / 100;
    engine.setVolume(settings.volume);
    persistSettings();
  });
  const bal = $('balance') as HTMLInputElement;
  bal.value = String(Math.round(settings.balance * 100));
  bal.addEventListener('input', () => {
    settings.balance = Math.abs(Number(bal.value)) < 8 ? 0 : Number(bal.value) / 100;
    engine.setBalance(settings.balance);
    persistSettings();
  });
  bal.addEventListener('dblclick', () => {
    bal.value = '0';
    settings.balance = 0;
    engine.setBalance(0);
    persistSettings();
  });

  $('tEq').addEventListener('click', () => {
    $('eqPanel').hidden = !$('eqPanel').hidden;
    updateFlags();
  });
  $('tPl').addEventListener('click', () => {
    $('plPanel').hidden = !$('plPanel').hidden;
    if (!$('plPanel').hidden) $('radioPanel').hidden = true;
    updateFlags();
  });
  $('tShuf').addEventListener('click', () => {
    settings.shuffle = !settings.shuffle;
    shuffleHistory = [];
    updateFlags();
    persistSettings();
  });
  $('tRep').addEventListener('click', () => {
    settings.repeat = settings.repeat === 'off' ? 'all' : settings.repeat === 'all' ? 'one' : 'off';
    updateFlags();
    persistSettings();
  });
  $('eqOn').addEventListener('click', () => {
    settings.eqEnabled = !settings.eqEnabled;
    applyEq();
  });
  $('eqReset').addEventListener('click', () => {
    settings.eqGainsDb = new Array(10).fill(0);
    settings.eqPreampDb = 0;
    ($('eqPreset') as HTMLSelectElement).value = '';
    buildEq();
    applyEq();
  });

  // Playlist
  const list = $('plList');
  list.addEventListener('click', (e) => {
    const li = (e.target as HTMLElement).closest('li');
    if (!li?.dataset.index) return;
    const i = Number(li.dataset.index);
    if (e.shiftKey && lastClicked >= 0) {
      const [a, b] = [Math.min(lastClicked, i), Math.max(lastClicked, i)];
      if (!e.ctrlKey) selected = new Set();
      for (let k = a; k <= b; k++) selected.add(k);
    } else if (e.ctrlKey) {
      if (selected.has(i)) selected.delete(i);
      else selected.add(i);
      lastClicked = i;
    } else {
      selected = new Set([i]);
      lastClicked = i;
    }
    // Aggiorna solo le classi: ricreare la lista tra i due clic impediva il doppio clic.
    refreshSelection();
  });
  list.addEventListener('dblclick', (e) => {
    const li = (e.target as HTMLElement).closest('li');
    if (li?.dataset.index) void playIndex(Number(li.dataset.index));
  });
  list.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && selected.size) {
      e.preventDefault();
      void playIndex(Math.min(...selected));
    }
  });
  let dragFrom = -1;
  list.addEventListener('dragstart', (e) => {
    const li = (e.target as HTMLElement).closest('li');
    dragFrom = li?.dataset.index ? Number(li.dataset.index) : -1;
    e.dataTransfer?.setData('application/x-nastro-row', String(dragFrom));
  });
  list.addEventListener('dragover', (e) => {
    if (dragFrom < 0) return;
    e.preventDefault();
    e.stopPropagation();
    list.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
    (e.target as HTMLElement).closest('li')?.classList.add('drag-over');
  });
  list.addEventListener('drop', (e) => {
    if (dragFrom < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const li = (e.target as HTMLElement).closest('li');
    const to = li?.dataset.index ? Number(li.dataset.index) : playlist.length;
    moveItem(dragFrom, to);
    dragFrom = -1;
  });
  list.addEventListener('dragend', () => {
    dragFrom = -1;
    list.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
  });

  $('plFilter').addEventListener('input', renderPlaylist);
  $('plAddFiles').addEventListener('click', async () => addTracks(await api.openFiles()));
  $('plAddFolder').addEventListener('click', async () => addTracks(await api.openFolder()));
  $('plRemove').addEventListener('click', removeSelected);
  $('plClear').addEventListener('click', () => {
    selected = new Set(playlist.map((_, i) => i));
    removeSelected();
  });
  $('plSort').addEventListener('change', () => {
    const s = $('plSort') as HTMLSelectElement;
    if (s.value) sortPlaylist(s.value);
    s.value = '';
  });
  $('plSave').addEventListener('click', () => void api.savePlaylist(playlist.map((t) => t.token)));
  $('plLoad').addEventListener('click', async () => addTracks(await api.loadPlaylist()));

  // Impostazioni
  $('btnSettings').addEventListener('click', async () => {
    await renderSettings();
    $('settings').hidden = false;
  });
  $('settingsClose').addEventListener('click', () => {
    $('settings').hidden = true;
  });
  const editor = new SkinEditor(
    api,
    () => settings.skinId,
    () => loadSkin(settings.skinId),
    async (id) => {
      settings.skinId = id;
      await loadSkin(id);
      persistSettings();
    },
    refreshVizColors,
  );
  $('skinEditor').addEventListener('click', () => void editor.open());

  // Menu "?" e finestra Informazioni
  $('aboutVersion').textContent = tr('a.version', { version: APP_VERSION, electron: ELECTRON_VERSION });
  $('licenseText').textContent = LICENSE_TEXT;
  credits();
  const menu = $('helpMenu');
  $('btnHelp').addEventListener('click', (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
  });
  document.addEventListener('click', () => {
    menu.hidden = true;
  });
  menu.addEventListener('click', (e) => {
    const section = (e.target as HTMLElement).closest('button')?.dataset.section;
    if (!section) return;
    menu.hidden = true;
    $('settings').hidden = true;
    $('about').hidden = false;
    document.getElementById(section)?.scrollIntoView({ block: 'start' });
  });
  $('aboutClose').addEventListener('click', () => {
    $('about').hidden = true;
  });
  $('skinInstall').addEventListener('click', async () => {
    const s = await api.installSkin();
    if (s) {
      settings.skinId = s.id;
      await loadSkin(s.id);
      persistSettings();
    }
    void renderSettings();
  });
  $('pluginInstall').addEventListener('click', async () => {
    await api.installPlugin();
    settings = await api.getSettings();
    void renderSettings();
  });
  $('optOnline').addEventListener('change', () => {
    settings.onlineCovers = ($('optOnline') as HTMLInputElement).checked;
    persistSettings();
    if (settings.onlineCovers) void showCover(playlist[current]);
  });
  $('optTray').addEventListener('change', () => {
    settings.tray = ($('optTray') as HTMLInputElement).checked;
    if (!settings.tray) settings.closeToTray = false;
    persistSettings();
    void renderSettings();
  });
  $('optCloseTray').addEventListener('change', () => {
    settings.closeToTray = ($('optCloseTray') as HTMLInputElement).checked;
    persistSettings();
  });
  $('optUpdates').addEventListener('change', () => {
    settings.checkUpdates = ($('optUpdates') as HTMLInputElement).checked;
    persistSettings();
  });
  $('optLang').addEventListener('change', () => {
    const v = ($('optLang') as HTMLSelectElement).value;
    settings.language = v === 'it' || v === 'en' ? v : 'auto';
    persistSettings();
    applyLanguage();
  });
  $('updateNow').addEventListener('click', () => void checkUpdates(true));
  $('menuUpdate').addEventListener('click', () => {
    $('helpMenu').hidden = true;
    void checkUpdates(true);
  });
  bindUpdateUi();
  $('btnMini').addEventListener('click', () => setMini(!settings.miniMode));
  api.onPlayerCommand((cmd) => {
    if (cmd === 'toggle') togglePlay();
    else if (cmd === 'stop') stop();
    else if (cmd === 'next') void next();
    else if (cmd === 'prev') void prev();
    else if (cmd === 'mini') setMini(!settings.miniMode);
  });
  $('optTop').addEventListener('change', () => {
    settings.alwaysOnTop = ($('optTop') as HTMLInputElement).checked;
    api.setAlwaysOnTop(settings.alwaysOnTop);
    persistSettings();
  });

  // Drag & drop di file dall'esterno
  let dragDepth = 0;
  const isExternal = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!isExternal(e)) return;
    dragDepth++;
    $('dropHint').hidden = false;
  });
  window.addEventListener('dragleave', (e) => {
    if (!isExternal(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $('dropHint').hidden = true;
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('dropHint').hidden = true;
    const files = e.dataTransfer?.files;
    if (files?.length) addTracks(await api.addDroppedFiles(Array.from(files)));
  });

  // Tastiera
  window.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' && !['range', 'checkbox', 'color'].includes((e.target as HTMLInputElement).type)) return;
    if (tag === 'TEXTAREA') return;
    if (tag === 'SELECT') return;
    switch (e.key) {
      case ' ':
        e.preventDefault();
        togglePlay();
        break;
      case 's': case 'S': stop(); break;
      case 'n': case 'N': void next(); break;
      case 'p': case 'P': void prev(); break;
      case 'ArrowRight': if (Number.isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, audio.currentTime + 5); break;
      case 'ArrowLeft': audio.currentTime = Math.max(0, audio.currentTime - 5); break;
      case 'ArrowUp':
      case 'ArrowDown': {
        e.preventDefault();
        settings.volume = Math.max(0, Math.min(1, settings.volume + (e.key === 'ArrowUp' ? 0.05 : -0.05)));
        vol.value = String(Math.round(settings.volume * 100));
        engine.setVolume(settings.volume);
        persistSettings();
        break;
      }
      case 'Delete': removeSelected(); break;
      case 'm': case 'M':
        if (!e.ctrlKey && !e.altKey) setMini(!settings.miniMode);
        break;
      case 'Escape':
        $('settings').hidden = true;
        $('about').hidden = true;
        $('update').hidden = true;
        $('helpMenu').hidden = true;
        break;
      case 'a': case 'A':
        if (e.ctrlKey) {
          e.preventDefault();
          selected = new Set(playlist.map((_, i) => i));
          renderPlaylist();
        }
        break;
    }
  });

  audio.addEventListener('play', updateStateIcon);
  audio.addEventListener('pause', updateStateIcon);
  audio.addEventListener('ended', () => {
    if (radioInfo) {
      setRadioStatus(tr('r.ended'), 'err');
      updateStateIcon();
      return;
    }
    void next(true);
  });
  audio.addEventListener('error', () => {
    if (radioInfo && audio.getAttribute('src')) setRadioStatus(tr('r.playError'), 'err');
    updateStateIcon();
  });

  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', togglePlay);
    navigator.mediaSession.setActionHandler('pause', togglePlay);
    navigator.mediaSession.setActionHandler('stop', stop);
    navigator.mediaSession.setActionHandler('nexttrack', () => void next());
    navigator.mediaSession.setActionHandler('previoustrack', () => void prev());
  }
}

// ------------------------------------------------------------- avvio
async function main(): Promise<void> {
  settings = await api.getSettings();
  setLanguage(resolveLanguage(settings.language, navigator.language));
  applyI18n();
  setTitle(tr('pl.dropHere'));
  engine.setVolume(settings.volume);
  engine.setBalance(settings.balance);
  engine.setEq(settings.eqEnabled, settings.eqPreampDb, settings.eqGainsDb);
  await loadSkin(settings.skinId);
  builtinViz = new BuiltinVisualizer($('viz') as HTMLCanvasElement);
  setupEqPresets();
  buildEq();
  bindUi();
  updateFlags();
  updateStateIcon();
  await startVisualizer();
  requestAnimationFrame(loop);
  bindRadio();
  favorites = await api.radioFavorites();
  renderRadioList();
  const restored = await api.restoreSession();
  playlist = restored;
  renderPlaylist();
  if (settings.miniMode) setMini(true);
  if (settings.checkUpdates) window.setTimeout(() => void checkUpdates(false), 4000);
}

// ------------------------------------------------------------- lingua, mini-player, aggiornamenti
/** Cambia la lingua dell'interfaccia senza interrompere la musica. */
function applyLanguage(): void {
  setLanguage(resolveLanguage(settings.language, navigator.language));
  applyI18n();
  const sel = $('eqPreset') as HTMLSelectElement;
  const value = sel.value;
  setupEqPresets();
  sel.value = value;
  updateFlags();
  renderPlaylist();
  renderRadioList();
  void renderSettings();
  $('aboutVersion').textContent = tr('a.version', { version: APP_VERSION, electron: ELECTRON_VERSION });
  credits();
  if (radioInfo) showRadioTitle();
  else if (current < 0) setTitle(tr('pl.dropHere'));
  if (!$('update').hidden && lastUpdate) showUpdate(lastUpdate);
}

function setMini(on: boolean): void {
  settings.miniMode = on;
  document.body.classList.toggle('mini', on);
  $('btnMini').title = tr(on ? 'ui.miniExit' : 'ui.mini');
  if (on) {
    for (const id of ['settings', 'about', 'update', 'editor', 'helpMenu']) $(id).hidden = true;
  }
  api.setMiniMode(on);
  persistSettings();
  // Il titolo scorrevole va ricalcolato con la nuova larghezza.
  window.setTimeout(() => setTitle(titleText), 150);
}

let lastUpdate: Extract<UpdateCheckResult, { status: 'available' }> | null = null;
let updateBusy = false;

function showUpdate(u: Extract<UpdateCheckResult, { status: 'available' }>): void {
  lastUpdate = u;
  if (settings.miniMode) setMini(false);
  $('updateHead').textContent = tr('u.available', { version: u.version });
  $('updateCurrent').textContent = tr('u.current', { version: APP_VERSION });
  $('updateNotes').textContent = u.notes;
  $('updateNotesBox').hidden = !u.notes;
  const manual = $('updateManual');
  manual.hidden = u.canInstall;
  manual.textContent = u.kind === 'portable' ? tr('u.manualPortable') : u.kind === 'mac' ? tr('u.manualMac') : u.kind === 'nsis' ? tr('u.noDigest') : tr('u.manualOther');
  $('updateInstall').hidden = !u.canInstall;
  $('updateStatus').textContent = '';
  $('updateStatus').className = 'radio-status';
  $('settings').hidden = true;
  $('about').hidden = true;
  $('update').hidden = false;
}

async function checkUpdates(manual: boolean): Promise<void> {
  const r = await api.checkUpdate();
  if (r.status === 'available') showUpdate(r);
  else if (manual) {
    $('settings').hidden = true;
    $('about').hidden = true;
    lastUpdate = null;
    $('updateHead').textContent = r.status === 'none' ? tr('u.upToDate', { version: r.current }) : tr('u.offline');
    $('updateCurrent').textContent = '';
    $('updateManual').hidden = true;
    $('updateNotesBox').hidden = true;
    $('updateInstall').hidden = true;
    $('updateStatus').textContent = '';
    $('update').hidden = false;
  }
}

function bindUpdateUi(): void {
  const status = (text: string, kind: '' | 'err' = '') => {
    $('updateStatus').textContent = text;
    $('updateStatus').className = `radio-status${kind ? ` ${kind}` : ''}`;
  };
  api.onUpdateProgress((pct) => status(pct >= 100 ? tr('u.installing') : tr('u.downloading', { pct })));
  $('updateInstall').addEventListener('click', async () => {
    if (updateBusy) return;
    updateBusy = true;
    ($('updateInstall') as HTMLButtonElement).disabled = true;
    status(tr('u.downloading', { pct: 0 }));
    const err = await api.installUpdate();
    updateBusy = false;
    ($('updateInstall') as HTMLButtonElement).disabled = false;
    if (!err) {
      status(tr('u.installing'));
      return;
    }
    const key = (['unavailable', 'busy', 'blocked', 'download', 'size', 'hash'] as const).find((k) => k === err) ?? 'download';
    status(tr(`u.err.${key}`), 'err');
  });
  $('updatePage').addEventListener('click', () => api.openReleasePage());
  const close = () => {
    if (!updateBusy) $('update').hidden = true;
  };
  $('updateLater').addEventListener('click', close);
  $('updateClose').addEventListener('click', close);
}

void main();
