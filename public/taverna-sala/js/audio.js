// Taverna 3D — crepitio del camino generato al volo (nessun file audio). Spento finché
// il visitatore non lo accende.
export class FireSound {
  constructor() { this.ctx = null; this.on = false; this.timer = 0; }
  get supported() { return !!(window.AudioContext || window.webkitAudioContext); }
  toggle() { return this.on ? this.stop() : this.start(); }
  start() {
    if (!this.supported) return false;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext, ctx = this.ctx = new AC();
      this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
      // rombo di fondo: rumore marrone filtrato
      const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2; }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const g = ctx.createGain(); g.gain.value = 0.5;
      src.connect(lp).connect(g).connect(this.master); src.start();
      // scoppiettii: brevi schiocchi di rumore bianco
      const pl = Math.floor(ctx.sampleRate * 0.04); this.pop = ctx.createBuffer(1, pl, ctx.sampleRate);
      const pd = this.pop.getChannelData(0); for (let i = 0; i < pl; i++) pd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / pl, 5);
    }
    this.ctx.resume();
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.linearRampToValueAtTime(0.55, this.ctx.currentTime + 0.8);
    this.on = true; this.crackle();
    return true;
  }
  crackle() {
    if (!this.on) return;
    const ctx = this.ctx, n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const s = ctx.createBufferSource(); s.buffer = this.pop; s.playbackRate.value = 0.6 + Math.random() * 1.6;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 3200; f.Q.value = 1.2;
      const g = ctx.createGain(); g.gain.value = 0.15 + Math.random() * 0.5;
      s.connect(f).connect(g).connect(this.master); s.start(ctx.currentTime + i * (0.03 + Math.random() * 0.08));
    }
    this.timer = setTimeout(() => this.crackle(), 90 + Math.random() * 520);
  }
  stop() {
    this.on = false; clearTimeout(this.timer);
    if (this.ctx) { this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.3); }
    return false;
  }
}
