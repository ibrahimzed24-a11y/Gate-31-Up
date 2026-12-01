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
      case 'ping': this.port.postMessage({ type: 'pong' }); break;
      case 'flush': this.port.postMessage({ type: 'report', frames: Array.from(this.logFrame.subarray(0, this.nLog)), positions: Array.from(this.logPos.subarray(0, this.nLog)), maxProcessMs: this.maxProcessMs, blocks: this.blocks, missedSchedules: this.missedSchedules, pos: this.pos }); break;
    }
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
        const i0 = pos | 0, f = pos - i0; v = src[i0] * (1 - f) + src[i0 + 1] * f; pos += step;
      }
      ch0[i] = v;
    }
    for (let c = 1; c < out.length; c++) out[c].set(ch0);
    this.pos = pos; this.blocks++;
    return true;
  }
}
registerProcessor('g31-deck', DeckProcessor);
