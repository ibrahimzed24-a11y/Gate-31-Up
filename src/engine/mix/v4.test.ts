// v4 tests: compatibility, plan fields, drift controller, latency math. All SYNTHETIC / simulated. Drift uses the shell's figure: a 0.05 BPM grid error drifts ~0.4 ms/s.
import { describe, it, expect } from 'vitest';
import type { AnalysisObject } from '../core/analysisobject';
import { camelotScore, compatibility, planMix64, driftInit, driftStep, driftMsPerSec, DEFAULT_DRIFT, latencyReport, scheduleAt, cueLeadSamples, crossDeckDelayMs, onDeviceChange, UnderrunCounter, type MixPlan } from './index';
const SR = 8000;
function obj(bpm: number, bars: number, camelot: string | null, lufs: number | null): AnalysisObject {
    const bl = 60 / bpm, beats: number[] = []; for (let i = 0; i < bars * 4; i++) beats.push(Math.round((0.5 + i * bl) * SR));
    return { version: 't', trackId: 't', name: 't', durationSec: 0.5 + bars * 4 * bl, sampleRate: SR, tempo: { value: { bpm, variable: false, candidates: [bpm], segments: [] }, confidence: 0.9 }, beatgrid: { value: { beatsSamples: beats, downbeatSamples: beats.filter((_, i) => i % 4 === 0), beatsPerBar: 4, driftMs: null }, confidence: 0.8 },
        key: camelot ? { value: { key: 'x', camelot }, confidence: 0.7 } : { value: null, confidence: null }, energy: lufs != null ? { value: { lufs, perBar: [] }, confidence: 0.9 } : { value: null, confidence: null }, structure: { value: null, confidence: null }, genre: { value: null, confidence: null },
        mixRegions: { value: { drumSpansSec: [{ from: 0, to: 0.5 + bars * 4 * bl }] }, confidence: 0.9 }, notes: [] };
}
describe('compatibility and plan fields', () => {
    it('camelot rules', () => { expect(camelotScore('8A', '8A')!.score).toBe(1); expect(camelotScore('8A', '9A')!.score).toBe(0.9); expect(camelotScore('12A', '1A')!.score).toBe(0.9); expect(camelotScore('8A', '8B')!.score).toBe(0.9); expect(camelotScore('8A', '10A')!.score).toBe(0.6); expect(camelotScore('8A', '2B')!.score).toBe(0.1); expect(camelotScore('x', '8A')).toBeNull(); });
    it('missing key or loudness gives null, not a guess', () => { const c = compatibility(obj(124, 100, null, null), obj(124, 100, '8A', -9)); expect(c.score).toBeNull(); expect(c.confidence).toBeNull(); expect(c.notes.join()).toMatch(/unknown/); });
    it('score and confidence from measured parts', () => { const c = compatibility(obj(124, 100, '8A', -9), obj(124, 100, '9A', -12)); expect(c.key.score).toBe(0.9); expect(c.energy.score).toBeCloseTo(0.5, 9); expect(c.score).toBeCloseTo(0.7, 9); expect(c.confidence).toBeCloseTo(0.7, 9); });
    it('plan carries compat, confidence, bass swap and explanation; key clash is warned', () => {
        const p = planMix64(obj(124, 200, '8A', -9), obj(124, 200, '2B', -9)) as MixPlan; expect(p.ok).toBe(true);
        expect(p.confidence).toBeCloseTo(0.8, 9); expect(p.compat.key.score).toBe(0.1); expect(p.warnings.join()).toMatch(/key clash/);
        const li = p.order.indexOf('low'), mid = [112, 176, 240][li] - 8; expect(p.bassSwap.beat).toBe(mid); expect(p.bassSwap.bar).toBe(mid / 4 + 1);
        expect(p.bassSwap.sampleA).toBe(Math.round(p.sync.startSampleA + mid * (60 / 124) * SR)); expect(p.explanation.join('\n')).toMatch(/bass swap at bar/);
    });
});
describe('drift controller (simulated)', () => {
    /** B runs at (1+drift)*(1+trim); error in ms is how late B is; one update per beat, with +-0.5 ms measurement noise */
    function sim(drift: number, startErr: number, beats = 256, bpm = 124, cfg = DEFAULT_DRIFT) {
        let s = driftInit(), err = startErr, seed = 99, maxE = 0, free = startErr, maxFree = Math.abs(startErr), sat = 0, lost = 0, tail = 0;
        const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; }, dt = 60 / bpm;
        for (let k = 0; k < beats; k++) {
            err += -1000 * ((1 + drift) * (1 + s.trim) - 1) * dt; free += -1000 * drift * dt; maxFree = Math.max(maxFree, Math.abs(free)); maxE = Math.max(maxE, Math.abs(err));
            s = driftStep(s, err + 0.5 * rnd(), cfg); if (s.status === 'saturated') sat++; if (s.status === 'lost') lost++; if (k >= beats - 32) tail = Math.max(tail, Math.abs(err));
        }
        return { maxE, maxFree, finalTrim: s.trim, sat, lost, tail };
    }
    const d = -0.05 / 124; // B grid 0.05 BPM off: B late and growing
    it('shell figure: 0.05 BPM at 124 BPM is ~0.40 ms/s', () => { expect(Math.abs(driftMsPerSec(124, 124.05))).toBeCloseTo(0.403, 2); });
    it('uncontrolled drift over 64 bars is large; controlled stays small', () => {
        const r = sim(d, 0); console.log(`[DRIFT, SIM] 0.05 BPM grid error, 64 bars: uncontrolled max ${r.maxFree.toFixed(1)} ms, controlled max ${r.maxE.toFixed(2)} ms, last-32-beat max ${r.tail.toFixed(2)} ms, final trim ${(r.finalTrim * 100).toFixed(4)} %`);
        expect(r.maxFree).toBeGreaterThan(40); expect(r.maxE).toBeLessThan(3); expect(r.tail).toBeLessThan(1.0); expect(r.finalTrim).toBeCloseTo(-d, 4);
    });
    it('a 10 ms initial offset is pulled in, never beyond the trim limit', () => {
        const r = sim(0, 10, 256); console.log(`[DRIFT, SIM] 10 ms offset: max ${r.maxE.toFixed(2)} ms, last-32-beat max ${r.tail.toFixed(2)} ms, saturated updates ${r.sat}`);
        expect(r.tail).toBeLessThan(1.5);
        let s = driftInit(); for (let i = 0; i < 500; i++) { s = driftStep(s, 30); expect(Math.abs(s.trim)).toBeLessThanOrEqual(DEFAULT_DRIFT.maxTrim + 1e-12); }
    });
    it('slew limit: trim never moves faster than the limit per update', () => { let s = driftInit(), prev = 0; for (let i = 0; i < 50; i++) { s = driftStep(s, 20); expect(Math.abs(s.trim - prev)).toBeLessThanOrEqual(DEFAULT_DRIFT.slew + 1e-12); prev = s.trim; } });
    it('too far off (>=40 ms) reports lost and zero trim: re-phase, do not stretch', () => { const s = driftStep(driftInit(), 55); expect(s.status).toBe('lost'); expect(s.trim).toBe(0); expect(driftStep(driftInit(), NaN).status).toBe('lost'); });
    it('a bad drift beyond what the limit can hold is reported, not hidden: 0.7 % speed error saturates', () => { const r = sim(-0.007, 0, 256); console.log(`[DRIFT, SIM] 0.7 % speed error: max ${r.maxE.toFixed(1)} ms, lost updates ${r.lost}, saturated ${r.sat}`); expect(r.sat + r.lost).toBeGreaterThan(0); });
});
describe('latency math', () => {
    const base = { sampleRate: 48000, bufferFrames: 512, deviceReportedMs: 12, processingMs: 3, measuredEndToEndMs: null, userOffsetMs: 0 };
    it('four kinds kept apart; the OS figure is not the whole latency', () => {
        const r = latencyReport(base); expect(r.bufferMs).toBeCloseTo(10.667, 3); expect(r.effectiveMs).toBe(15); expect(r.basis).toBe('device+processing'); expect(r.calibration).toBe('estimated');
        expect(latencyReport({ ...base, deviceReportedMs: null }).effectiveMs).toBeCloseTo(13.667, 3);
        const m = latencyReport({ ...base, measuredEndToEndMs: 28.4, userOffsetMs: -2 }); expect(m.effectiveMs).toBeCloseTo(26.4, 9); expect(m.basis).toBe('measured'); expect(m.calibration).toBe('measured');
    });
    it('cue scheduling and lead samples at different sample rates', () => { const r = latencyReport(base); expect(scheduleAt(10, r)).toBeCloseTo(9.985, 9); expect(cueLeadSamples(r, 48000)).toBe(720); expect(cueLeadSamples(r, 44100)).toBe(662); expect(cueLeadSamples(r, 96000)).toBe(1440); });
    it('cross-deck alignment delays the faster deck by the difference', () => { const a = latencyReport(base), b = latencyReport({ ...base, deviceReportedMs: 30 }); const x = crossDeckDelayMs(a, b); expect(x.deck).toBe('A'); expect(x.delayMs).toBeCloseTo(18, 9); expect(crossDeckDelayMs(a, a).deck).toBeNull(); });
    it('device change drops the measurement and takes the new device figures', () => { const m = { ...base, measuredEndToEndMs: 28 }, n = onDeviceChange(m, { sampleRate: 44100, bufferFrames: 256, deviceReportedMs: 8 }); expect(n.measuredEndToEndMs).toBeNull(); expect(latencyReport(n).calibration).toBe('estimated'); expect(latencyReport(n).bufferMs).toBeCloseTo(5.805, 3); expect(n.userOffsetMs).toBe(0); });
    it('underrun counter: gaps over 1.5 buffers count; processing over a buffer is an overrun', () => { const u = new UnderrunCounter(0.0107); let t = 0; for (let i = 0; i < 100; i++) { t += i === 40 || i === 70 ? 0.03 : 0.0107; u.callback(t, i === 55 ? 0.02 : 0.003); } expect(u.underruns).toBe(2); expect(u.overruns).toBe(1); expect(UnderrunCounter.load(0.005, 0.01)).toBe(0.5); });
});
