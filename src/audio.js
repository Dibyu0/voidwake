// Procedural Web Audio soundscape: generative ambient music, engine, and effects.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.root = 110;
    this.scale = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22];
    this.nextNote = 0;
    this.mood = 'calm';
  }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // reverb
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeIR(5.5, 2.2);
    this.revGain = ctx.createGain(); this.revGain.gain.value = 0.9;
    this.reverb.connect(this.revGain).connect(this.master);
    // delay
    this.delay = ctx.createDelay(2.0); this.delay.delayTime.value = 0.62;
    const fb = ctx.createGain(); fb.gain.value = 0.42;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2200;
    this.delay.connect(dlp).connect(fb).connect(this.delay);
    this.delay.connect(this.reverb);
    this.delay.connect(this.master);

    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.5;
    this.musicBus.connect(this.reverb); this.musicBus.connect(this.delay);
    const dry = ctx.createGain(); dry.gain.value = 0.25; this.musicBus.connect(dry).connect(this.master);

    this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = 0.6;
    this.sfxBus.connect(this.master);
    const sfxRev = ctx.createGain(); sfxRev.gain.value = 0.3; this.sfxBus.connect(sfxRev).connect(this.reverb);

    this.buildDrone();
    this.buildEngine();
    this.buildHum();
    this.noiseBuf = this.makeNoise(2);
  }

  makeIR(sec, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  makeNoise(sec, brown = false) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
    }
    return buf;
  }

  buildDrone() {
    const ctx = this.ctx;
    this.droneGain = ctx.createGain(); this.droneGain.gain.value = 0.0;
    this.droneFilter = ctx.createBiquadFilter(); this.droneFilter.type = 'lowpass'; this.droneFilter.frequency.value = 500; this.droneFilter.Q.value = 2;
    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.reverb);
    this.droneGain.connect(this.master);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05;
    const lfoG = ctx.createGain(); lfoG.gain.value = 300;
    lfo.connect(lfoG).connect(this.droneFilter.frequency); lfo.start();
    this.droneOsc = [];
    const ratios = [0.5, 1, 1.5, 2, 3.01];
    const types = ['sine', 'sawtooth', 'triangle', 'sawtooth', 'sine'];
    ratios.forEach((r, i) => {
      const o = ctx.createOscillator();
      o.type = types[i];
      o.frequency.value = this.root * r;
      o.detune.value = (Math.random() - 0.5) * 14;
      const g = ctx.createGain(); g.gain.value = [0.5, 0.12, 0.25, 0.08, 0.1][i];
      o.connect(g).connect(this.droneFilter);
      o.start();
      this.droneOsc.push({ o, r });
    });
    this.droneGain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 6);
  }

  buildEngine() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.makeNoise(3, true);
    src.loop = true;
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 200;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    src.connect(this.engFilter).connect(this.engGain).connect(this.master);
    src.start();
    const sub = ctx.createOscillator(); sub.type = 'sawtooth'; sub.frequency.value = 42;
    const subF = ctx.createBiquadFilter(); subF.type = 'lowpass'; subF.frequency.value = 120;
    this.subGain = ctx.createGain(); this.subGain.gain.value = 0;
    sub.connect(subF).connect(this.subGain).connect(this.master);
    sub.start();
    this.subOsc = sub;
    // stellar rumble
    const rs = ctx.createBufferSource(); rs.buffer = this.makeNoise(3, true); rs.loop = true;
    const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 90;
    this.rumbleGain = ctx.createGain(); this.rumbleGain.gain.value = 0;
    rs.connect(rf).connect(this.rumbleGain).connect(this.master); rs.start();
  }

  buildHum() {
    const ctx = this.ctx;
    this.humGain = ctx.createGain(); this.humGain.gain.value = 0;
    this.humGain.connect(this.reverb); this.humGain.connect(this.master);
    [55, 55.4, 82.5, 110.3, 164.6].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = i < 2 ? 'sine' : 'triangle'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = [0.5, 0.5, 0.2, 0.12, 0.05][i];
      o.connect(g).connect(this.humGain); o.start();
    });
  }

  setSystem(seed, kind) {
    if (!this.ctx) return;
    const roots = [98, 103.8, 110, 116.5, 123.5, 130.8, 87.3, 92.5];
    const scales = [[0, 3, 5, 7, 10, 12, 15, 17, 19, 22], [0, 2, 4, 7, 9, 12, 14, 16, 19, 21], [0, 2, 3, 7, 8, 12, 14, 15, 19, 20], [0, 4, 7, 11, 12, 14, 16, 19, 23, 24]];
    this.root = roots[seed % roots.length] * (kind === 'blackhole' ? 0.5 : 1);
    this.scale = scales[(seed >> 3) % scales.length];
    this.mood = kind;
    const t = this.ctx.currentTime;
    this.droneOsc.forEach(({ o, r }) => o.frequency.exponentialRampToValueAtTime(this.root * r, t + 4));
    this.droneFilter.frequency.setTargetAtTime(kind === 'blackhole' ? 260 : kind === 'pulsar' ? 900 : 520, t, 2);
  }

  update(dt, s) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const thr = s.throttle * (s.boost ? 1.6 : 1);
    this.engGain.gain.setTargetAtTime(s.inFlight ? 0.05 + thr * 0.22 : 0, t, 0.2);
    this.engFilter.frequency.setTargetAtTime(150 + thr * 900, t, 0.2);
    this.subGain.gain.setTargetAtTime(s.inFlight ? thr * 0.06 : 0, t, 0.3);
    this.subOsc.frequency.setTargetAtTime(38 + thr * 30, t, 0.3);
    this.rumbleGain.gain.setTargetAtTime(Math.min(0.5, s.starProximity * 0.5), t, 0.5);
    this.humGain.gain.setTargetAtTime(Math.min(0.25, s.hum * 0.25), t, 1.0);
    // generative notes
    if (t > this.nextNote && this.enabled) {
      this.nextNote = t + 1.5 + Math.random() * (this.mood === 'warp' ? 0.5 : 4.5);
      const n = this.scale[Math.floor(Math.random() * this.scale.length)];
      const oct = Math.random() < 0.3 ? 2 : Math.random() < 0.6 ? 4 : 8;
      this.pluck(this.root * oct * Math.pow(2, n / 12), 0.05 + Math.random() * 0.05, 3 + Math.random() * 3);
      if (Math.random() < 0.25) {
        const n2 = this.scale[Math.floor(Math.random() * this.scale.length)];
        setTimeout(() => this.pluck(this.root * oct * Math.pow(2, n2 / 12), 0.04, 4), 300 + Math.random() * 600);
      }
    }
    if (this.mood === 'pulsar' && s.pulse) this.click();
  }

  pluck(freq, vol = 0.05, dur = 3) {
    const ctx = this.ctx; const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = freq * 2.003;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.3;
    o.connect(g); o2.connect(g2).connect(g);
    g.connect(this.musicBus);
    o.start(t); o2.start(t); o.stop(t + dur); o2.stop(t + dur);
  }

  tone(freq, dur = 0.12, vol = 0.08, type = 'sine', slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  blip() { this.tone(1400, 0.06, 0.04, 'sine', 1800); }
  select() { this.tone(900, 0.08, 0.05, 'triangle', 1300); }
  deny() { this.tone(220, 0.25, 0.08, 'square', 140); }
  click() { this.tone(3000, 0.015, 0.05, 'square'); }

  chime() {
    if (!this.ctx) return;
    [0, 4, 7, 12, 16].forEach((n, i) => setTimeout(() => this.pluck(this.root * 4 * Math.pow(2, n / 12), 0.07, 2.5), i * 90));
  }
  revelation() {
    if (!this.ctx) return;
    [0, 7, 12, 19, 24, 31].forEach((n, i) => setTimeout(() => this.pluck(this.root * 2 * Math.pow(2, n / 12), 0.08, 6), i * 220));
  }

  scanStart() {
    if (!this.ctx || this.scanOsc) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(300, t);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 14;
    const lg = ctx.createGain(); lg.gain.value = 40; lfo.connect(lg).connect(o.frequency); lfo.start();
    const g = ctx.createGain(); g.gain.value = 0.04;
    o.connect(g).connect(this.sfxBus); o.start();
    this.scanOsc = { o, lfo, g };
  }
  scanProgress(p) { if (this.scanOsc) this.scanOsc.o.frequency.setTargetAtTime(300 + p * 900, this.ctx.currentTime, 0.05); }
  scanStop() {
    if (!this.scanOsc) return;
    const { o, lfo, g } = this.scanOsc; const t = this.ctx.currentTime;
    g.gain.setTargetAtTime(0, t, 0.05); o.stop(t + 0.3); lfo.stop(t + 0.3);
    this.scanOsc = null;
  }

  jumpCharge(dur) {
    if (!this.ctx) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(50, t); o.frequency.exponentialRampToValueAtTime(420, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(200, t); f.frequency.exponentialRampToValueAtTime(4000, t + dur); f.Q.value = 8;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.12, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.3);
    o.connect(f).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + dur + 0.4);
    this.chargeNodes = { o, g };
  }
  cancelCharge() {
    if (this.chargeNodes) { try { this.chargeNodes.g.gain.cancelScheduledValues(0); this.chargeNodes.g.gain.value = 0; this.chargeNodes.o.stop(); } catch (e) { /* noop */ } this.chargeNodes = null; }
  }

  warp(dur) {
    if (!this.ctx) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(1800, t + dur * 0.5); f.frequency.exponentialRampToValueAtTime(300, t + dur); f.Q.value = 1.5;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.4); g.gain.setValueAtTime(0.35, t + dur - 0.8); g.gain.linearRampToValueAtTime(0, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus); src.start(t); src.stop(t + dur + 0.1);
    // shimmering chord
    [1, 1.5, 2, 3, 4].forEach((r, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = this.root * 2 * r;
      const og = ctx.createGain(); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.03 / (i + 1), t + 1.5); og.gain.linearRampToValueAtTime(0, t + dur);
      o.connect(og).connect(this.musicBus); o.start(t); o.stop(t + dur + 0.1);
    });
    this.boom(0.5);
  }

  boom(vol = 0.6) {
    if (!this.ctx) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.8);
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 2.3);
  }

  alarm() {
    this.tone(880, 0.15, 0.06, 'square');
    setTimeout(() => this.tone(660, 0.15, 0.06, 'square'), 180);
  }

  song() {
    // leviathan song: slow gliding tones
    if (!this.ctx) return;
    const ctx = this.ctx; const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    const base = 180 + Math.random() * 200;
    o.frequency.setValueAtTime(base, t);
    o.frequency.exponentialRampToValueAtTime(base * (Math.random() < 0.5 ? 1.5 : 0.66), t + 2.5);
    o.frequency.exponentialRampToValueAtTime(base * 1.1, t + 4.5);
    const vib = ctx.createOscillator(); vib.frequency.value = 5; const vg = ctx.createGain(); vg.gain.value = 6; vib.connect(vg).connect(o.frequency);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 1); g.gain.linearRampToValueAtTime(0, t + 4.8);
    o.connect(g).connect(this.musicBus); o.start(t); vib.start(t); o.stop(t + 5); vib.stop(t + 5);
  }

  setVolume(v) { if (this.master) this.master.gain.value = v; }
}
