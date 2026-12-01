import { describe, it, expect } from 'vitest';
import { thirtyTwoBarOnDrums, pairTransition } from '../src/engine/autoset';
import { defaultSpec, evalCurve } from '../src/engine/studio';
import { deckCurves32, apply32, BEATS_32, CLOSED_DB, SWAP_BEAT_32 } from '../src/engine/transition32';
import { auditSet } from '../src/knowledge/audit';
const meta = (id: string, bpm: number, spans?: { from: number; to: number }[], dur = 300): any => ({ id, name: id, duration: dur, bpm, firstBeat: 0.1, bpmConf: 1, keyConf: 0.9, key: 'A', camelot: '8A', bands: undefined, hi: new Float32Array(1), grid: spans ? { analysis_version: 'beatgrid-v4', duration_seconds: dur, sample_rate: 44100, tempo: { global_bpm: bpm, candidates_bpm: [bpm], variable: false, max_drift_ms: 2 }, beat_events: [], tempo_segments: [], meter: { numerator: 4, denominator: 4, downbeat_confidence: 0 }, overall_confidence: 0.9, low_confidence_reasons: [], user_corrections: [], drum_spans: spans } : undefined });
const at = (pts: any, b: number) => evalCurve(pts, b);
describe('R25 32-bar transition: the lanes (his spec, numbers are exact by construction, sound NOT heard)', () => {
    const d = deckCurves32();
    it('is 32 bars = 256 beats, always', () => { const a = meta('a', 120, [{ from: 0, to: 300 }]), b = meta('b', 120, [{ from: 0, to: 300 }]); expect(apply32(defaultSpec(a, b)).lengthBeats).toBe(256); expect(BEATS_32).toBe(256); });
    it('bars 1-16: B starts silent with its low closed, rises smoothly to full at bar 16 while A stays full', () => {
        expect(at(d.gainB, 0)).toBe(0); expect(at(d.gainB, 128)).toBe(1); expect(at(d.gainB, 32)).toBeCloseTo(0.5, 2);
        for (let b = 1; b <= 128; b++) expect(at(d.gainB, b)).toBeGreaterThanOrEqual(at(d.gainB, b - 1));
        for (let b = 0; b <= 256; b++) expect(at(d.gainA, b)).toBe(1);
        for (const b of [0, 10, 128, 200, 254]) expect(at(d.eqB.low, b)).toBe(CLOSED_DB);
        for (const b of [0, 60, 128, 240]) { expect(at(d.eqB.mid, b)).toBe(0); expect(at(d.eqB.high, b)).toBe(0); }
        expect(at(d.eqA.low, 128)).toBe(0);
    });
    it('bars 17-32: A mids and highs close gradually, fully closed by the end of bar 32', () => {
        expect(at(d.eqA.mid, 128)).toBe(0); expect(at(d.eqA.high, 128)).toBe(0);
        for (let b = 65; b <= 256; b++) { expect(at(d.eqA.mid, b)).toBeLessThanOrEqual(at(d.eqA.mid, b - 1)); expect(at(d.eqA.high, b)).toBeLessThanOrEqual(at(d.eqA.high, b - 1)); }
        expect(at(d.eqA.mid, 256)).toBe(CLOSED_DB); expect(at(d.eqA.high, 256)).toBe(CLOSED_DB); expect(at(d.eqA.mid, 96)).toBeGreaterThan(CLOSED_DB);
    });
    it('lows swap on the last beat of bar 32, not before', () => {
        expect(SWAP_BEAT_32).toBe(255);
        expect(at(d.eqA.low, 254.9)).toBe(0); expect(at(d.eqB.low, 254.9)).toBe(CLOSED_DB);
        expect(at(d.eqA.low, 255.1)).toBe(CLOSED_DB); expect(at(d.eqB.low, 255.1)).toBe(0);
    });
});
describe('R25 placement obeys the golden rule (SYNTHETIC metas, strict)', () => {
    it('needs 256 beats of drums in both tracks: 60 s at 120 bpm is too short, 135 s fits', () => {
        const base = (a: any, b: any) => defaultSpec(a, b);
        const a1 = meta('a', 120, [{ from: 10, to: 70 }]), b1 = meta('b', 120, [{ from: 0, to: 300 }]); expect(thirtyTwoBarOnDrums(a1, b1, base(a1, b1))).toBeNull();
        const a2 = meta('a', 120, [{ from: 10, to: 145 }]); const sp = thirtyTwoBarOnDrums(a2, b1, base(a2, b1)); expect(sp).not.toBeNull(); expect(sp!.lengthBeats).toBe(256);
    });
    it('a 32-bar transition never lies outside the drum-backed spans of either track (many random cases)', () => {
        let seed = 5; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        let placed = 0;
        for (let n = 0; n < 300; n++) {
            const mk = (id: string, bpm: number) => { const spans: { from: number; to: number }[] = []; let t = rnd() * 20; for (let k = 0; k < 4; k++) { const len = 15 + rnd() * 120; spans.push({ from: t, to: t + len }); t += len + 5 + rnd() * 30; } return meta(id, bpm, spans, t + 10); };
            const a = mk('a', 110 + Math.floor(rnd() * 30)), b = mk('b', 110 + Math.floor(rnd() * 30)), r = pairTransition(a, b, a.bpm);
            if (r.onDrums !== true || r.spec.lengthBeats !== 256) continue;
            placed++; const sA = 0.1 + r.spec.startBeatA * 60 / a.bpm, sB = 0.1 + r.spec.bInBeat * 60 / b.bpm, lA = 256 * 60 / a.bpm, lB = 256 * 60 / b.bpm;
            expect(a.grid.drum_spans.some((s: any) => sA >= s.from - 0.0101 && sA + lA <= s.to + 0.0101)).toBe(true);
            expect(b.grid.drum_spans.some((s: any) => sB >= s.from - 0.0101 && sB + lB <= s.to + 0.0101)).toBe(true);
            expect(auditSet([a, b], [r.spec], a.bpm).some((x) => x.rule === 'R1-golden-drums')).toBe(false);
        }
        expect(placed).toBeGreaterThan(20);
    });
    it('any transition AUTO SET places and calls on-drums is inside both tracks drum spans (strict golden rule, shorter fallbacks too)', () => {
        let seed = 9; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        for (let n = 0; n < 300; n++) {
            const mk = (id: string) => { const spans: { from: number; to: number }[] = []; let t = rnd() * 10; for (let k = 0; k < 3; k++) { const len = 6 + rnd() * 50; spans.push({ from: t, to: t + len }); t += len + 4 + rnd() * 20; } return meta(id, 124, spans, t + 10); };
            const a = mk('a'), b = mk('b'), r = pairTransition(a, b, 124);
            if (r.onDrums === true) expect(auditSet([a, b], [r.spec], 124).some((x) => x.rule === 'R1-golden-drums')).toBe(false);
        }
    });
});
import { automate } from '../src/engine/studio';
describe('R25 wiring: automate() schedules the independent lanes on the right audio parameters (fake params, SYNTHETIC)', () => {
    const param = () => { const ev: { t: number; v: number; ramp: boolean }[] = []; return { ev, setValueAtTime(v: number, t: number) { ev.push({ t, v, ramp: false }); }, linearRampToValueAtTime(v: number, t: number) { ev.push({ t, v, ramp: true }); } } as any; };
    const track = () => ({ out: {}, gain: { gain: param() }, eqL: { gain: param() }, eqM: { gain: param() }, eqH: { gain: param() }, filt: { frequency: param(), type: '' }, stop() {} }) as any;
    it('B and A gain stay 1 (no dip), B low closed until beat 255, A mids and highs reach -40 dB at beat 256', () => {
        const a = track(), b = track(), m = meta('a', 120, [{ from: 0, to: 300 }]), spec = (() => { (globalThis as { __g31shape25?: boolean }).__g31shape25 = true; try { return apply32(defaultSpec(m, m)); } finally { delete (globalThis as { __g31shape25?: boolean }).__g31shape25; } })();
        const bl = 0.5, tl: any = { wallStart: 1, beatLenMaster: bl };
        automate(a, b, spec, tl, 0, m);
        const val = (p: any, beat: number) => { const t = 1 + beat * bl; const e = p.ev.filter((x: any) => Math.abs(x.t - t) < 1e-6 && x.ramp); return e.length ? e[e.length - 1].v : NaN; };
        expect(val(b.gain.gain, 0)).toBeCloseTo(1, 3); expect(val(b.gain.gain, 128)).toBeCloseTo(1, 3); expect(val(b.gain.gain, 64)).toBeCloseTo(1, 3); expect(val(a.gain.gain, 100)).toBeCloseTo(1, 3);
        expect(val(b.eqL.gain, 100)).toBeCloseTo(-40, 3); expect(val(b.eqL.gain, 256)).toBeCloseTo(0, 3); expect(val(a.eqL.gain, 254)).toBeCloseTo(0, 3); expect(val(a.eqL.gain, 256)).toBeCloseTo(-40, 3);
        expect(val(a.eqM.gain, 256)).toBeCloseTo(-40, 3); expect(val(a.eqH.gain, 256)).toBeCloseTo(-40, 3); expect(val(b.eqM.gain, 70)).toBeCloseTo(0, 3); expect(val(b.eqH.gain, 5)).toBeCloseTo(0, 3);
    });
});

import { peelCurves32, peelOrder, predictedLevel, worstDipDb, PEEL_START, PEEL_END, bandsPerBeat } from '../src/engine/transition32';
describe('R29 the peel (his 1:56am recipe; lanes exact by construction, sound NOT heard)', () => {
    const c = peelCurves32(['high', 'mid', 'low']), at = (pts: { beat: number; v: number }[], b: number) => pts.find((p) => p.beat === b)!.v;
    it('default shape is the peel and A, B start together at full with nothing moved', () => {
        const m = meta('a', 120, [{ from: 0, to: 300 }]), sp = apply32(defaultSpec(m, m));
        expect(sp.shape32).toBe('peel'); const d = sp.curves.indep!;
        for (const k of ['low', 'mid', 'high'] as const) { expect(at(d.eqB[k], 0)).toBeCloseTo(0); expect(at(d.eqB[k], 100)).toBeCloseTo(0); expect(at(d.eqA[k], 0)).toBeCloseTo(0); }
        expect(at(d.gainA, 0)).toBe(1); expect(at(d.gainB, 0)).toBe(1); expect(sp.loudnessMatch).toBe(true);
    });
    it('track 1 is peeled one band after another; only track 2 is left at the end', () => {
        const closedAt = (pts: { beat: number; v: number }[]) => pts.find((p) => p.v <= -39.9)!.beat, openUntil = (pts: { beat: number; v: number }[]) => [...pts].reverse().find((p) => p.v > -0.05)!.beat;
        expect(openUntil(c.eqA.high)).toBeLessThanOrEqual(PEEL_START + 1); expect(closedAt(c.eqA.high)).toBeLessThanOrEqual(openUntil(c.eqA.mid) + 1);
        expect(closedAt(c.eqA.mid)).toBeLessThanOrEqual(openUntil(c.eqA.low) + 1); expect(closedAt(c.eqA.low)).toBeLessThanOrEqual(PEEL_END + 1);
        for (const k of ['low', 'mid', 'high'] as const) expect(at(c.eqA[k], 256)).toBe(CLOSED_DB);
    });
    it('order follows the measured energy: the quietest band of track 1 goes first', () => {
        const n = 256, mk = (l: number, m: number, h: number) => ({ low: Array(n).fill(l), mid: Array(n).fill(m), high: Array(n).fill(h) });
        expect(peelOrder(mk(1, 0.1, 0.01))).toEqual(['high', 'mid', 'low']); expect(peelOrder(mk(0.01, 1, 0.1))).toEqual(['low', 'high', 'mid']);
    });
    it('level: with equal-loudness tracks the summed level never dips more than 3 dB (SYNTHETIC band model)', () => {
        const n = 256, eq = { low: Array(n).fill(1), mid: Array(n).fill(1), high: Array(n).fill(1) };
        expect(worstDipDb(predictedLevel(c, eq, eq))).toBeGreaterThanOrEqual(-3.5);
    });
});

describe('golden-rule placement in the picker (SYNTHETIC metas, strict)', () => {
    it('applyPick with metas places a bar-length Blend inside drum-backed spans of both tracks', async () => {
        const { applyPick } = await import('../src/engine/picker');
        const a = meta('a', 120, [{ from: 100, to: 300 }]), b = meta('b', 120, [{ from: 20, to: 200 }]);
        const s = applyPick(defaultSpec(a, b), 'blend', 256, { a, b });
        const sA = 0.1 + s.startBeatA * 0.5, sB = 0.1 + s.bInBeat * 0.5; // 120 bpm: 0.5 s per beat
        expect(sA).toBeGreaterThanOrEqual(100 - 0.01); expect(sA + 128).toBeLessThanOrEqual(300 + 0.01);
        expect(sB).toBeGreaterThanOrEqual(20 - 0.01); expect(sB + 128).toBeLessThanOrEqual(200 + 0.01);
        expect(s.lengthBeats).toBe(256);
    });
    it('applyPick without metas keeps the picked position (position honesty unchanged)', async () => {
        const { applyPick } = await import('../src/engine/picker');
        const a = meta('a', 120, [{ from: 100, to: 300 }]), b = meta('b', 120, [{ from: 20, to: 200 }]);
        const s0 = defaultSpec(a, b);
        const s = applyPick(s0, 'blend', 256);
        expect(s.startBeatA).toBe(s0.startBeatA); expect(s.bInBeat).toBe(s0.bInBeat);
    });
    it('applyPick with metas but no drum-backed spot long enough keeps the picked position', async () => {
        const { applyPick } = await import('../src/engine/picker');
        const a = meta('a', 120, [{ from: 100, to: 120 }]), b = meta('b', 120, [{ from: 20, to: 200 }]); // A's span is 20 s, 128 beats need 64 s
        const s0 = defaultSpec(a, b);
        const s = applyPick(s0, 'blend', 256, { a, b });
        expect(s.startBeatA).toBe(s0.startBeatA); expect(s.bInBeat).toBe(s0.bInBeat);
    });
});
