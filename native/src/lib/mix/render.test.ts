// Offline render test. SYNTHETIC tracks: kick (60 Hz), mid pad (800 Hz), hats (high noise) on known grids. Not his real tracks; not an ear test.
import { describe, it, expect } from 'vitest';
import type { AnalysisObject } from '../core/analysisobject';
import { planMix64, onlyEqCutsOnA, renderWindow, bandsPerBeat, toSchedule, evaluateMix, MIX_BEATS, type MixPlan } from './index';
const SR = 8000, DEUR = 110;
function track(bpm: number, first: number, parts: { kick?: boolean; pad?: boolean; hat?: boolean }, seedOff = 0) {
    const n = SR * 190, x = new Float32Array(n), bl = 60 / bpm; let seed = 12345 + seedOff;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };
    const beats: number[] = []; for (let t = first; t < n / SR - 1; t += bl) beats.push(Math.round(t * SR));
    for (let k = 0; k < beats.length; k++) {
        const s0 = beats[k];
        if (parts.kick) for (let i = 0; i < 0.18 * SR; i++) if (s0 + i < n) x[s0 + i] += 0.6 * Math.exp(-i / (0.05 * SR)) * Math.sin(2 * Math.PI * 60 * i / SR);
        if (parts.hat) { const h = s0 + Math.round(bl * SR / 2); for (let i = 0; i < 0.03 * SR; i++) if (h + i < n) x[h + i] += 0.2 * rnd() * Math.exp(-i / (0.01 * SR)); }
    }
    if (parts.pad) for (let i = 0; i < n; i++) x[i] += 0.15 * Math.sin(2 * Math.PI * 800 * i / SR);
    const dur = n / SR;
    const o: AnalysisObject = { version: 't', trackId: 't', name: 't', durationSec: dur, sampleRate: SR,
        tempo: { value: { bpm, variable: false, candidates: [bpm], segments: [] }, confidence: 0.95 },
        beatgrid: { value: { beatsSamples: beats, downbeatSamples: beats.filter((_, i) => i % 4 === 0), beatsPerBar: 4, driftMs: null }, confidence: 0.95 },
        key: { value: null, confidence: null }, energy: { value: null, confidence: null }, structure: { value: null, confidence: null }, genre: { value: null, confidence: null },
        mixRegions: { value: { drumSpansSec: [{ from: 0, to: dur }] }, confidence: 0.95 }, notes: [] };
    return { x, o, beats };
}
/** onset times (s) of kicks in a signal: per beat window, the sample where the rectified low-passed envelope first passes 50% of that window's peak */
function kickOnsets(x: Float32Array, startSample: number, spb: number, n: number): number[] {
    const out: number[] = [], w = Math.floor(spb * 0.5);
    for (let b = 0; b < n; b++) {
        const c = Math.round(startSample + b * spb), a0 = Math.max(0, c - Math.floor(spb * 0.25)); let pk = 0;
        for (let i = a0; i < a0 + w && i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
        if (pk < 0.05) { out.push(NaN); continue; }
        let k = a0; while (k < x.length && Math.abs(x[k]) < pk * 0.5) k++; out.push(k);
    }
    return out;
}
describe('offline render of the 64-bar plan (SYNTHETIC)', () => {
    const A = track(128, 0.5, { kick: true, pad: true, hat: true }), B = track(124, 0.7, { kick: true, pad: true, hat: true }, 7);
    const spec = planMix64(A.o, B.o, undefined) as MixPlan; if (!spec.ok) throw new Error('plan refused: ' + (spec as unknown as { reason: string }).reason);
    const spb = (60 / 128) * SR;
    it('plan: B is sped up to A tempo', () => { expect(spec.sync.rateB).toBeCloseTo(128 / 124, 6); });
    it('beat alignment in the rendered output: kicks of A and B land together, every one of 256 beats', () => {
        const ka = track(128, 0.5, { kick: true }), kb = track(124, 0.7, { kick: true }, 7);
        const stemsA = kickOnsets(ka.x, spec.sync.startSampleA, spb, MIX_BEATS);
        // B kicks only, rendered at B's rate through the same code path with flat EQ (bands at gain 1)
        const flat = { ...spec, curves: { ...spec.curves, eqA: { low: spec.curves.eqB.low, mid: spec.curves.eqB.mid, high: spec.curves.eqB.high } } } as MixPlan;
        const zero = new Float32Array(ka.x.length);
        const bOnly = renderWindow(flat, zero, kb.x);
        const onB = kickOnsets(bOnly, 0, spb, MIX_BEATS);
        const errs = stemsA.map((t, i) => Math.abs(t - spec.sync.startSampleA - onB[i]) / SR * 1000).filter((e) => !Number.isNaN(e));
        const mx = Math.max(...errs), mean = errs.reduce((s, v) => s + v, 0) / errs.length;
        console.log(`[REAL-OUTPUT, SYNTHETIC audio] beat alignment A vs rendered B: n=${errs.length} max=${mx.toFixed(3)} ms mean=${mean.toFixed(3)} ms`);
        expect(errs.length).toBeGreaterThan(250); expect(mx).toBeLessThan(2);
    });
    it('summed level in the rendered output: dip against the first 4 bars, per bar', () => {
        const bnA = bandsPerBeat(A.x, SR, spec.sync.startSampleA, spb, MIX_BEATS), bnB = bandsPerBeat(B.x, SR, spec.sync.startSampleB, spb * spec.sync.rateB, MIX_BEATS), cp = planMix64(A.o, B.o, { A: bnA, B: bnB }) as MixPlan; expect(onlyEqCutsOnA(cp.curves)).toBe(true);
        const plain = renderWindow(spec, A.x, B.x), out = renderWindow(cp, A.x, B.x), barOf = (o: Float32Array, k: number) => { let s = 0; const i0 = Math.round(k * 4 * spb), i1 = Math.round((k + 1) * 4 * spb); for (let i = i0; i < i1; i++) s += o[i] * o[i]; return s / (i1 - i0); }; const pref = (barOf(plain, 0) + barOf(plain, 1) + barOf(plain, 2) + barOf(plain, 3)) / 4; let pw = 0; for (let k = 4; k < 64; k++) pw = Math.min(pw, 10 * Math.log10(barOf(plain, k) / pref)); console.log(`[REAL-OUTPUT, SYNTHETIC audio] without EQ lift: worst bar = ${pw.toFixed(2)} dB`);
        const ref = (barOf(out, 0) + barOf(out, 1) + barOf(out, 2) + barOf(out, 3)) / 4; let worst = 0; const db: number[] = [];
        for (let k = 4; k < 64; k++) { const d = 10 * Math.log10(barOf(out, k) / ref); db.push(d); worst = Math.min(worst, d); }
        console.log(`[REAL-OUTPUT, SYNTHETIC audio] rendered level vs first 4 bars: worst bar = ${worst.toFixed(2)} dB, last bar = ${db[db.length - 1].toFixed(2)} dB`);
        expect(worst).toBeGreaterThan(-2.0); // model predicts ~0 dB; render is ~1.6 dB lower (cross terms of the two tracks at the start are not in the power-sum model)
    });
    it('model vs render: predicted worst dip is near the rendered one', () => {
        const ba = bandsPerBeat(A.x, SR, spec.sync.startSampleA, spb, MIX_BEATS), bb = bandsPerBeat(B.x, SR, spec.sync.startSampleB, spb * spec.sync.rateB, MIX_BEATS);
        const p = planMix64(A.o, B.o, { A: ba, B: bb }) as MixPlan;
        console.log(`[MODEL] predicted worst dip ${p.predictedWorstDipDb?.toFixed(2)} dB, order ${p.order.join('>')}`);
        expect(p.predictedWorstDipDb).toBeGreaterThan(-1.5);
    });
    it('schedule for the native deck: monotone samples, 65 points, ends with A fully cut', () => {
        const s = toSchedule(spec); expect(s.points.length).toBe(65); expect(s.rateB).toBeCloseTo(128 / 124, 6);
        for (let i = 1; i < s.points.length; i++) expect(s.points[i].sampleA).toBeGreaterThan(s.points[i - 1].sampleA);
        const e = evaluateMix(spec.curves, 256); expect(e.eqA.low).toBe(-60); expect(e.gainA).toBe(1); expect(e.gainB).toBe(1);
    });
});
describe('v3: model calibration and missing bands (SYNTHETIC)', () => {
    const mk = (parts: { kick?: boolean; pad?: boolean; hat?: boolean }, bpm = 124, seed = 7) => track(bpm, 0.7, parts, seed);
    const A = track(128, 0.5, { kick: true, pad: true, hat: true });
    it('model vs render gap on three pairs (printed), and the gap is small after the band-power fix', async () => {
        const { bandsPerBeat: bpb, planMix64: pm, renderedWorstDipDb: rd } = await import('./index');
        const spb = (60 / 128) * SR, gaps: number[] = [];
        for (const [name, B] of [['full', mk({ kick: true, pad: true, hat: true })], ['no pad', mk({ kick: true, hat: true })], ['kick only', mk({ kick: true })]] as const) {
            const s0 = pm(A.o, B.o) as MixPlan; const bands = { A: bpb(A.x, SR, s0.sync.startSampleA, spb, MIX_BEATS), B: bpb(B.x, SR, s0.sync.startSampleB, spb * s0.sync.rateB, MIX_BEATS) };
            const p = pm(A.o, B.o, bands) as MixPlan, r = rd(renderWindow(p, A.x, B.x), spb); gaps.push(Math.abs(r - (p.predictedWorstDipDb as number)));
            console.log(`[CALIB, SYNTHETIC] B=${name}: model ${p.predictedWorstDipDb?.toFixed(2)} dB, render ${r.toFixed(2)} dB, order ${p.order.join('>')}`);
        }
        expect(Math.max(...gaps)).toBeLessThan(2.5);
    });
    it('B lacking the pad band: planner by render either finds an order within 3 dB or refuses naming the band', async () => {
        const { planMix64FromAudio: pa } = await import('./index'), B = mk({ kick: true, hat: true });
        const r = pa(A.o, B.o, A.x, B.x);
        console.log('[LACK, SYNTHETIC] B has no pad: ' + (r.ok ? `ok order ${r.order.join('>')}, rendered dip ${r.predictedWorstDipDb?.toFixed(2)} dB; ${r.warnings.join(' | ')}` : 'REFUSED: ' + r.reason));
        if (r.ok) expect(r.predictedWorstDipDb).toBeGreaterThanOrEqual(-3); else expect(r.reason).toMatch(/dips/);
    });
    it('B with nothing but a hat against a full A is refused', async () => {
        const { planMix64FromAudio: pa } = await import('./index'), B = mk({ hat: true }), r = pa(A.o, B.o, A.x, B.x);
        console.log('[LACK, SYNTHETIC] B hat only: ' + (r.ok ? `ok dip ${r.predictedWorstDipDb?.toFixed(2)}` : 'REFUSED: ' + r.reason));
        expect(r.ok).toBe(false);
    });
});
describe('v3: cross-term model vs render (SYNTHETIC)', () => {
    const A = track(128, 0.5, { kick: true, pad: true, hat: true });
    it('model with the measured cross term matches the render within 1 dB on three pairs', async () => {
        const m = await import('./index'), spb = (60 / 128) * SR; let worstGap = 0;
        for (const [name, parts] of [['full', { kick: true, pad: true, hat: true }], ['no pad', { kick: true, hat: true }], ['kick only', { kick: true }]] as const) {
            const B = track(124, 0.7, parts, 7), s0 = m.planMix64(A.o, B.o) as MixPlan, pb = m.pairBands(A.x, B.x, SR, s0.sync.startSampleA, s0.sync.startSampleB, s0.sync.rateB, spb);
            const cv = m.compensate(m.peelCurves(['high', 'mid', 'low']), pb.A, pb.B, undefined, pb.C), p = { ...s0, curves: cv } as MixPlan;
            const model = m.worstDipDb(m.predictedLevelX(cv, pb.A, pb.B, pb.C)), ren = m.renderedWorstDipDb(renderWindow(p, A.x, B.x), spb); worstGap = Math.max(worstGap, Math.abs(model - ren));
            console.log(`[CALIB-X, SYNTHETIC] B=${name}: model(with cross) ${model.toFixed(2)} dB, render ${ren.toFixed(2)} dB`);
        }
        console.log(`[CALIB-X] worst |model - render| = ${worstGap.toFixed(2)} dB`);
        expect(worstGap).toBeLessThan(1.0);
    });
});
