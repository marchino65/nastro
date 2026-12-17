// Visualizzatori integrati: barre di spettro con picchi e oscilloscopio.
export type BuiltinMode = 'bars' | 'scope' | 'off';

export interface VizColors {
  bar: string;
  peak: string;
  bg: string;
}

export class BuiltinVisualizer {
  private readonly ctx: CanvasRenderingContext2D;
  private peaks = new Float32Array(48);
  private peakHold = new Float32Array(48);

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  draw(mode: BuiltinMode, freq: Uint8Array, wave: Uint8Array, colors: VizColors): void {
    const { width: w, height: h } = this.canvas;
    const c = this.ctx;
    c.fillStyle = colors.bg;
    c.fillRect(0, 0, w, h);
    if (mode === 'off') return;
    if (mode === 'scope') {
      c.strokeStyle = colors.bar;
      c.lineWidth = 2;
      c.shadowColor = colors.bar;
      c.shadowBlur = 6;
      c.beginPath();
      for (let i = 0; i < wave.length; i++) {
        const x = (i / (wave.length - 1)) * w;
        const y = ((wave[i] ?? 128) / 255) * h;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
      c.shadowBlur = 0;
      return;
    }
    // Barre: bande logaritmiche fino a ~16 kHz
    const n = this.peaks.length;
    const gap = 2;
    const bw = (w - gap * (n - 1)) / n;
    const maxBin = Math.floor(freq.length * 0.75);
    const grad = c.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0, colors.bar);
    grad.addColorStop(1, colors.peak);
    for (let i = 0; i < n; i++) {
      const lo = Math.floor(2 * Math.pow(maxBin / 2, i / n));
      const hi = Math.max(lo + 1, Math.floor(2 * Math.pow(maxBin / 2, (i + 1) / n)));
      let v = 0;
      for (let b = lo; b < hi; b++) v = Math.max(v, freq[b] ?? 0);
      const val = v / 255;
      const bh = Math.max(1, val * (h - 3));
      const x = i * (bw + gap);
      // segmenti stile LED
      c.fillStyle = grad;
      for (let y = h - 2; y > h - bh; y -= 4) c.fillRect(x, y - 2, bw, 3);
      if (val > this.peaks[i]!) {
        this.peaks[i] = val;
        this.peakHold[i] = 18;
      } else if (this.peakHold[i]! > 0) this.peakHold[i]!--;
      else this.peaks[i] = Math.max(0, this.peaks[i]! - 0.015);
      c.fillStyle = colors.peak;
      c.fillRect(x, h - 2 - this.peaks[i]! * (h - 3) - 2, bw, 2);
    }
  }
}
