/**
 * Tiny procedural soundscape — no files, all synthesised after the first click.
 * Room tone + reverb + water footsteps + drips + body splashes.
 */
export class Soundscape {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.muted = false;
    this.dripTimer = null;
  }

  async start() {
    if (this.started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.started = true;
    const ctx = new AC();
    this.ctx = ctx;
    await ctx.resume().catch(() => {});

    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    // simple stereo-ish diffusion via convolver
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.6, 2.2);
    const wet = ctx.createGain();
    wet.gain.value = 0.42;
    this.reverb.connect(wet);
    wet.connect(this.master);

    this.dry = ctx.createGain();
    this.dry.gain.value = 1.0;
    this.dry.connect(this.master);

    this._ambience();
    this._scheduleDrips();
  }

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buffer = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buffer;
  }

  _noiseBuffer(seconds = 2) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  _ambience() {
    const ctx = this.ctx;
    const noise = this._noiseBuffer(4);

    // deep room wash
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    lp.Q.value = 0.4;
    const g = ctx.createGain();
    g.gain.value = 0.11;
    src.connect(lp).connect(g).connect(this.dry);
    src.start();

    // airy surface hiss
    const src2 = ctx.createBufferSource();
    src2.buffer = noise;
    src2.loop = true;
    src2.playbackRate.value = 1.31;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2200;
    hp.Q.value = 0.35;
    const g2 = ctx.createGain();
    g2.gain.value = 0.012;
    src2.connect(hp).connect(g2).connect(this.dry);
    src2.start();

    // fluorescent / distant plant hum
    for (const [freq, amt] of [[49.5, 0.011], [74.2, 0.006], [117.5, 0.0025]]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const gg = ctx.createGain();
      gg.gain.value = amt;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07 + Math.random() * 0.05;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = amt * 0.35;
      lfo.connect(lfoGain).connect(gg.gain);
      osc.connect(gg).connect(this.dry);
      osc.start();
      lfo.start();
    }

    // water lapping: slowly modulated filtered noise
    const lap = ctx.createBufferSource();
    lap.buffer = noise;
    lap.loop = true;
    lap.playbackRate.value = 0.72;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 620;
    bp.Q.value = 0.7;
    const lapGain = ctx.createGain();
    lapGain.gain.value = 0.028;
    const lapLfo = ctx.createOscillator();
    lapLfo.frequency.value = 0.14;
    const lapDepth = ctx.createGain();
    lapDepth.gain.value = 0.018;
    lapLfo.connect(lapDepth).connect(lapGain.gain);
    lap.connect(bp).connect(lapGain).connect(this.dry);
    lap.start();
    lapLfo.start();
  }

  _scheduleDrips() {
    const delay = 3200 + Math.random() * 6000;
    this.dripTimer = setTimeout(() => {
      if (!this.ctx) return;
      if (!this.muted) this.drip(0.35 + Math.random() * 0.4);
      this._scheduleDrips();
    }, delay);
  }

  drip(volume = 0.4) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1450 + Math.random() * 550, t);
    osc.frequency.exponentialRampToValueAtTime(520 + Math.random() * 180, t + 0.085);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 * volume, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(g);
    g.connect(this.dry);
    g.connect(this.reverb);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  splash(strength = 1) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const noise = this._noiseBuffer(0.7);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1500, t);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.35);
    bp.Q.value = 0.55;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.24 * strength, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    src.connect(bp).connect(g);
    g.connect(this.dry);
    g.connect(this.reverb);
    src.start(t);

    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(120, t);
    thump.frequency.exponentialRampToValueAtTime(55, t + 0.22);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.exponentialRampToValueAtTime(0.12 * strength, t + 0.012);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    thump.connect(tg).connect(this.dry);
    thump.start(t);
    thump.stop(t + 0.35);
  }

  footstep(wet = false, strength = 1) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const noise = this._noiseBuffer(0.35);
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const f = ctx.createBiquadFilter();
    f.type = wet ? 'bandpass' : 'lowpass';
    f.frequency.value = wet ? 1050 : 260;
    f.Q.value = wet ? 0.9 : 0.5;
    const g = ctx.createGain();
    const vol = (wet ? 0.075 : 0.045) * strength;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (wet ? 0.28 : 0.16));
    src.connect(f).connect(g);
    g.connect(this.dry);
    if (!wet) g.connect(this.reverb);
    src.start(t);
  }
}
