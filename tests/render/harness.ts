import vm from 'node:vm';
import { SHIFTER_SRC } from '../../src/engine/engine';

// Rendered-audio harness. The worklets the app loads are one JavaScript source string (SHIFTER_SRC in
// engine.ts); this runs that same string in a sandbox with the two globals an AudioWorkletGlobalScope
// provides, so the numbers below come from the shipped DSP code rather than a copy of it.
export const SR = 48000;
export const QUANTUM = 128;

type Proc = { process(i: Float32Array[][], o: Float32Array[][], p?: Record<string, Float32Array>): boolean };

export function loadWorklets(sr = SR): Record<string, new () => Proc> {
    const reg: Record<string, new () => Proc> = {};
    const sandbox = {
        sampleRate: sr, Math, Float32Array,
        AudioWorkletProcessor: class { port = { onmessage: null as unknown, postMessage: () => {} }; },
        registerProcessor: (n: string, c: new () => Proc) => { reg[n] = c; },
    };
    vm.runInNewContext(SHIFTER_SRC, sandbox);
    return reg;
}

/** push whole channels through one worklet in 128-frame quanta, the way the audio thread does */
export function renderProcessor(name: string, input: Float32Array[], params: Record<string, Float32Array> = {}, sr = SR): Float32Array[] {
    const Ctor = loadWorklets(sr)[name];
    if (!Ctor) throw new Error(`worklet ${name} is not registered in SHIFTER_SRC`);
    const proc = new Ctor(), n = input[0].length;
    const out = input.map(() => new Float32Array(n));
    for (let off = 0; off < n; off += QUANTUM) {
        const len = Math.min(QUANTUM, n - off);
        const ib = input.map((c) => c.subarray(off, off + len));
        const ob = input.map(() => new Float32Array(QUANTUM));
        proc.process([ib], [ob], params);
        for (let c = 0; c < input.length; c++) out[c].set(ob[c].subarray(0, len), off);
    }
    return out;
}

export const sine = (hz: number, seconds: number, amp = 0.5, sr = SR): Float32Array => {
    const x = new Float32Array(Math.round(sr * seconds));
    for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * hz * i / sr);
    return x;
};

export const impulse = (at: number, seconds: number, amp = 0.5, sr = SR): Float32Array => {
    const x = new Float32Array(Math.round(sr * seconds)); x[at] = amp; return x;
};

export const peak = (x: Float32Array, from = 0): number => { let m = 0; for (let i = from; i < x.length; i++) if (Math.abs(x[i]) > m) m = Math.abs(x[i]); return m; };
export const peakIndex = (x: Float32Array): number => { let m = 0, at = -1; for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > m) { m = Math.abs(x[i]); at = i; } return at; };

/** fundamental of a rendered block, by autocorrelation with parabolic refinement (100 Hz to 1 kHz) */
export function pitchHz(x: Float32Array, sr = SR): number {
    const n = x.length, minLag = Math.floor(sr / 1000), maxLag = Math.floor(sr / 100);
    const score: number[] = [];
    for (let lag = minLag; lag <= maxLag; lag++) { let s = 0; for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag]; score.push(s / (n - lag)); }
    let best = 0;
    for (let i = 1; i < score.length; i++) if (score[i] > score[best]) best = i;
    const lag = minLag + best;
    const y0 = score[best - 1] ?? score[best], y1 = score[best], y2 = score[best + 1] ?? score[best];
    const d = (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
    return sr / (lag + (isFinite(d) ? d : 0));
}
