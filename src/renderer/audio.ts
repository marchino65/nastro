// Motore audio: <audio> -> preamp -> 10 filtri biquad -> bilanciamento -> volume -> analizzatore -> uscita.
import { EQ_BANDS_HZ } from '../shared/types';

export class AudioEngine {
  readonly el: HTMLAudioElement;
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;
  private readonly preamp: GainNode;
  private readonly filters: BiquadFilterNode[];
  private readonly panner: StereoPannerNode;
  private readonly volumeNode: GainNode;
  private eqEnabled = true;
  private gains: number[] = new Array(10).fill(0);
  private preampDb = 0;

  constructor() {
    this.el = new Audio();
    this.el.preload = 'auto';
    this.ctx = new AudioContext({ latencyHint: 'playback' });
    const src = this.ctx.createMediaElementSource(this.el);
    this.preamp = this.ctx.createGain();
    this.filters = EQ_BANDS_HZ.map((hz, i) => {
      const f = this.ctx.createBiquadFilter();
      f.type = i === 0 ? 'lowshelf' : i === EQ_BANDS_HZ.length - 1 ? 'highshelf' : 'peaking';
      f.frequency.value = hz;
      f.Q.value = 1.1;
      f.gain.value = 0;
      return f;
    });
    this.panner = this.ctx.createStereoPanner();
    this.volumeNode = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.72;

    let node: AudioNode = src;
    node.connect(this.preamp);
    node = this.preamp;
    for (const f of this.filters) {
      node.connect(f);
      node = f;
    }
    node.connect(this.panner);
    this.panner.connect(this.volumeNode);
    this.volumeNode.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
  }

  async play(): Promise<void> {
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    await this.el.play();
  }

  setVolume(v: number): void {
    this.volumeNode.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) ** 2, this.ctx.currentTime, 0.02);
  }

  setBalance(b: number): void {
    this.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, b)), this.ctx.currentTime, 0.02);
  }

  setEq(enabled: boolean, preampDb: number, gains: number[]): void {
    this.eqEnabled = enabled;
    this.preampDb = preampDb;
    this.gains = gains.slice(0, 10);
    this.applyEq();
  }

  private applyEq(): void {
    const t = this.ctx.currentTime;
    const pre = this.eqEnabled ? 10 ** (this.preampDb / 20) : 1;
    this.preamp.gain.setTargetAtTime(pre, t, 0.03);
    this.filters.forEach((f, i) => f.gain.setTargetAtTime(this.eqEnabled ? this.gains[i] ?? 0 : 0, t, 0.03));
  }
}

// Bande: 31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz (dB, da -12 a +12)
export const EQ_PRESETS: Record<string, number[]> = {
  Piatto: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // Generi
  Rock: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5],
  'Hard Rock': [6, 5, 3, 0, -2, -1, 2, 4, 5, 5],
  Metal: [6, 5, 2, -1, -3, -1, 3, 5, 6, 4],
  Punk: [4, 4, 2, 0, -1, 2, 4, 4, 3, 2],
  Pop: [-1, 1, 3, 4, 4, 2, 0, -1, -1, -1],
  'Pop Anni 80': [3, 2, 0, -1, 1, 3, 4, 3, 4, 5],
  Indie: [2, 2, 1, 0, 1, 2, 2, 3, 3, 2],
  Jazz: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
  'Jazz Club': [4, 3, 2, 1, 0, -1, -1, 0, 1, 1],
  Blues: [3, 3, 2, 1, 0, 1, 2, 1, 0, -1],
  Classica: [4, 3, 2, 1, 0, 0, 0, 2, 3, 4],
  Orchestra: [3, 2, 1, 0, 0, 0, 1, 2, 3, 3],
  'Opera Lirica': [0, 0, 1, 2, 4, 4, 3, 2, 1, 0],
  Pianoforte: [2, 1, 0, 2, 3, 1, 2, 3, 2, 1],
  Acustico: [3, 2, 2, 1, 2, 2, 3, 3, 2, 1],
  Folk: [1, 2, 2, 1, 1, 2, 3, 2, 1, 0],
  Country: [2, 2, 1, 0, 1, 3, 3, 3, 2, 1],
  Reggae: [5, 4, 2, 0, -1, -2, 0, 2, 2, 1],
  'Hip Hop': [7, 6, 3, 1, -1, -1, 1, 0, 2, 3],
  Trap: [9, 7, 3, 0, -2, -1, 0, 2, 4, 5],
  'R&B / Soul': [5, 5, 3, 1, -1, 1, 2, 2, 2, 3],
  Funk: [4, 4, 2, 0, 0, 1, 3, 4, 3, 2],
  Disco: [5, 4, 2, 0, -1, 1, 3, 3, 4, 4],
  Dance: [6, 5, 2, 0, 0, -2, -2, -1, 3, 4],
  Elettronica: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5],
  Techno: [7, 6, 3, 0, -2, -1, 1, 3, 5, 5],
  House: [6, 5, 3, 1, 0, -1, 0, 2, 3, 3],
  'Drum & Bass': [8, 7, 3, -1, -2, 0, 2, 3, 4, 4],
  Dubstep: [10, 8, 4, 0, -3, -2, 1, 3, 4, 3],
  'Lo-fi': [3, 3, 2, 1, 0, -1, -2, -4, -6, -8],
  Chillout: [3, 2, 1, 0, -1, -1, 0, 1, 2, 2],
  Ambient: [2, 2, 1, 0, -1, 0, 1, 2, 3, 4],
  Latino: [4, 3, 1, 0, 0, 1, 3, 4, 4, 3],
  'Musica Italiana': [2, 2, 1, 1, 3, 4, 3, 2, 2, 1],
  Synthwave: [6, 5, 2, -1, -1, 1, 2, 3, 5, 6],
  Videogiochi: [4, 3, 1, 0, 1, 2, 3, 3, 4, 4],
  // Ascolto
  'Bassi +': [8, 6, 4, 2, 0, 0, 0, 0, 0, 0],
  'Super Bassi': [12, 10, 7, 3, 0, -1, -1, 0, 0, 0],
  'Alti +': [0, 0, 0, 0, 0, 1, 3, 5, 7, 8],
  'Bassi e Alti': [7, 5, 2, 0, -2, -2, 0, 3, 5, 7],
  'Medi +': [-2, -1, 1, 3, 5, 5, 3, 1, -1, -2],
  Voce: [-3, -2, -1, 1, 4, 5, 4, 2, 0, -2],
  'Podcast / Parlato': [-6, -4, -1, 2, 4, 5, 4, 2, -1, -4],
  Karaoke: [3, 2, 0, -2, -5, -5, -2, 0, 2, 3],
  Loudness: [6, 4, 0, 0, -2, 0, -1, -3, 4, 2],
  'Volume Basso Notturno': [5, 4, 2, 0, -1, -1, 0, 2, 3, 4],
  Cuffie: [4, 3, 1, 0, -1, 0, 1, 3, 5, 6],
  'Auricolari Economici': [5, 4, 2, 0, -1, -2, 0, 2, 4, 5],
  'Altoparlanti Piccoli': [-4, -2, 2, 4, 3, 1, 0, 1, 2, 2],
  'Portatile / Laptop': [-3, 0, 4, 4, 2, 0, 1, 3, 3, 2],
  Auto: [5, 4, 2, 0, -1, 0, 1, 2, 3, 3],
  Festa: [7, 6, 2, 0, 0, 1, 2, 3, 5, 5],
  'Sala Grande': [5, 4, 2, 2, 0, -2, -2, 0, 2, 3],
  // Effetti strani
  'Radio Vintage': [-12, -10, -6, 0, 5, 6, 4, -4, -10, -12],
  Telefono: [-12, -12, -8, -2, 4, 6, 4, -6, -12, -12],
  Grammofono: [-12, -8, -2, 3, 5, 4, 1, -3, -8, -12],
  Megafono: [-12, -12, -6, 2, 8, 8, 4, -4, -12, -12],
  'Walkie-Talkie': [-12, -12, -10, -2, 6, 8, 2, -8, -12, -12],
  'Sott\u2019acqua': [6, 5, 3, 0, -4, -8, -10, -12, -12, -12],
  'Dalla Stanza Accanto': [4, 4, 3, 1, -3, -6, -9, -11, -12, -12],
  'Cassetta Consumata': [-2, 0, 2, 2, 1, 0, -2, -5, -8, -10],
  Cristallino: [-2, -2, -1, 0, 0, 1, 3, 5, 8, 10],
  'Terremoto (Solo Bassi)': [12, 12, 10, 6, 0, -6, -10, -12, -12, -12],
  'Zanzara (Solo Alti)': [-12, -12, -12, -10, -6, 0, 4, 8, 10, 12],
  Scoop: [6, 4, 0, -4, -8, -8, -4, 0, 4, 6],
};
