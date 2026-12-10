// Conditional leave schedule: A's band leaves only when B's same band is MEASURED strong enough, and the low band hands over on a short
// cut plus lift. SYNTHETIC audio only; the profiles are shaped like the real pairs that were refused on the 12 real tracks (a band of B
// that is thin, arrives late, or is missing from B's first 64 bars), not real tracks. Nothing here is an ear test.
import { describe, it, expect } from 'vitest';
import type { AnalysisObject } from '../core/analysisobject';
import { planMix64, planMix64FromAudio, planSync, pairBands, peelCurves, compensate, renderWindow, renderedWorstDipDb, planSchedule, curvesFromSchedule, chooseOrder, worstDipDb, predictedLevelX, LAST_CUT_END, type MixPlan } from './index';
const SR = 8000;
type Env = (bar: number) => number;
function track(bpm: number, first: number, env: { kick: Env; pad: Env; hat: Env }, bars = 200) {
    const bl = 60 / bpm, n = Math.round((first + bars * 4 * bl + 2) * SR), x = new Float32Array(n);
    let seed = 9871; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };
    const beats: number[] = []; for (let k = 0; k < bars * 4; k++) beats.push(Math.round((first + k * bl) * SR));
    beats.forEach((s0, k) => {
        const bar = Math.floor(k / 4), ka = env.kick(bar), pa = env.pad(bar), ha = env.hat(bar);
        if (ka > 0) for (let i = 0; i < 0.18 * SR; i++) if (s0 + i < n) x[s0 + i] += ka * Math.exp(-i / (0.05 * SR)) * Math.sin(2 * Math.PI * 60 * i / SR);
        if (ha > 0) { const h = s0 + Math.round(bl * SR / 2); for (let i = 0; i < 0.03 * SR; i++) if (h + i < n) x[h + i] += ha * rnd() * Math.exp(-i / (0.01 * SR)); }
        if (pa > 0) for (let i = 0; i < bl * SR; i++) if (s0 + i < n) x[s0 + i] += pa * Math.sin(2 * Math.PI * 800 * i / SR);
    });
    const dur = n / SR;
    const o: AnalysisObject = { version: 't', trackId: 't', name: 't', durationSec: dur, sampleRate: SR,
        tempo: { value: { bpm, variable: false, candidates: [bpm], segments: [] }, confidence: 0.95 },
        beatgrid: { value: { beatsSamples: beats, downbeatSamples: beats.filter((_, i) => i % 4 === 0), beatsPerBar: 4, driftMs: null }, confidence: 0.95 },
        key: { value: null, confidence: null }, energy: { value: null, confidence: null }, structure: { value: null, confidence: null }, genre: { value: null, confidence: null },
        mixRegions: { value: { drumSpansSec: [{ from: 0, to: dur }] }, confidence: 0.95 }, notes: [] };
    return { x, o };
}
type T = { x: Float32Array; o: AnalysisObject };
const A: T = track(126, 0.5, { kick: () => 0.3, pad: () => 0.3, hat: () => 0.12 });
function oldDip(a: T, b: T) {
    const base = planMix64(a.o, b.o); if (!base.ok) throw new Error(base.reason);
    const spb = (60 / base.sync.bpmA) * SR, pb = pairBands(a.x, b.x, SR, base.sync.startSampleA, base.sync.startSampleB, base.sync.rateB, spb);
    const order = chooseOrder(pb.A, pb.B, pb.C).order, plan = { ...base, order, curves: compensate(peelCurves(order), pb.A, pb.B, undefined, pb.C) } as MixPlan;
    return { dip: renderedWorstDipDb(renderWindow(plan, a.x, b.x), spb), order };
}
function firstFiveDip(a: T, b: T) {
    const count = { a: 0, b: 0 }; if ('ok' in planSync(a.o, b.o, { count })) throw new Error('sync refused');
    let best = -Infinity;
    for (let ia = 0; ia < Math.min(5, count.a); ia++) for (let ib = 0; ib < Math.min(5, count.b); ib++) {
        const base = planSync(a.o, b.o, { ia, ib }); if ('ok' in base) continue;
        const spb = (60 / base.bpmA) * SR, pb = pairBands(a.x, b.x, SR, base.startSampleA, base.startSampleB, base.rateB, spb);
        const head = planMix64(a.o, b.o, { A: pb.A, B: pb.B }, { ia, ib }); if (!head.ok) continue;
        const sc = planSchedule(pb.A, pb.B), plan: MixPlan = { ...head, order: sc.order, curves: curvesFromSchedule(sc, pb.A, pb.B, pb.C) };
        best = Math.max(best, renderedWorstDipDb(renderWindow(plan, a.x, b.x), spb));
    }
    return best;
}
describe('conditional leave schedule (SYNTHETIC)', () => {
    it('P1 B mids and highs arrive at bar 52: plan holds inside 3 dB and no band is cut before B has it', () => {
        const B = track(126, 0.7, { kick: () => 0.3, pad: (bar) => (bar >= 52 ? 0.3 : 0.05), hat: (bar) => (bar >= 52 ? 0.12 : 0.02) });
        const p = planMix64FromAudio(A.o, B.o, A.x, B.x); if (!p.ok) throw new Error('refused: ' + p.reason);
        console.log(`[P1 SYNTHETIC] old fixed schedule ${oldDip(A, B).dip.toFixed(2)} dB | conditional ${p.predictedWorstDipDb?.toFixed(2)} dB, order ${p.order.join('>')}, cuts ${p.cutStartBeats.join('/')} -> ${p.cutEndBeats.join('/')}`);
        expect(p.predictedWorstDipDb).toBeGreaterThan(-3);
        expect(Math.max(...p.cutEndBeats)).toBeLessThanOrEqual(LAST_CUT_END);
    });
    it('P2 B bass arrives at bar 40: low leaves last, after its readiness beat, on the 8-beat ramp', () => {
        const B = track(126, 0.7, { kick: (bar) => (bar >= 40 ? 0.3 : 0.06), pad: () => 0.3, hat: () => 0.12 });
        const base = planMix64(A.o, B.o); if (!base.ok) throw new Error(base.reason);
        const spb = (60 / base.sync.bpmA) * SR, pb = pairBands(A.x, B.x, SR, base.sync.startSampleA, base.sync.startSampleB, base.sync.rateB, spb);
        const s = planSchedule(pb.A, pb.B), li = s.order.indexOf('low');
        console.log(`[P2 SYNTHETIC] order ${s.order.join('>')}, low ready from beat ${s.readyFrom[li]}, low cut ${s.starts[li]}->${s.ends[li]} (ramp ${s.ramps[li]}), satisfied ${s.satisfied.join(',')}`);
        expect(s.order[2]).toBe('low'); expect(s.starts[li]).toBeGreaterThanOrEqual(s.readyFrom[li]); expect(s.ramps[li]).toBe(8); expect(s.ramps[0]).toBe(16);
        const p = planMix64FromAudio(A.o, B.o, A.x, B.x); if (!p.ok) throw new Error('refused: ' + p.reason);
        console.log(`[P2 SYNTHETIC] conditional ${p.predictedWorstDipDb?.toFixed(2)} dB, bass swap bar ${p.bassSwap.bar}`);
        expect(p.predictedWorstDipDb).toBeGreaterThan(-3);
    });
    it('P3 matched pair: no regression', () => {
        const B = track(126, 0.7, { kick: () => 0.3, pad: () => 0.3, hat: () => 0.12 });
        const p = planMix64FromAudio(A.o, B.o, A.x, B.x); if (!p.ok) throw new Error('refused: ' + p.reason);
        console.log(`[P3 SYNTHETIC] old ${oldDip(A, B).dip.toFixed(2)} dB | conditional ${p.predictedWorstDipDb?.toFixed(2)} dB`);
        expect(p.predictedWorstDipDb).toBeGreaterThan(-3);
    });
    it('P4 B has no pad at all: refused, and the reason names the band', () => {
        const B = track(126, 0.7, { kick: () => 0.3, pad: () => 0, hat: () => 0.12 }), p = planMix64FromAudio(A.o, B.o, A.x, B.x);
        console.log('[P4 SYNTHETIC] B without mids: ' + (p.ok ? `ok dip ${p.predictedWorstDipDb?.toFixed(2)}` : 'REFUSED: ' + p.reason));
        expect(p.ok).toBe(false); if (!p.ok) expect(p.reason).toMatch(/strong enough|mid/);
    });
    it('P5 B mids only from bar 100: the first five B windows dip, the wider search finds a window inside 3 dB', () => {
        const B = track(126, 0.7, { kick: () => 0.3, pad: (bar) => (bar >= 100 ? 0.3 : 0.03), hat: () => 0.12 }, 220);
        const before = firstFiveDip(A, B), p = planMix64FromAudio(A.o, B.o, A.x, B.x);
        console.log(`[P5 SYNTHETIC] first five B windows: ${before.toFixed(2)} dB | ${p.ok ? `plan ok ${p.predictedWorstDipDb?.toFixed(2)} dB, B starts bar ${p.sync.startBarB}, warnings: ${p.warnings.join(' | ')}` : 'REFUSED: ' + p.reason}`);
        expect(before).toBeLessThan(-3);
        if (!p.ok) throw new Error('refused: ' + p.reason);
        expect(p.predictedWorstDipDb).toBeGreaterThan(-3); expect(p.sync.startBarB).toBeGreaterThanOrEqual(36); // B's window must contain the bar where its mids start (100)
    });
    it('P7 A has a 4-bar quiet stretch at bar 150: the plan moves A window instead of refusing', () => {
        const q = (b: number) => (b >= 150 && b < 154 ? 0.08 : 1);
        const Aq = track(126, 0.5, { kick: (b) => 0.3 * q(b), pad: (b) => 0.3 * q(b), hat: (b) => 0.12 * q(b) });
        const B = track(126, 0.7, { kick: () => 0.3, pad: () => 0.3, hat: () => 0.12 });
        const p = planMix64FromAudio(Aq.o, B.o, Aq.x, B.x);
        console.log('[P7 SYNTHETIC] A quiet bars 150-153: ' + (p.ok ? `ok dip ${p.predictedWorstDipDb?.toFixed(2)} dB, A window bar ${p.sync.startBarA}` : 'REFUSED: ' + p.reason));
        if (!p.ok) throw new Error('refused: ' + p.reason);
        expect(p.predictedWorstDipDb).toBeGreaterThan(-3); expect(p.sync.startBarA).toBeLessThan(120);
    });
    it('P6 curves from a schedule keep the rules: gains flat, B lift only, A cuts only, A gone by bar 60', () => {
        const B = track(126, 0.7, { kick: () => 0.3, pad: () => 0.3, hat: () => 0.12 }), base = planMix64(A.o, B.o); if (!base.ok) throw new Error(base.reason);
        const spb = (60 / base.sync.bpmA) * SR, pb = pairBands(A.x, B.x, SR, base.sync.startSampleA, base.sync.startSampleB, base.sync.rateB, spb);
        const c = curvesFromSchedule(planSchedule(pb.A, pb.B), pb.A, pb.B, pb.C), flat = (q: { v: number }[]) => q.every((r) => r.v === q[0].v);
        expect(flat(c.gainA)).toBe(true); expect(flat(c.gainB)).toBe(true); expect(c.gainA[0].v).toBe(1);
        for (const b of ['low', 'mid', 'high'] as const) { expect(Math.min(...c.eqB[b].map((q) => q.v))).toBeGreaterThanOrEqual(0); expect(c.eqA[b][0].v).toBeCloseTo(0, 9); expect(c.eqA[b][LAST_CUT_END].v).toBe(-60); }
        expect(worstDipDb(predictedLevelX(c, pb.A, pb.B, pb.C))).toBeGreaterThan(-3);
    });
});
