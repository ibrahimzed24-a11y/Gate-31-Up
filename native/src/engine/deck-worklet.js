// AudioWorklet deck. process() allocates nothing, takes no locks, does no I/O, posts no messages.
// Cue jumps are scheduled on the audio clock (currentFrame), never on the UI clock.
// Messages arrive on the main-thread side of the port handler (outside process()).
const MAX_SCHED = 64, MAX_LOG = 256;
class DeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.src = null; this.srcRate = 44100; this.pos = 0; this.speed = 1; this.playing = false;
    this.schedFrame = new Float64Array(MAX_SCHED); this.schedPos = new Float64Array(MAX_SCHED); this.nSched = 0;
    this.logFrame = new Float64Array(MAX_LOG); this.logPos = new Float64Array(MAX_LOG); this.nLog = 0;
    this.maxProcessMs = 0; this.blocks = 0; this.missedSchedules = 0;
    // Loop with centred crossfade. Positions are integer source samples. The fade mixes audio past the loop end (out)
    // with the audio one loop length earlier (in); the loop keeps its exact length. Table built outside process().
    this.loopOn = false; this.loopRejected = 0; this.lStart = 0; this.lEnd = 0; this.lLen = 0; this.lH = 0; this.lW = 1; this.lSlip = false; this.slipPos = 0;
    this.fadeIn = new Float32Array(1025); this.fadeOut = new Float32Array(1025); this.fadeShape = ''; this.xfadeUsed = 0; this.loopWraps = 0;
    this.port.onmessage = (e) => this.onMsg(e.data);
  }
  onMsg(m) {
    switch (m.type) {
      case 'load': this.src = m.data; this.srcRate = m.srcRate; this.pos = 0; break;
      case 'play': this.playing = true; if (m.speed) this.speed = m.speed; if (m.pos !== undefined) this.pos = m.pos; break;
      case 'pause': this.playing = false; break;
      case 'speed': this.speed = m.speed; break;
      case 'schedule': // jump to source sample `pos` exactly at output frame `frame`
        if (this.nSched < MAX_SCHED) { this.schedFrame[this.nSched] = m.frame; this.schedPos[this.nSched] = m.pos; this.nSched++; } else this.missedSchedules++;
        break;
      case 'loop': this.setLoop(m); break;
      case 'loopoff': if (this.loopOn && this.lSlip) this.pos = this.slipPos; this.loopOn = false; break;
      case 'reloop': if (this.lLen > 0) { this.pos = this.lStart; this.loopOn = true; this.slipPos = this.pos; } break;
      case 'ping': this.port.postMessage({ type: 'pong' }); break;
      case 'flush': this.port.postMessage({ type: 'report', frames: Array.from(this.logFrame.subarray(0, this.nLog)), positions: Array.from(this.logPos.subarray(0, this.nLog)), loopWraps: this.loopWraps, loopRejected: this.loopRejected, xfadeUsed: this.xfadeUsed, maxProcessMs: this.maxProcessMs, blocks: this.blocks, missedSchedules: this.missedSchedules, pos: this.pos }); break;
    }
  }
  setLoop(m) { // m: { start, end (integer source samples, end exclusive), xfade (samples), shape: 'linear'|'equalpower', slip }
    const N = this.src ? this.src.length : 0, len = m.end - m.start;
    if (!Number.isInteger(m.start) || !Number.isInteger(m.end) || m.start < 0 || len < 16 || m.end > N) { this.loopOn = false; this.loopRejected++; return; }
    const want = m.xfade === undefined ? 64 : m.xfade;
    let x = Math.min(want, len >> 1, 2 * m.start, 2 * (N - m.end)); x -= x & 1; if (x < 2) x = 0;
    const shape = m.shape === 'equalpower' ? 'equalpower' : 'linear';
    if (shape !== this.fadeShape) {
      this.fadeShape = shape;
      for (let i = 0; i <= 1024; i++) { const t = i / 1024; this.fadeIn[i] = shape === 'linear' ? t : Math.sin(t * Math.PI / 2); this.fadeOut[i] = shape === 'linear' ? 1 - t : Math.cos(t * Math.PI / 2); }
    }
    this.lStart = m.start; this.lEnd = m.end; this.lLen = len; this.xfadeUsed = x; this.lH = x >> 1; this.lW = x > 0 ? x : 1; this.lSlip = !!m.slip; this.slipPos = this.pos; this.loopOn = true;
  }
  process(_in, outputs) {
    const out = outputs[0], ch0 = out[0], n = ch0.length, src = this.src;
    const step = src ? (this.srcRate / sampleRate) * this.speed : 0;
    let pos = this.pos;
    for (let i = 0; i < n; i++) {
      const frame = currentFrame + i;
      for (let k = 0; k < this.nSched; k++) {
        if (this.schedFrame[k] <= frame) { // fires on the exact frame (or immediately if late; late is logged by frame mismatch)
          pos = this.schedPos[k];
          if (this.nLog < MAX_LOG) { this.logFrame[this.nLog] = frame; this.logPos[this.nLog] = pos; this.nLog++; }
          this.schedFrame[k] = this.schedFrame[this.nSched - 1]; this.schedPos[k] = this.schedPos[this.nSched - 1]; this.nSched--; k--;
        }
      }
      let v = 0;
      if (this.playing && src && pos >= 0 && pos < src.length - 1) {
        const i0 = pos | 0, f = pos - i0; v = src[i0] * (1 - f) + src[i0 + 1] * f;
        if (this.loopOn) {
          const fs = pos - (this.lEnd - this.lH);
          if (this.lH > 0 && fs >= 0) { // inside the fade: blend with the audio one loop earlier
            const q = pos - this.lLen, j0 = Math.floor(q), u = fs / this.lW * 1024, g = u < 1023 ? u | 0 : 1023, gf = u - g, w = q - j0;
            v = (this.fadeOut[g] + gf * (this.fadeOut[g + 1] - this.fadeOut[g])) * v + (this.fadeIn[g] + gf * (this.fadeIn[g + 1] - this.fadeIn[g])) * (src[j0] * (1 - w) + src[j0 + 1] * w);
          }
          this.slipPos += step;
          pos += step;
          if (pos >= this.lEnd + this.lH && pos - step < this.lEnd + this.lH) { pos -= this.lLen; this.loopWraps++; }
        } else pos += step;
      }
      ch0[i] = v;
    }
    for (let c = 1; c < out.length; c++) out[c].set(ch0);
    this.pos = pos; this.blocks++;
    return true;
  }
}
registerProcessor('g31-deck', DeckProcessor);
