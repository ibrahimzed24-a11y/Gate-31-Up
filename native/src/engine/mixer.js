'use strict';
(function (root) {
  class Mixer {
    constructor(ctx) { this.ctx = ctx; }
    async init(moduleUrl) {
      await this.ctx.audioWorklet.addModule(moduleUrl);
      this.node = new AudioWorkletNode(this.ctx, 'g31-mixer', { numberOfOutputs: 1, outputChannelCount: [2] });
      this.node.port.onmessage = (e) => { const t = e.data.type; if (t === 'pong' && this._pong) { this._pong(); this._pong = null; } else if (t === 'state' && this._st) { this._st(e.data); this._st = null; } };
      this.node.connect(this.ctx.destination);
    }
    post(m) { this.node.port.postMessage(m); }
    load(deck, data, srcRate, bpm, firstBeat) { this.post({ type: 'load', deck, data, srcRate, bpm, firstBeat }); }
    play(deck, speed, pos) { this.post({ type: 'play', deck, speed, pos }); }
    setSync(on, master, opts = {}) { this.post({ type: 'sync', on, master, ...opts }); }
    setSplit(on) { this.post({ type: 'split', on }); }
    setLane(deck, lane, frames, values) { this.post({ type: 'lane', deck, lane, frames, values }); }
    sync() { return new Promise((r) => { this._pong = r; this.post({ type: 'ping' }); }); }
    // Transition hook for the mix engine. plan = { startFrame, bars, outDeck, inDeck, bpm, lanes?: {...} } -> automation lanes.
    // Default plan "bassSwap": incoming enters with lows cut, outgoing lows cut at the midpoint, outgoing fades out at the end via EQ (gain stays at 1 until EQ is closed).
    applyTransition(plan, outRate) {
      const framesPerBar = (60 / plan.bpm) * 4 * outRate, len = plan.bars * framesPerBar, s = plan.startFrame, e = s + len;
      const L = plan.lanes || Mixer.defaultBassSwap(s, e);
      for (const k of Object.keys(L)) this.setLane(plan[k.startsWith('out') ? 'outDeck' : 'inDeck'], k.replace(/^(out|in)_/, ''), L[k].frames, L[k].values);
      return { startFrame: s, endFrame: e, lengthFrames: len };
    }
    static defaultBassSwap(s, e) {
      const m = Math.round((s + e) / 2), q = Math.round(s + (e - s) * 0.75);
      return {
        in_low: { frames: [s, m - 1, m, e], values: [0, 0, 1, 1] },       // incoming bass enters at the midpoint
        out_low: { frames: [s, m - 1, m, e], values: [1, 1, 0, 0] },      // outgoing bass leaves at the same instant
        in_high: { frames: [s, e], values: [0.2, 1] },                    // incoming highs open gradually
        out_high: { frames: [s, q, e], values: [1, 1, 0] },               // outgoing highs close over the last quarter
        out_mid: { frames: [s, m, e], values: [1, 1, 0] },
        in_mid: { frames: [s, m, e], values: [0.3, 1, 1] },
      };
    }
  }
  root.G31Mixer = Mixer;
})(typeof window !== 'undefined' ? window : globalThis);
