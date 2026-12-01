// Two-deck mixer worklet with closed-loop beat sync and automation lanes, all on the audio clock.
// process(): no allocation, no locks, no I/O, no messages posted. Control arrives via port.onmessage (outside process()).
const NPTS = 320, WRAP = (x) => x - Math.floor(x + 0.5); // wrap to [-0.5, 0.5)
const LP_LO = 200, LP_HI = 2500;
class Biquad { // transposed direct form II, Butterworth Q=1/sqrt2; LR4 = two cascaded
  constructor(type, fc, fs) {
    const w = 2 * Math.PI * fc / fs, c = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2), a0 = 1 + al;
    if (type === 'lp') { this.b0 = (1 - c) / 2 / a0; this.b1 = (1 - c) / a0; this.b2 = this.b0; } else { this.b0 = (1 + c) / 2 / a0; this.b1 = -(1 + c) / a0; this.b2 = this.b0; }
    this.a1 = -2 * c / a0; this.a2 = (1 - al) / a0; this.z1 = 0; this.z2 = 0;
  }
  run(x) { const y = this.b0 * x + this.z1; this.z1 = this.b1 * x - this.a1 * y + this.z2; this.z2 = this.b2 * x - this.a2 * y; return y; }
}
class Lane { // piecewise-linear automation vs output frame; monotonic read index, preallocated
  constructor(def) { this.f = new Float64Array(NPTS); this.v = new Float64Array(NPTS); this.n = 0; this.i = 0; this.def = def; }
  set(frames, values) { const n = Math.min(frames.length, NPTS); for (let k = 0; k < n; k++) { this.f[k] = frames[k]; this.v[k] = values[k]; } this.n = n; this.i = 0; }
  at(frame) {
    const n = this.n; if (n === 0) return this.def;
    if (frame <= this.f[0]) return this.v[0]; if (frame >= this.f[n - 1]) return this.v[n - 1];
    let i = this.i; if (this.f[i] > frame) i = 0;
    while (this.f[i + 1] < frame) i++; this.i = i;
    const f0 = this.f[i], f1 = this.f[i + 1]; return this.v[i] + (this.v[i + 1] - this.v[i]) * ((frame - f0) / (f1 - f0));
  }
}
class DeckState {
  constructor() {
    this.src = null; this.srcRate = 44100; this.pos = 0; this.speed = 1; this.bpm = 120; this.firstBeat = 0; this.playing = false; this.loopOn = false; this.loopStart = 0; this.loopEnd = 0;
    this.gain = new Lane(1); this.low = new Lane(1); this.mid = new Lane(1); this.high = new Lane(1);
    this.f = [new Biquad('lp', LP_LO, sampleRate), new Biquad('lp', LP_LO, sampleRate), new Biquad('hp', LP_LO, sampleRate), new Biquad('hp', LP_LO, sampleRate), new Biquad('lp', LP_HI, sampleRate), new Biquad('lp', LP_HI, sampleRate), new Biquad('hp', LP_HI, sampleRate), new Biquad('hp', LP_HI, sampleRate)];
  }
}
class MixerProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.d = [new DeckState(), new DeckState()];
    this.split = false; this.syncOn = false; this.kP = 0.5; this.kI = 0; this.integ = 0; this.maxCorr = 0.03; this.master = 0;
    this.aLo = 1 - Math.exp(-2 * Math.PI * LP_LO / sampleRate); this.aHi = 1 - Math.exp(-2 * Math.PI * LP_HI / sampleRate);
    this.slaveSpeed = 1; this.lastErrBeats = 0; this.blocks = 0; this.expect = -1; this.gaps = 0; this.missedFrames = 0; this.startFrame = -1; this.startDeck = 1; this.startPos = 0; this.startSpeed = 1;
    this.port.onmessage = (e) => this.onMsg(e.data);
  }
  beatsOf(d) { return (d.pos - d.firstBeat) / (d.srcRate * 60 / d.bpm); }
  onMsg(m) {
    const d = this.d[m.deck];
    switch (m.type) {
      case 'load': d.src = m.data; d.srcRate = m.srcRate; d.bpm = m.bpm; d.firstBeat = m.firstBeat; d.pos = m.pos || 0; break;
      case 'play': d.playing = true; if (m.speed) d.speed = m.speed; if (m.pos !== undefined) d.pos = m.pos; break;
      case 'pause': d.playing = false; break;
      case 'lane': d[m.lane].set(m.frames, m.values); break;
      case 'sync': this.syncOn = m.on; this.master = m.master; if (m.kP) this.kP = m.kP; if (m.kI !== undefined) this.kI = m.kI; this.integ = 0; if (m.maxCorr) this.maxCorr = m.maxCorr; break;
      case 'split': this.split = m.on; break;
      case 'grid': d.bpm = m.bpm; d.firstBeat = m.firstBeat; break;
      case 'seek': d.pos = m.pos; break;
      case 'loop': if (m.on) { d.loopStart = m.start; d.loopEnd = m.end; d.loopOn = true; } else d.loopOn = false; break;
      case 'startAt': this.startFrame = m.frame; this.startDeck = m.deck; this.startPos = m.pos; this.startSpeed = m.speed; break;
      case 'cancel': this.startFrame = -1; this.syncOn = false; for (const x of this.d) { x.gain.n = 0; x.low.n = 0; x.mid.n = 0; x.high.n = 0; } break;
      case 'ping': this.port.postMessage({ type: 'pong' }); break;
      case 'state': this.port.postMessage({ type: 'state', errBeats: this.lastErrBeats, slaveSpeed: this.slaveSpeed, blocks: this.blocks, gaps: this.gaps, missedFrames: this.missedFrames, frame: currentFrame, sr: sampleRate, pos: [this.d[0].pos, this.d[1].pos], speed: [this.d[0].speed, this.d[1].speed], playing: [this.d[0].playing, this.d[1].playing], loop: [this.d[0].loopOn, this.d[1].loopOn], pendingStart: this.startFrame }); break;
    }
  }
  process(_in, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0], n = L.length;
    const A = this.d[0], B = this.d[1];
    // underrun detection: the audio clock must advance by exactly one quantum per call; a larger step means the system dropped blocks
    if (this.expect >= 0 && currentFrame !== this.expect) { this.gaps++; this.missedFrames += currentFrame - this.expect; }
    this.expect = currentFrame + n;
    // closed-loop sync, once per render quantum, on audio-thread state only
    if (this.syncOn) {
      const m = this.d[this.master], s = this.d[1 - this.master];
      if (m.playing && s.playing) {
        const err = WRAP(this.beatsOf(s) - this.beatsOf(m)); this.lastErrBeats = err;
        const base = (m.bpm * m.speed) / s.bpm; // tempo match, nominal
        if (Math.abs(err) < 0.03) this.integ += err * (n / sampleRate); else this.integ = 0; if (this.integ > 0.02 / this.kI) this.integ = 0.02 / this.kI; else if (this.integ < -0.02 / this.kI) this.integ = -0.02 / this.kI; // anti-windup
        let corr = -this.kP * err - this.kI * this.integ; if (corr > this.maxCorr) corr = this.maxCorr; else if (corr < -this.maxCorr) corr = -this.maxCorr;
        s.speed = base * (1 + corr); this.slaveSpeed = s.speed;
      }
    }
    const stepA = A.src ? A.srcRate / sampleRate * A.speed : 0, stepB = B.src ? B.srcRate / sampleRate * B.speed : 0;
    for (let i = 0; i < n; i++) {
      const frame = currentFrame + i;
      if (this.startFrame >= 0 && frame >= this.startFrame) { const sd = this.d[this.startDeck]; sd.pos = this.startPos; sd.speed = this.startSpeed; sd.playing = true; this.startFrame = -1; }
      let a = 0, b = 0;
      for (let k = 0; k < 2; k++) {
        const d = this.d[k]; let v = 0;
        if (d.playing && d.src && d.pos >= 0 && d.pos < d.src.length - 1) {
          const i0 = d.pos | 0, f = d.pos - i0; v = d.src[i0] * (1 - f) + d.src[i0 + 1] * f; d.pos += d.srcRate / sampleRate * d.speed;
          if (d.loopOn && d.pos >= d.loopEnd) d.pos = d.loopStart + (d.pos - d.loopEnd);
        }
        if (d.low.n === 0 && d.mid.n === 0 && d.high.n === 0) { // flat EQ: exact pass-through (the LR4 split is magnitude-flat but not phase-flat)
          const y0 = v * d.gain.at(frame); if (k === 0) a = y0; else b = y0; continue;
        }
        const F = d.f, lo = F[1].run(F[0].run(v)), rest = F[3].run(F[2].run(v)), mi = F[5].run(F[4].run(rest)), hi = F[7].run(F[6].run(rest)); // Linkwitz-Riley 4th order
        const y = (lo * d.low.at(frame) + mi * d.mid.at(frame) + hi * d.high.at(frame)) * d.gain.at(frame);
        if (k === 0) a = y; else b = y;
      }
      if (this.split) { L[i] = a; R[i] = b; } else { const s = a + b; L[i] = s; R[i] = s; }
    }
    this.blocks++; return true;
  }
}
registerProcessor('g31-mixer', MixerProcessor);
