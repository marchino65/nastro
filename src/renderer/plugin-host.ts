// Host dei plugin di visualizzazione.
// Ogni plugin gira in un Web Worker dedicato creato da un blob:
//  - nessun DOM, nessun Node, nessun accesso a window.nastro (l'API del preload non esiste nei worker);
//  - la CSP ereditata (connect-src 'none', niente eval, niente importScripts) e il filtro di sessione
//    nel main bloccano la rete; il prologo rimuove comunque le API di rete come ulteriore difesa;
//  - riceve SOLO i dati dello spettro/forma d'onda e disegna su un OffscreenCanvas;
//  - un watchdog termina il worker se smette di rispondere o se lancia errori ripetuti.
import type { VizColors } from './visualizer';

const PRELUDE = `"use strict";
(() => {
  const banned = ['fetch','XMLHttpRequest','WebSocket','WebSocketStream','EventSource','importScripts','indexedDB','caches',
    'BroadcastChannel','WebTransport','Worker','SharedWorker','RTCPeerConnection','Request','Response','navigator','location'];
  for (const name of banned) {
    let o = self;
    while (o) {
      try { if (Object.prototype.hasOwnProperty.call(o, name)) delete o[name]; } catch (e) {}
      o = Object.getPrototypeOf(o);
    }
    try { Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false }); } catch (e) {}
  }
})();
const __host = { plugin: null, ctx: null, w: 0, h: 0, errors: 0 };
const __post = self.postMessage.bind(self);
self.nastro = Object.freeze({
  apiVersion: 1,
  register(plugin) {
    if (!plugin || typeof plugin.render !== 'function') throw new Error('register() richiede un oggetto con render(frame)');
    __host.plugin = plugin;
  },
});
`;

const POSTLUDE = `
;self.onmessage = (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'init') {
      __host.ctx = m.canvas.getContext('2d');
      __host.w = m.canvas.width; __host.h = m.canvas.height;
      if (!__host.plugin) throw new Error('Il plugin non ha chiamato nastro.register()');
      if (typeof __host.plugin.init === 'function') __host.plugin.init(__host.ctx, __host.w, __host.h);
      __post({ type: 'ready' });
    } else if (m.type === 'frame' && __host.plugin) {
      __host.plugin.render({ ctx: __host.ctx, width: __host.w, height: __host.h, freq: m.freq, wave: m.wave, time: m.time, colors: m.colors });
      __post({ type: 'ack' });
    }
  } catch (e) {
    __post({ type: 'error', message: String(e && e.message || e).slice(0, 200) });
  }
};`;

export class PluginHost {
  private worker: Worker | null = null;
  private url: string | null = null;
  private busy = false;
  private lastAck = 0;
  private errors = 0;
  private ready = false;

  constructor(private readonly onFail: (msg: string) => void) {}

  get running(): boolean {
    return this.worker !== null;
  }

  start(code: string, canvas: HTMLCanvasElement): void {
    this.stop();
    const blob = new Blob([PRELUDE, code, POSTLUDE], { type: 'text/javascript' });
    this.url = URL.createObjectURL(blob);
    const w = new Worker(this.url, { name: 'nastro-plugin' });
    this.worker = w;
    this.busy = true;
    this.ready = false;
    this.lastAck = performance.now();
    this.errors = 0;
    w.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { type?: unknown; message?: unknown };
      if (m === null || typeof m !== 'object') return;
      if (m.type === 'ready') {
        this.ready = true;
        this.busy = false;
        this.lastAck = performance.now();
      } else if (m.type === 'ack') {
        this.busy = false;
        this.lastAck = performance.now();
      } else if (m.type === 'error') {
        this.busy = false;
        this.errors++;
        if (!this.ready || this.errors > 20) this.fail(`Il plugin ha generato un errore: ${String(m.message).slice(0, 200)}`);
      }
    };
    w.onerror = (e) => {
      e.preventDefault();
      this.fail(`Il plugin non può essere eseguito: ${String(e.message).slice(0, 200)}`);
    };
    const off = canvas.transferControlToOffscreen();
    w.postMessage({ type: 'init', canvas: off }, [off]);
  }

  /** Invia un frame se il plugin ha finito il precedente (back-pressure); altrimenti controlla il watchdog. */
  frame(freq: Uint8Array, wave: Uint8Array, colors: VizColors): void {
    if (!this.worker) return;
    const now = performance.now();
    if (this.busy) {
      if (now - this.lastAck > 3000) this.fail('Il plugin non risponde ed è stato fermato.');
      return;
    }
    const f = freq.slice(0, 1024);
    const wv = wave.slice(0, 2048);
    this.busy = true;
    this.worker.postMessage({ type: 'frame', freq: f, wave: wv, time: now, colors }, [f.buffer, wv.buffer]);
  }

  private fail(msg: string): void {
    this.stop();
    this.onFail(msg);
  }

  stop(): void {
    this.worker?.terminate();
    this.worker = null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}
