// Plugin di esempio per Nastro (API v1).
// Gira in un Web Worker isolato: niente DOM, niente rete, niente file.
// Riceve a ogni frame: { ctx, width, height, freq (Uint8Array), wave (Uint8Array), time, colors: { bar, peak, bg } }
const stars = [];

nastro.register({
  init(ctx, width, height) {
    for (let i = 0; i < 140; i++) {
      stars.push({ a: Math.random() * Math.PI * 2, r: Math.random() * Math.max(width, height), s: Math.random() * 1.5 + 0.3 });
    }
  },
  render({ ctx, width, height, freq, time, colors }) {
    let bass = 0;
    for (let i = 2; i < 12; i++) bass += freq[i];
    bass /= 10 * 255;
    let treble = 0;
    for (let i = 200; i < 400; i++) treble += freq[i];
    treble /= 200 * 255;

    ctx.fillStyle = colors.bg + 'cc';
    ctx.fillRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const spin = time / 4000 + treble * 0.5;
    for (const st of stars) {
      st.r += st.s * (0.4 + bass * 6);
      if (st.r > Math.max(width, height)) st.r = 0;
      const x = cx + Math.cos(st.a + spin) * st.r;
      const y = cy + Math.sin(st.a + spin) * st.r * 0.45;
      const size = st.s * (1 + bass * 2.5);
      ctx.fillStyle = st.r < width / 6 ? colors.peak : colors.bar;
      ctx.fillRect(x, y, size, size);
    }
    ctx.strokeStyle = colors.peak;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 6 + bass * height * 0.45, 0, Math.PI * 2);
    ctx.stroke();
  },
});
