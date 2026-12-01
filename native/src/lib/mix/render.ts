import { lerp } from './level';
import { MIX_BEATS, type MixCurves, type MixPlan } from './types';
/** Interface for the native deck: automation values at a beat of the 64-bar window (beat 0 = start of A's window). dB for EQ, linear for gain. */
export interface MixState { gainA: number; gainB: number; eqA: { low: number; mid: number; high: number }; eqB: { low: number; mid: number; high: number } }
export function evaluateMix(c: MixCurves, beat: number): MixState {
    const b = Math.max(0, Math.min(MIX_BEATS, beat)), e = (l: MixCurves['eqA']) => ({ low: lerp(l.low, b), mid: lerp(l.mid, b), high: lerp(l.high, b) });
    return { gainA: lerp(c.gainA, b), gainB: lerp(c.gainB, b), eqA: e(c.eqA), eqB: e(c.eqB) };
}
/** Schedule in the audio clock: where in A's source samples the window starts, where B starts, B's playback rate, and automation keyed by A source sample.
 *  The native shell schedules these against its audio clock (not the UI clock) and applies the sample-rate conversion to B itself. */
export interface MixSchedule { sampleRate: number; startSampleA: number; startSampleB: number; rateB: number; samplesPerBeatA: number; windowSamplesA: number; points: { sampleA: number; state: MixState }[] }
export function toSchedule(p: MixPlan, step = 4): MixSchedule {
    const spb = (60 / p.sync.bpmA) * p.sync.sampleRate, pts: MixSchedule['points'] = [];
    for (let b = 0; b <= MIX_BEATS; b += step) pts.push({ sampleA: Math.round(p.sync.startSampleA + b * spb), state: evaluateMix(p.curves, b) });
    return { sampleRate: p.sync.sampleRate, startSampleA: p.sync.startSampleA, startSampleB: p.sync.startSampleB, rateB: p.sync.rateB, samplesPerBeatA: spb, windowSamplesA: Math.round(MIX_BEATS * spb), points: pts };
}
/** B's source position for an output sample n of the window (linear interpolation read) */
const readLin = (x: Float32Array, pos: number) => { const i = Math.floor(pos); if (i < 0 || i + 1 >= x.length) return 0; const f = pos - i; return x[i] * (1 - f) + x[i + 1] * f; };
/** three-band split with time-varying gains. Bands sum back to the input when all gains are 1. */
class Bands {
    private l1 = 0; private l2 = 0; private l3 = 0; private l4 = 0; private h1 = 0; private h2 = 0; private aL: number; private aH: number;
    constructor(sr: number) { this.aL = 1 - Math.exp(-2 * Math.PI * 575 / sr); this.aH = 1 - Math.exp(-2 * Math.PI * Math.min(4000, sr * 0.45) / sr); }
    run(s: number, gl: number, gm: number, gh: number): number {
        this.l1 += this.aL * (s - this.l1); this.l2 += this.aL * (this.l1 - this.l2); this.l3 += this.aL * (this.l2 - this.l3); this.l4 += this.aL * (this.l3 - this.l4);
        this.h1 += this.aH * (s - this.h1); this.h2 += this.aH * (this.h1 - this.h2);
        const low = this.l4, high = s - this.h2, mid = s - low - high; return low * gl + mid * gm + high * gh;
    }
}
const lin = (db: number) => Math.pow(10, db / 20);
/** Offline render of the 64-bar window, mono: A from startSampleA at rate 1, B from startSampleB at rateB, through the plan's EQ and gain lanes. Used for tests, not realtime. */
export function renderWindow(p: MixPlan, A: Float32Array, B: Float32Array): Float32Array {
    let s = evaluateMix(p.curves, 0), lA = [0, 0, 0], lB = [0, 0, 0]; const sr = p.sync.sampleRate, spb = (60 / p.sync.bpmA) * sr, n = Math.round(MIX_BEATS * spb), out = new Float32Array(n), ba = new Bands(sr), bb = new Bands(sr);
    for (let i = 0; i < n; i++) {
        if (i % 64 === 0 || i === 0) { /* automation is smooth over beats; evaluating per sample below keeps it exact */ }
        if (i % 16 === 0) { s = evaluateMix(p.curves, i / spb); lA = [lin(s.eqA.low), lin(s.eqA.mid), lin(s.eqA.high)]; lB = [lin(s.eqB.low), lin(s.eqB.mid), lin(s.eqB.high)]; } // automation moves over beats; refreshing every 16 samples (0.4 ms) is exact enough
        const a = ba.run(A[p.sync.startSampleA + i] ?? 0, lA[0], lA[1], lA[2]) * s.gainA;
        const b = bb.run(readLin(B, p.sync.startSampleB + i * p.sync.rateB), lB[0], lB[1], lB[2]) * s.gainB;
        out[i] = a + b;
    }
    return out;
}

/** worst per-bar level against the first 4 bars, dB, measured on rendered audio (this is the real number; the model in level.ts is only a predictor) */
export function renderedWorstDipDb(out: Float32Array, samplesPerBeat: number): number {
    const bar = (k: number) => { let s = 0; const i0 = Math.round(k * 4 * samplesPerBeat), i1 = Math.min(out.length, Math.round((k + 1) * 4 * samplesPerBeat)); for (let i = i0; i < i1; i++) s += out[i] * out[i]; return s / Math.max(1, i1 - i0); };
    const ref = (bar(0) + bar(1) + bar(2) + bar(3)) / 4 + 1e-12; let w = 0; for (let k = 4; k < 64; k++) w = Math.min(w, 10 * Math.log10((bar(k) + 1e-12) / ref)); return w;
}
