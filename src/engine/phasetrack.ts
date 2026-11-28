/** Onset-based phase tracker for a running blend. An AudioWorklet watches both decks (taken before the EQ and faders, kick band only), time-stamps every beat onset in audio
 *  samples, and the main thread pairs B's onsets with A's and nudges B's playback rate by at most +-0.3% so the two stay on the same beat.
 *  The beat grid is not used (a grid check is always about 0 on constant-tempo tracks). Both inputs share one worklet, so their latency cancels in B minus A. */
import type { Engine, Deck } from './engine';

export const MAX_NUDGE = 0.003, DEADBAND = 0.0015, HORIZON = 1;

const SRC = `class PT extends AudioWorkletProcessor {
  constructor() { super(); this.env = [0, 0]; this.slow = [0, 0]; this.last = [-1, -1]; this.armed = [true, true]; }
  process(inputs) {
    for (let d = 0; d < 2; d++) { const c = inputs[d] && inputs[d][0]; if (!c) continue;
      for (let i = 0; i < c.length; i++) { const x = Math.abs(c[i]); this.env[d] += (x - this.env[d]) * (x > this.env[d] ? 0.05 : 0.0008);
        const t = (currentFrame + i) / sampleRate;
        const thr = 1.5 * this.slow[d] + 0.04;
        if (this.armed[d] && this.env[d] > thr && t - this.last[d] > 0.25) { this.last[d] = t; this.armed[d] = false; this.port.postMessage({ d: d, t: t }); } else if (this.env[d] < 1.1 * this.slow[d] + 0.02) this.armed[d] = true;
        this.slow[d] += 0.0008 * (this.env[d] - this.slow[d]); } }
    return true; } }
registerProcessor('g31-phase', PT);`;
const loaded = new WeakSet<BaseAudioContext>();

export class PhaseTracker {
    private node: AudioWorkletNode | null = null; private aT: number[] = []; private offs: number[] = []; private base = 0; private on = false;
    /** diagnostics: every measured offset (seconds, positive = B late) and the nudge applied */
    log: { t: number; off: number; nudge: number }[] = [];
    constructor(private e: Engine, private A: Deck, private B: Deck, private until: () => boolean) {}
    async start() {
        const ctx = this.e.ctx; this.base = this.B.rate; this.on = true;
        try {
            if (!loaded.has(ctx)) { await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([SRC], { type: 'text/javascript' }))); loaded.add(ctx); }
            if (!this.on) return;
            const n = new AudioWorkletNode(ctx, 'g31-phase', { numberOfInputs: 2, numberOfOutputs: 0 });
            n.port.onmessage = (ev) => this.onset(ev.data.d, ev.data.t);
            // tap BEFORE each deck's EQ and fader (B's kick is still cut at the start of a bass swap) and keep only the kick band (below about 140 Hz)
            for (const [d, k] of [[this.A, 0], [this.B, 1]] as const) { const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140; lp.Q.value = 0.7; d.trimG.connect(lp); lp.connect(n, 0, k); this.taps.push({ d, lp }); }
            this.node = n;
        } catch { this.on = false; }
    }
    stop() {
        this.on = false;
        for (const { d, lp } of this.taps) { try { d.trimG.disconnect(lp); } catch { /* already gone */ } lp.disconnect(); } this.taps = [];
        if (this.node) { this.node.port.onmessage = null; this.node.disconnect(); this.node = null; }
        if (this.base && Math.abs(this.B.rate - this.base) > 1e-9) this.B.setRate(this.base);
    }
    private bT: number[] = []; private taps: { d: Deck; lp: BiquadFilterNode }[] = [];
    private onset(d: number, t: number) {
        if (!this.on || this.until() || !this.A.playing || !this.B.playing) return;
        const mine = d === 0 ? this.aT : this.bT, other = d === 0 ? this.bT : this.aT;
        mine.push(t); if (mine.length > 8) mine.shift();
        // whichever deck's onset arrives second finds the other's within 45 ms (B may land before or after A)
        let best = 0.045, at = -1;
        for (let i = 0; i < other.length; i++) { const x = Math.abs(t - other[i]); if (x < best) { best = x; at = i; } }
        if (at < 0) return;
        const to = other[at]; other.splice(at, 1); mine.pop();
        this.sample(Math.max(t, to), d === 0 ? to - t : t - to);
    }
    private sample(t: number, off: number) {
        this.offs.push(off); if (this.offs.length > 5) this.offs.shift();
        const s = [...this.offs].sort((x, y) => x - y), med = s[s.length >> 1];
        if (this.offs.length < 3) { this.log.push({ t, off, nudge: 0 }); return; }
        const n = Math.abs(med) < DEADBAND ? 0 : Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, med / HORIZON));
        this.log.push({ t, off, nudge: n });
        const r = this.base * (1 + n); if (Math.abs(r - this.B.rate) > 1e-5) this.B.setRate(r);
    }
}
