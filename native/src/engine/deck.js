'use strict';
// Main-thread wrapper around the worklet. Works with AudioContext and OfflineAudioContext.
(function (root) {
  class Deck {
    constructor(ctx) { this.ctx = ctx; this.node = null; this.reports = []; }
    async init(moduleUrl) {
      await this.ctx.audioWorklet.addModule(moduleUrl);
      this.node = new AudioWorkletNode(this.ctx, 'g31-deck', { numberOfOutputs: 1, outputChannelCount: [2] });
      this.node.port.onmessage = (e) => { if (e.data.type === 'pong' && this._pong) { this._pong(); this._pong = null; } else if (e.data.type === 'report' && this._res) { this._res(e.data); this._res = null; } };
      this.node.connect(this.ctx.destination);
    }
    load(float32, srcRate) { this.node.port.postMessage({ type: 'load', data: float32, srcRate }); }
    play(speed, pos) { this.node.port.postMessage({ type: 'play', speed, pos }); }
    pause() { this.node.port.postMessage({ type: 'pause' }); }
    setSpeed(speed) { this.node.port.postMessage({ type: 'speed', speed }); }
    scheduleCueAtFrame(frame, cue, outRate) { // cue: from engine/cues.js, source sample position is exact
      this.node.port.postMessage({ type: 'schedule', frame, pos: cue.samplePosition });
    }
    sync() { return new Promise((res) => { this._pong = res; this.node.port.postMessage({ type: 'ping' }); }); } // all earlier messages are applied once this resolves
    report() { return new Promise((res) => { this._res = res; this.node.port.postMessage({ type: 'flush' }); }); }
  }
  root.G31Deck = Deck;
})(typeof window !== 'undefined' ? window : globalThis);
