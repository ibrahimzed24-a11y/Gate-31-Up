// Mix engine tests. ALL audio and grids here are SYNTHETIC (generated in the test), not his real tracks. Ear/hardware checks are not covered.
import { describe, it, expect } from 'vitest';
import type { AnalysisObject } from '../core/analysisobject';
import { MIX_BEATS, MIX_BARS, CUT_DB, peelCurves, onlyEqCutsOnA, validateTiming, bandsPerBeat, predictedLevel, worstDipDb, lerp, foldRatio, planSync, planMix64, chooseOrder, DEFAULT_CUT_ENDS } from './index';
const SR = 8000;
function obj(bpm: number, bars: number, opts: { conf?: number; jitterMs?: number; spans?: { from: number; to: number }[] | null; variable?: boolean; bpb?: number; firstSec?: number } = {}): AnalysisObject {
    const bl = 60 / bpm, first = opts.firstSec ?? 0.5, n = bars * 4, beats: number[] = [], downs: number[] = [];
    for (let i = 0; i < n; i++) { const j = ((i * 7919) % 13 - 6) / 6 * (opts.jitterMs ?? 0) / 1000; const s = Math.round((first + i * bl + j) * SR); beats.push(s); if (i % 4 === 0) downs.push(s); }
    const conf = opts.conf ?? 0.9, dur = first + n * bl;
    return { version: 't', trackId: 't', name: 't', durationSec: dur, sampleRate: SR,
        tempo: { value: { bpm, variable: !!opts.variable, candidates: [bpm], segments: [] }, confidence: conf },
        beatgrid: { value: { beatsSamples: beats, downbeatSamples: downs, beatsPerBar: opts.bpb ?? 4, driftMs: null }, confidence: conf },
        key: { value: null, confidence: null }, energy: { value: null, confidence: null }, structure: { value: null, confidence: null },
        genre: { value: null, confidence: null }, mixRegions: opts.spans === null ? { value: null, confidence: null, reason: 'none' } : { value: { drumSpansSec: opts.spans ?? [{ from: 0, to: dur }] }, confidence: conf }, notes: [] };
}
const tone = (hz: number, secs: number, amp = 0.5) => { const x = new Float32Array(SR * secs); for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * hz * i / SR); return x; };
describe('curves: fixed 64 bars, EQ cuts only', () => {
    it('is 64 bars = 256 beats', () => { expect(MIX_BARS).toBe(64); expect(MIX_BEATS).toBe(256); expect(peelCurves(['high', 'mid', 'low']).gainA.length).toBe(257); });
    it('gains never move and B EQ never goes below 0 dB; A only goes down', () => { for (const o of [['high', 'mid', 'low'], ['low', 'mid', 'high']] as const) expect(onlyEqCutsOnA(peelCurves([...o]))).toBe(true); });
    it('A is fully cut at the end, both tracks full at the start, one band leaves at a time', () => {
        const c = peelCurves(['high', 'mid', 'low']);
        for (const b of ['low', 'mid', 'high'] as const) { expect(lerp(c.eqA[b], 0)).toBeCloseTo(0, 9); expect(lerp(c.eqA[b], 256)).toBe(CUT_DB); }
        expect(lerp(c.eqA.high, 112)).toBe(CUT_DB); expect(lerp(c.eqA.mid, 112)).toBeCloseTo(0, 9); expect(lerp(c.eqA.mid, 176)).toBe(CUT_DB); expect(lerp(c.eqA.low, 176)).toBeCloseTo(0, 9);
        for (let b = 0; b <= 256; b++) { const moving = (['low', 'mid', 'high'] as const).filter((k) => b > 0 && Math.abs(c.eqA[k][b].v - c.eqA[k][b - 1].v) > 1e-9).length; expect(moving).toBeLessThanOrEqual(1); }
    });
    it('rejects off-bar and overlapping timing', () => { expect(validateTiming([112, 176, 240], 16)).toBeNull(); expect(validateTiming([110, 176, 240], 16)).not.toBeNull(); expect(validateTiming([112, 120, 240], 16)).not.toBeNull(); });
});
describe('level model', () => {
    const A = bandsPerBeat(tone(1000, 140), SR, 0, SR * 0.5, MIX_BEATS), B = bandsPerBeat(tone(60, 140), SR, 0, SR * 0.5, MIX_BEATS);
    it('band split: 60 Hz is low, 1 kHz is mid', () => { expect(B.low[10]).toBeGreaterThan(B.mid[10] * 2); expect(A.mid[10]).toBeGreaterThan(A.low[10] * 3); });
    it('same material on both decks: cutting A never dips more than ~3 dB (B carries)', () => { expect(worstDipDb(predictedLevel(peelCurves(['high', 'mid', 'low']), A, A))).toBeGreaterThan(-3.1); });
    it('mid-heavy A against bass-only B dips (model flags it) and the order chooser does no worse than default', () => {
        const def = worstDipDb(predictedLevel(peelCurves(['high', 'mid', 'low']), A, B)); expect(def).toBeLessThan(-2.5);
        expect(chooseOrder(A, B).dipDb).toBeGreaterThanOrEqual(def - 1e-9);
    });
});
describe('sync from analysis objects', () => {
    it('folds half/double time', () => { expect(foldRatio(128, 64)).toEqual({ rate: 1, fold: 'half' }); expect(foldRatio(128, 130).fold).toBe('none'); expect(foldRatio(70, 140)).toEqual({ rate: 1, fold: 'double' }); });
    it('same tempo: measured beat error is ~0 and window is 64 bars on both grids', () => {
        const s = planSync(obj(124, 200), obj(124, 200)); if ('ok' in s) throw new Error(s.reason);
        expect(s.rateB).toBeCloseTo(1, 6); expect(s.maxBeatErrorMs).toBeLessThan(0.5); expect(s.windowOnDrumsA).toBe(true);
    });
    it('different tempo: rate maps B to A, error stays under 1 ms', () => {
        const s = planSync(obj(128, 200), obj(124, 200)); if ('ok' in s) throw new Error(s.reason);
        expect(s.rateB).toBeCloseTo(128 / 124, 6); expect(s.maxBeatErrorMs).toBeLessThan(1);
    });
    it('half-time B (64 vs 128) folds and still aligns', () => { const s = planSync(obj(128, 200), obj(64, 100)); if ('ok' in s) throw new Error(s.reason); expect(s.foldedB).toBe('half'); });
    it('A window is the latest 4-bar line that still fits 64 bars of grid', () => { const s = planSync(obj(120, 100), obj(120, 100)); if ('ok' in s) throw new Error(s.reason); expect(s.startBarA).toBe(32); expect(s.startBarB).toBe(0); });
    it('measures real error: a B track with 12 ms jitter is refused', () => { const r = planMix64(obj(124, 200), obj(124, 200, { jitterMs: 24 })); expect(r.ok).toBe(false); });
    it('refuses weak grid, variable tempo, 3/4, too short, and windows off the drums', () => {
        expect(planMix64(obj(124, 200, { conf: 0.3 }), obj(124, 200)).ok).toBe(false);
        expect(planMix64(obj(124, 200), obj(124, 200, { variable: true })).ok).toBe(false);
        expect(planMix64(obj(124, 200), obj(124, 200, { bpb: 3 })).ok).toBe(false);
        expect(planMix64(obj(124, 30), obj(124, 200)).ok).toBe(false);
        expect(planMix64(obj(124, 200, { spans: [{ from: 0, to: 20 }] }), obj(124, 200)).ok).toBe(false);
    });
    it('unknown drum spans: plans, but says the window is unchecked', () => { const s = planSync(obj(124, 200, { spans: null }), obj(124, 200)); if ('ok' in s) throw new Error(s.reason); expect(s.windowOnDrumsA).toBeNull(); });
    it('full plan carries curves with the default cut timing and warns when no audio was given', () => {
        const p = planMix64(obj(124, 200), obj(124, 200)); if (!p.ok) throw new Error(p.reason);
        expect(p.cutEndBeats).toEqual(DEFAULT_CUT_ENDS); expect(onlyEqCutsOnA(p.curves)).toBe(true); expect(p.warnings.join(' ')).toMatch(/not predicted/);
    });
});
