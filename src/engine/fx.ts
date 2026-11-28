// Gate 31 Studio FX bus: real transition effects on the mix bus.
// Same builder drives the realtime preview and the offline export (buildMix calls it once),
// so preview and export stay identical. Effects only act inside the transition window
// (plus a short tail for delay/reverb); outside it the mix passes through untouched.

import type { TransitionSpec, StudioTimeline } from './studio';

export type FxType = 'filter' | 'pumper' | 'delay' | 'riser' | 'reverb' | 'gate';
export interface FxSlot { type: FxType; on: boolean; k1: number; k2: number } // knobs 0..100

export const FX_DEFS: Record<FxType, { label: string; k1: string; k2: string }> = {
    filter: { label: 'FILTER', k1: 'CUTOFF', k2: 'RES' },
    pumper: { label: 'PUMPER', k1: 'DEPTH', k2: 'RATE' },
    delay: { label: 'DELAY', k1: 'TIME', k2: 'FDBK' },
    riser: { label: 'RISER', k1: 'LEVEL', k2: 'TONE' },
    reverb: { label: 'REVERB', k1: 'SIZE', k2: 'WET' },
    gate: { label: 'GATE', k1: 'DEPTH', k2: 'RATE' },
};

export const MAX_FX_SLOTS = 3;

/** default slots: filter pre-loaded and on (as in the approved mockup), pumper + delay ready but off */
export const defaultFx = (): FxSlot[] => [
    { type: 'filter', on: true, k1: 55, k2: 30 },
    { type: 'pumper', on: false, k1: 60, k2: 50 },
    { type: 'delay', on: false, k1: 50, k2: 35 },
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const knob = (v: number) => clamp01(v / 100);

/** generated stereo impulse response: exponentially decaying noise (no IR files, fully self-contained) */
export function makeIR(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const n = Math.max(1, Math.ceil(seconds * ctx.sampleRate));
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        let s = 987654 + c * 131;
        for (let i = 0; i < n; i++) {
            s = (s * 1103515245 + 12345) & 0x7fffffff;
            d[i] = ((s / 0x7fffffff) * 2 - 1) * Math.pow(1 - i / n, 2.4);
        }
    }
    return buf;
}

export interface FxBusHandle { input: GainNode; stop(): void }

/**
 * Build the mix-bus FX chain for one render. Order: gate -> pumper -> sweep filter -> (dry out)
 * with delay and reverb in parallel after the filter, and a generated-noise riser added at the end.
 * All automation is beat-synced to the master grid and limited to the transition window.
 */
export function buildFxBus(ctx: BaseAudioContext, spec: TransitionSpec, tl: StudioTimeline, t0: number, dest: AudioNode): FxBusHandle {
    const input = ctx.createGain();
    let head: AudioNode = input;
    const stops: Array<() => void> = [];
    const W0 = t0 + tl.wallStart, W1 = t0 + tl.wallEnd, beat = tl.beatLenMaster;
    const slots = (spec.fx || []).filter((f) => f && f.on).slice(0, MAX_FX_SLOTS);
    const get = (t: FxType) => slots.find((f) => f.type === t);

    // GATE: alternating gain segments at 1/8 or 1/16 notes
    const gate = get('gate');
    if (gate) {
        const g = ctx.createGain(); g.gain.value = 1;
        head.connect(g); head = g;
        const depth = knob(gate.k1);
        const sub = gate.k2 < 50 ? beat / 2 : beat / 4;
        g.gain.setValueAtTime(1, 0);
        for (let t = W0; t < W1 - 0.001; t += sub) {
            g.gain.setValueAtTime(1 - depth, t);
            g.gain.linearRampToValueAtTime(1, t + sub * 0.55);
        }
        g.gain.setValueAtTime(1, W1);
    }

    // PUMPER: duck at each rate interval, swell back over 85% of it
    const pump = get('pumper');
    if (pump) {
        const g = ctx.createGain(); g.gain.value = 1;
        head.connect(g); head = g;
        const depth = knob(pump.k1) * 0.9;
        const every = pump.k2 < 33 ? beat * 2 : pump.k2 < 66 ? beat : beat / 2;
        g.gain.setValueAtTime(1, 0);
        for (let t = W0; t < W1 - 0.001; t += every) {
            g.gain.setValueAtTime(1 - depth, t);
            g.gain.linearRampToValueAtTime(1, t + every * 0.85);
        }
        g.gain.setValueAtTime(1, W1);
    }

    // FILTER: resonant low-pass sweep that closes over the transition, reopens on the last half beat
    const flt = get('filter');
    if (flt) {
        const f = ctx.createBiquadFilter(); f.type = 'lowpass';
        f.Q.value = 0.7 + knob(flt.k2) * 11;
        const top = 19000;
        const bottom = Math.max(60, top * Math.pow(250 / top, knob(flt.k1)));
        f.frequency.setValueAtTime(top, 0);
        f.frequency.setValueAtTime(top, W0);
        f.frequency.exponentialRampToValueAtTime(bottom, W1);
        f.frequency.exponentialRampToValueAtTime(top, W1 + beat * 0.5);
        head.connect(f); head = f;
    }

    head.connect(dest);

    // DELAY: beat-synced echo in parallel, wet only in the window + 2-beat tail, loop closed after the tail
    const dly = get('delay');
    if (dly) {
        const time = dly.k1 < 33 ? beat / 2 : dly.k1 < 66 ? beat : beat * 1.5;
        const d = ctx.createDelay(Math.max(2, time * 2));
        d.delayTime.value = time;
        const fb = ctx.createGain(); fb.gain.value = Math.min(0.45, knob(dly.k2) * 0.5);
        const wet = ctx.createGain(); wet.gain.value = 0;
        wet.gain.setValueAtTime(0, W0);
        wet.gain.linearRampToValueAtTime(0.35, W0 + beat);
        wet.gain.setValueAtTime(0.35, W1);
        wet.gain.linearRampToValueAtTime(0, W1 + beat * 2);
        head.connect(d); d.connect(fb); fb.connect(d); d.connect(wet); wet.connect(dest);
        fb.gain.setValueAtTime(fb.gain.value, W1 + beat * 2);
        fb.gain.linearRampToValueAtTime(0, W1 + beat * 2 + 0.05);
    }

    // REVERB: generated-IR convolver in parallel, wet only in the window + 1-beat tail
    const rev = get('reverb');
    if (rev) {
        const size = 0.3 + knob(rev.k1) * 2.2;
        const conv = ctx.createConvolver(); conv.buffer = makeIR(ctx, size);
        const wet = ctx.createGain(); wet.gain.value = 0;
        const amt = 0.08 + knob(rev.k2) * 0.4;
        wet.gain.setValueAtTime(0, W0);
        wet.gain.linearRampToValueAtTime(amt, W0 + beat);
        wet.gain.setValueAtTime(amt, W1);
        wet.gain.linearRampToValueAtTime(0, W1 + beat);
        head.connect(conv); conv.connect(wet); wet.connect(dest);
    }

    // RISER: filtered noise swell across the window, hard release at the end
    const ris = get('riser');
    if (ris) {
        const len = (W1 - W0) + 0.3;
        const nb = ctx.createBuffer(2, Math.max(1, Math.ceil(len * ctx.sampleRate)), ctx.sampleRate);
        for (let c = 0; c < 2; c++) {
            const d = nb.getChannelData(c);
            let s = 24680 + c * 97;
            for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = (s / 0x7fffffff) * 2 - 1; }
        }
        const src = ctx.createBufferSource(); src.buffer = nb;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
        bp.frequency.setValueAtTime(500, W0);
        bp.frequency.exponentialRampToValueAtTime(600 + knob(ris.k2) * 7000, W1);
        const g = ctx.createGain();
        const lvl = Math.max(0.0002, knob(ris.k1) * 0.4);
        g.gain.setValueAtTime(0.0001, W0);
        g.gain.exponentialRampToValueAtTime(lvl, W1);
        g.gain.linearRampToValueAtTime(0, W1 + 0.08);
        src.connect(bp); bp.connect(g); g.connect(dest);
        src.start(W0); src.stop(W1 + 0.15);
        stops.push(() => { try { src.stop(); } catch { /* already stopped */ } });
    }

    return { input, stop: () => stops.forEach((s) => s()) };
}
