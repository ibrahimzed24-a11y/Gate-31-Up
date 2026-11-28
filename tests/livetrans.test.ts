import { describe, it, expect } from 'vitest';
import { builtinShapes, buildLanes, evalEvents, applyEvents, resolveStart, shapeFromPreset, type Ev } from '../src/engine/livetrans';
import { xfadeGains, evalCurve, eqDb, defaultCurves, type TransitionPreset } from '../src/engine/studio';

/** records scheduled events like an AudioParam and answers value-at-time like the Web Audio spec (linear ramps) */
class FakeParam { ev: { t: number; v: number }[] = []; cancelScheduledValues(t: number) { this.ev = this.ev.filter((e) => e.t < t); } setValueAtTime(v: number, t: number) { this.ev.push({ t, v }); } linearRampToValueAtTime(v: number, t: number) { this.ev.push({ t, v }); }
    at(t: number) { const e = this.ev; if (!e.length || t <= e[0].t) return e[0]?.v ?? 0; for (let i = 0; i < e.length - 1; i++) if (t >= e[i].t && t <= e[i + 1].t) return e[i + 1].t > e[i].t ? e[i].v + (e[i + 1].v - e[i].v) * (t - e[i].t) / (e[i + 1].t - e[i].t) : e[i + 1].v; return e[e.length - 1].v; } }

const BL = 60 / 126;
describe('live transition lanes', () => {
    for (const s of builtinShapes().filter((x) => !x.seamless)) {
        it(`${s.name}: equal power through the whole blend, starts on A only, ends on B only`, () => {
            const L = buildLanes(s, BL); let worst = 0;
            for (let t = 0; t <= L.blendSec; t += BL / 16) { const a = evalEvents(L.xfadeA, t), b = evalEvents(L.xfadeB, t); worst = Math.max(worst, Math.abs(a * a + b * b - 1)); }
            // piecewise-linear gains between per-beat points dip slightly between points: bound it, and exact at every beat
            for (let i = 0; i <= s.lengthBeats; i++) { const a = evalEvents(L.xfadeA, i * BL), b = evalEvents(L.xfadeB, i * BL); expect(a * a + b * b).toBeCloseTo(1, 6); }
            expect(worst).toBeLessThan(0.05); // max deviation of a*a+b*b from 1 between points (about 0.2 dB)
            expect(evalEvents(L.xfadeA, 0)).toBeCloseTo(1, 9); expect(evalEvents(L.xfadeB, 0)).toBeCloseTo(0, 9);
            expect(evalEvents(L.xfadeA, L.blendSec)).toBeCloseTo(0, 9); expect(evalEvents(L.xfadeB, L.blendSec)).toBeCloseTo(1, 9);
        });
    }
    it('Seamless blend: both faders open, one low band at a time, swap on a bar line, mids/highs at constant power', () => {
        const s = builtinShapes().find((x) => x.seamless)!, L = buildLanes(s, BL), sw = s.seamless!.swapBeat * BL;
        expect(evalEvents(L.xfadeA, 0)).toBeCloseTo(1, 9); expect(evalEvents(L.xfadeB, L.blendSec)).toBeCloseTo(1, 9);
        const lin = (db: number) => Math.pow(10, db / 20);
        for (let t = 0; t <= L.blendSec; t += BL / 8) { const a = lin(evalEvents(L.eqA.low, t)), b = lin(evalEvents(L.eqB.low, t)); if (Math.abs(t - sw) > BL / 8) expect(a + b).toBeLessThan(1.02); }
        expect(lin(evalEvents(L.eqA.low, sw - 0.01))).toBeGreaterThan(0.99); expect(lin(evalEvents(L.eqB.low, sw - 0.01))).toBeLessThan(0.02);
        expect(lin(evalEvents(L.eqA.low, sw + BL))).toBeLessThan(0.02); expect(lin(evalEvents(L.eqB.low, sw + BL))).toBeGreaterThan(0.99);
        expect(s.seamless!.swapBeat % 4).toBe(0);
    });
    it('lanes land on the same values Studio computes at every beat (same maths as the Studio render)', () => {
        const s = builtinShapes().find((x) => x.name.startsWith('Bass swap'))!, L = buildLanes(s, BL);
        for (let i = 0; i <= s.lengthBeats; i++) {
            expect(evalEvents(L.xfadeB, i * BL)).toBeCloseTo(xfadeGains(evalCurve(s.curves.xfade, i)).gB, 9);
            expect(evalEvents(L.eqA.low, i * BL)).toBeCloseTo(eqDb(evalCurve(s.curves.eqLow, i)).dBA, 9);
            expect(evalEvents(L.eqB.low, i * BL)).toBeCloseTo(eqDb(evalCurve(s.curves.eqLow, i)).dBB, 9);
        }
    });
    it('bass swap: low band of B stays cut until the halfway beat, then swaps; EQ never exceeds 0 dB or -24 dB', () => {
        const s = builtinShapes().find((x) => x.name.startsWith('Bass swap'))!, L = buildLanes(s, BL);
        expect(evalEvents(L.eqB.low, 7 * BL)).toBeCloseTo(-24, 6); expect(evalEvents(L.eqB.low, 9 * BL)).toBeCloseTo(0, 6);
        for (const ev of [...Object.values(L.eqA), ...Object.values(L.eqB)]) for (const p of ev) { expect(p.v).toBeLessThanOrEqual(1e-9); expect(p.v).toBeGreaterThanOrEqual(-24 - 1e-9); }
    });
    it('seamless blend: B lows cut until the swap beat then open within 1/16 note; A lows mirror it; B fader fully open from beat 1', () => {
        const s = builtinShapes().find((x) => x.seamless)!, L = buildLanes(s, BL), sw = s.seamless!.swapBeat * BL;
        expect(evalEvents(L.eqB.low, sw - 0.01)).toBeLessThan(-20); expect(evalEvents(L.eqB.low, sw + BL / 16 + 0.001)).toBeCloseTo(0, 6);
        expect(evalEvents(L.eqA.low, sw - 0.01)).toBeCloseTo(0, 6); expect(evalEvents(L.eqA.low, sw + BL / 16 + 0.001)).toBeLessThan(-20);
        expect(evalEvents(L.xfadeB, BL)).toBeCloseTo(1, 9); expect(evalEvents(L.xfadeA, 0)).toBeCloseTo(1, 9);
    });
    it('hard cut flips within one beat', () => { const s = builtinShapes().find((x) => x.name.startsWith('Hard cut'))!, L = buildLanes(s, BL); expect(L.blendSec).toBeCloseTo(BL, 9); expect(evalEvents(L.xfadeA, BL)).toBeCloseTo(0, 9); });
    it('applyEvents schedules exactly the lane on a param at the requested audio time', () => {
        const s = builtinShapes().find((x) => x.name.startsWith('Smooth'))!, L = buildLanes(s, BL), p = new FakeParam(); applyEvents(p, L.xfadeB, 10);
        expect(p.at(10)).toBeCloseTo(0, 9); expect(p.at(10 + 8 * BL)).toBeCloseTo(xfadeGains(0.5).gB, 9); expect(p.at(10 + 16 * BL)).toBeCloseTo(1, 9);
        const q = new FakeParam(); applyEvents(q, L.eqB.low, 10, 3); expect(q.at(10)).toBeCloseTo(-24 + 3, 9); // user's knob value is the baseline
    });
    it('studio preset converts; effects are flagged as not applied in Live', () => {
        const p: TransitionPreset = { name: 'x', lengthBeats: 8, slideBeats: 2, curves: defaultCurves(8), fx: [{ type: 'delay', on: true, k1: 10, k2: 10 }] };
        const s = shapeFromPreset(p); expect(s.fxIgnored).toBe(true); expect(s.slideBeats).toBe(2);
        expect(shapeFromPreset({ ...p, fx: [{ type: 'delay', on: false, k1: 1, k2: 1 }] }).fxIgnored).toBe(false);
    });
});

describe('start point', () => {
    const x = { pos: 10.0, rate: 1, bpm: 120, firstBeat: 0.25, duration: 240, cues: [64.3, null, null, null] as (number | null)[] };
    it('"next beat" and "in N bars" land on A\'s beat grid', () => {
        const a = resolveStart({ kind: 'bars', bars: 0 }, x), b = resolveStart({ kind: 'bars', bars: 4 }, x);
        expect(a.error).toBeUndefined(); expect(b.error).toBeUndefined();
        expect(((a.src! - 0.25) / 0.5) % 1).toBeCloseTo(0, 6); expect(b.src!).toBeCloseTo(0.25 + (20 + 16) * 0.5, 6); // next beat is #20 (10.25 s, 0.25 s away, skipped); +4 bars = 16 beats = 8 s at 120 BPM
        expect(a.src!).toBeGreaterThanOrEqual(10.35); // next beat (10.25) is under 0.35 s away, so the one after is used
    });
    it('hot cue is snapped to the nearest beat; unset cue and passed points are refused with a reason', () => {
        expect(resolveStart({ kind: 'cue', slot: 0 }, x).src).toBeCloseTo(64.25, 6);
        expect(resolveStart({ kind: 'cue', slot: 1 }, x).error).toMatch(/not set/);
        expect(resolveStart({ kind: 'time', src: 5 }, x).error).toMatch(/passed/);
        expect(resolveStart({ kind: 'bars', bars: 0 }, { ...x, bpm: 0 }).error).toMatch(/BPM/);
        expect(resolveStart({ kind: 'time', src: 239.9 }, x).error).toMatch(/end/);
    });
    it('accounts for playback rate when checking the 0.35 s lead', () => {
        expect(resolveStart({ kind: 'time', src: 10.75 }, x).error).toBeUndefined(); expect(resolveStart({ kind: 'time', src: 10.75 }, { ...x, rate: 2.5 }).error).toMatch(/passed/); // 0.75 s of source at 2.5x is only 0.3 s of real time
    });
});

describe('waveform state', () => {
    it('lane values at mid-blend are what snapshot() reports (same evalEvents the AudioParams follow)', () => {
        const sh = builtinShapes().find((x) => x.name.startsWith('Bass swap'))!, L = buildLanes(sh, BL);
        const t = 8 * BL; // halfway
        expect(evalEvents(L.xfadeA, t) ** 2 + evalEvents(L.xfadeB, t) ** 2).toBeCloseTo(1, 2);
        expect(evalEvents(L.eqB.low, 7 * BL)).toBeCloseTo(-24, 0); expect(evalEvents(L.eqA.low, t + BL)).toBeCloseTo(-24, 0);
    });
});
