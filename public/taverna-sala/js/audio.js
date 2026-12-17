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

// ── contesto condiviso per i suoni a comando (miagolio, musica del bardo) ───
let sharedCtx = null;
function audioCtx() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!sharedCtx) sharedCtx = new AC();
  if (sharedCtx.state === 'suspended') sharedCtx.resume();
  return sharedCtx;
}

// Miagolio sintetizzato: una voce a dente di sega che sale e scende, filtrata da due formanti.
export function playMeow() {
  const ctx = audioCtx(); if (!ctx) return false;
  const t = ctx.currentTime, dur = 0.7;
  const osc = ctx.createOscillator(); osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(480, t);
  osc.frequency.exponentialRampToValueAtTime(900, t + 0.2);
  osc.frequency.exponentialRampToValueAtTime(560, t + dur);
  const vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 6; vg.gain.value = 14; vib.connect(vg).connect(osc.frequency);
  const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 5;
  f1.frequency.setValueAtTime(700, t); f1.frequency.linearRampToValueAtTime(1100, t + 0.22); f1.frequency.linearRampToValueAtTime(750, t + dur);
  const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 7; f2.frequency.value = 2300;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.55, t + 0.07); g.gain.setValueAtTime(0.5, t + 0.35); g.gain.linearRampToValueAtTime(0, t + dur);
  osc.connect(f1); osc.connect(f2); f1.connect(g); f2.connect(g); g.connect(ctx.destination);
  osc.start(t); vib.start(t); osc.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
  return true;
}

// Musica semplice del bardo: arpeggi di liuto (corda pizzicata generata al volo) su quattro accordi,
// con una melodia casuale sulla scala pentatonica di la minore. Nessun file audio.
const NOTE = { G2: 98, A2: 110, C3: 130.81, D3: 146.83, E3: 164.81, G3: 196, A3: 220, B3: 246.94, C4: 261.63, D4: 293.66, E4: 329.63, G4: 392, A4: 440, C5: 523.25, D5: 587.33, E5: 659.25 };
const CHORDS = [
  [NOTE.A2, NOTE.E3, NOTE.A3, NOTE.C4],
  [NOTE.C3, NOTE.G3, NOTE.C4, NOTE.E4],
  [NOTE.G2, NOTE.D3, NOTE.G3, NOTE.B3],
  [NOTE.A2, NOTE.E3, NOTE.A3, NOTE.C4],
];
const PENTA = [NOTE.A3, NOTE.C4, NOTE.D4, NOTE.E4, NOTE.G4, NOTE.A4, NOTE.C5, NOTE.D5, NOTE.E5];

export class LuteMusic {
  constructor() { this.ctx = null; this.on = false; this.timer = 0; this.cache = new Map(); this.step = 0; this.next = 0; this.mel = 4; }
  get supported() { return !!(window.AudioContext || window.webkitAudioContext); }
  toggle() { return this.on ? this.stop() : this.start(); }
  // corda pizzicata (Karplus-Strong), calcolata una volta per nota
  buffer(freq) {
    const key = Math.round(freq * 100);
    if (this.cache.has(key)) return this.cache.get(key);
    const ctx = this.ctx, sr = ctx.sampleRate, n = Math.floor(sr * 1.6), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    const p = Math.max(2, Math.round(sr / freq)), line = new Float32Array(p);
    for (let i = 0; i < p; i++) line[i] = Math.random() * 2 - 1;
    for (let k = 0; k < 2; k++) for (let i = 0; i < p; i++) line[i] = (line[i] + line[(i + 1) % p]) / 2; // meno brillante: suono da liuto
    let idx = 0, peak = 0;
    for (let i = 0; i < n; i++) {
      const j = (idx + 1) % p;
      d[i] = line[idx]; peak = Math.max(peak, Math.abs(d[i]));
      line[idx] = (line[idx] + line[j]) * 0.5 * 0.9988;
      idx = j;
    }
    const k = peak ? 0.8 / peak : 1;
    for (let i = 0; i < n; i++) d[i] *= k;
    const fade = Math.floor(sr * 0.15);
    for (let i = 0; i < fade; i++) d[n - 1 - i] *= i / fade; // chiusura morbida, niente scatto
    this.cache.set(key, buf);
    return buf;
  }
  pluck(freq, when, vel) {
    const ctx = this.ctx, src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = this.buffer(freq); g.gain.value = vel;
    src.connect(g).connect(this.master); src.start(when);
  }
  start() {
    const ctx = audioCtx(); if (!ctx) return false;
    this.ctx = ctx;
    if (!this.master) {
      this.master = ctx.createGain(); this.master.gain.value = 0;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400;
      this.master.connect(lp).connect(ctx.destination);
    }
    this.master.gain.cancelScheduledValues(ctx.currentTime);
    this.master.gain.setTargetAtTime(0.55, ctx.currentTime, 0.25);
    this.on = true; this.next = ctx.currentTime + 0.1; this.step = 0; this.tick();
    return true;
  }
  tick() {
    if (!this.on) return;
    const ctx = this.ctx, EIGHTH = 0.3;
    while (this.next < ctx.currentTime + 0.5) {
      const ch = CHORDS[Math.floor(this.step / 8) % CHORDS.length], pos = this.step % 8;
      if (pos === 0) this.pluck(ch[0], this.next, 0.9);
      else if (pos === 4) this.pluck(ch[1], this.next, 0.7);
      else if (pos === 2 || pos === 6) this.pluck(ch[2], this.next, 0.45);
      else if (Math.random() < 0.72) { // melodia: passo a passo sulla pentatonica
        this.mel = Math.max(1, Math.min(PENTA.length - 1, this.mel + [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)]));
        this.pluck(PENTA[this.mel], this.next, 0.55);
      }
      this.next += EIGHTH; this.step++;
    }
    this.timer = setTimeout(() => this.tick(), 120);
  }
  stop() {
    this.on = false; clearTimeout(this.timer);
    if (this.ctx && this.master) { this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15); }
    return false;
  }
}
