import { describe, it, expect } from 'vitest';
import { evalCurve, linearBeats, flatBeats, defaultCurves, defaultSpec, timeline, xfadeGains, eqDb, filterHzA, filterHzB, applyPreset, type TransitionSpec } from '../src/engine/studio';
import type { TrackMeta } from '../src/engine/engine';

const meta = (id: string, bpm: number, duration: number, firstBeat = 0.5): TrackMeta => ({
    id, name: id, duration, bpm, firstBeat, key: 'C', camelot: '8B', bpmConf: 0.9, hi: new Float32Array(10),
});

describe('curve evaluation', () => {
    it('interpolates linearly between breakpoints and clamps outside the range', () => {
        const pts = [{ beat: 2, v: 0.2 }, { beat: 6, v: 0.8 }];
        expect(evalCurve(pts, 0)).toBeCloseTo(0.2);
        expect(evalCurve(pts, 2)).toBeCloseTo(0.2);
        expect(evalCurve(pts, 4)).toBeCloseTo(0.5);
        expect(evalCurve(pts, 6)).toBeCloseTo(0.8);
        expect(evalCurve(pts, 99)).toBeCloseTo(0.8);
    });
    it('handles unsorted and single-point curves', () => {
        expect(evalCurve([{ beat: 4, v: 1 }, { beat: 0, v: 0 }], 2)).toBeCloseTo(0.5);
        expect(evalCurve([{ beat: 3, v: 0.7 }], 0)).toBeCloseTo(0.7);
        expect(evalCurve([], 5)).toBe(0);
    });
    it('linearBeats hits exact endpoints at integer beats', () => {
        const x = linearBeats(16, 0, 1);
        expect(x).toHaveLength(17);
        expect(x[0]).toEqual({ beat: 0, v: 0 });
        expect(x[16]).toEqual({ beat: 16, v: 1 });
        expect(evalCurve(x, 8)).toBeCloseTo(0.5);
    });
});

describe('curve mappings', () => {
    it('equal-power crossfade keeps constant total power', () => {
        for (const x of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
            const { gA, gB } = xfadeGains(x);
            expect(gA * gA + gB * gB).toBeCloseTo(1, 10); // no dip, no bump: power preserved exactly
        }
        expect(xfadeGains(0)).toEqual({ gA: 1, gB: 0 });
        expect(xfadeGains(1).gA).toBeCloseTo(0, 10);
    });
    it('eq swap: cubic law, endpoints -24/0 dB, symmetric, never deeper than -24', () => {
        for (const e of [0, 0.3, 0.5, 1]) {
            const { dBA, dBB } = eqDb(e);
            expect(dBA).toBeCloseTo(-24 * e ** 3, 10); expect(dBB).toBeCloseTo(-24 * (1 - e) ** 3, 10); expect(dBA).toBeGreaterThanOrEqual(-24);
        }
        expect(eqDb(0)).toEqual({ dBA: -0, dBB: -24 });
        expect(eqDb(1)).toEqual({ dBA: -24, dBB: -0 });
    });
    it('filter sweeps are transparent at 0 action and reach their targets at 1', () => {
        expect(filterHzA(0)).toBeCloseTo(20000);
        expect(filterHzA(1)).toBeCloseTo(400);
        expect(filterHzB(0)).toBeCloseTo(20);
        expect(filterHzB(1)).toBeCloseTo(630);
        expect(filterHzA(0.5)).toBeGreaterThan(400); expect(filterHzA(0.5)).toBeLessThan(20000);
    });
});

describe('timeline math', () => {
    it('aligns both tracks to the master grid and maps blend boundaries to wall time', () => {
        const A = meta('a', 120, 60, 0.5), B = meta('b', 126, 60, 0.25);
        const spec: TransitionSpec = { ...defaultSpec(A, B), masterBpm: 120, startBeatA: 32, lengthBeats: 16, slideBeats: 0, bInBeat: 4 };
        const tl = timeline(spec, A, B);
        expect(tl.rateA).toBeCloseTo(1);
        expect(tl.rateB).toBeCloseTo(120 / 126);
        expect(tl.tAstart).toBeCloseTo(0.5 + 32 * 0.5);
        expect(tl.wallStart).toBeCloseTo(tl.tAstart);
        expect(tl.wallEnd).toBeCloseTo(tl.wallStart + 16 * 0.5);
        expect(tl.wallB0).toBeCloseTo(tl.wallStart);
        expect(tl.tBin).toBeCloseTo(0.25 + 4 * (60 / 126));
        // B beats land on the master grid: wall time of B beat k = wallB0 + k*beatLenMaster
        const beatKWall = tl.wallB0 + 8 * tl.beatLenMaster;
        const beatKSrc = tl.tBin + 8 * (60 / 126);
        expect(tl.wallB0 + (beatKSrc - tl.tBin) / tl.rateB).toBeCloseTo(beatKWall, 10);
    });
    it('slide moves B earlier/later by whole master beats', () => {
        const A = meta('a', 120, 60), B = meta('b', 120, 60);
        const spec: TransitionSpec = { ...defaultSpec(A, B), startBeatA: 32, lengthBeats: 16, slideBeats: -4 };
        const tl = timeline(spec, A, B);
        expect(tl.wallB0).toBeCloseTo(tl.wallStart - 4 * 0.5);
    });
    it('clamps a negative B start to the mix start and shifts its entry point', () => {
        const A = meta('a', 120, 60), B = meta('b', 120, 60, 0.1);
        const spec: TransitionSpec = { ...defaultSpec(A, B), startBeatA: 1, lengthBeats: 16, slideBeats: -8, bInBeat: 0 };
        const tl = timeline(spec, A, B);
        // wallStart = (0.5 + 1*0.5)/1 = 1.0; slide -8 beats = -4s -> wallB0 would be -3 -> clamped to 0, entry shifted by 3s of B audio
        expect(tl.wallStart).toBeCloseTo(1.0);
        expect(tl.wallB0).toBe(0);
        expect(tl.tBin).toBeCloseTo(0.1 + 3.0, 5);
    });
    it('duration covers the blend and the rest of B', () => {
        const A = meta('a', 120, 60), B = meta('b', 120, 90);
        const spec: TransitionSpec = { ...defaultSpec(A, B), startBeatA: 32, lengthBeats: 16 };
        const tl = timeline(spec, A, B);
        expect(tl.duration).toBeCloseTo(Math.max(tl.wallEnd, tl.wallB0 + (90 - tl.tBin)));
    });
});

describe('presets', () => {
    it('applyPreset copies the shape but keeps the tracks and lock', () => {
        const A = meta('a', 120, 60), B = meta('b', 120, 60);
        const spec = { ...defaultSpec(A, B), locked: true };
        const p = { name: 'My preset', lengthBeats: 32, slideBeats: -4, curves: defaultCurves(32) };
        const out = applyPreset(spec, p);
        expect(out.lengthBeats).toBe(32);
        expect(out.slideBeats).toBe(-4);
        expect(out.aTrackId).toBe('a');
        expect(out.bTrackId).toBe('b');
        expect(out.locked).toBe(true);
        expect(out.curves.xfade).toHaveLength(33);
        out.curves.xfade[0].v = 0.9;
        expect(p.curves.xfade[0].v).toBe(0); // deep copy: the stored preset is untouched
    });
});

describe('defaults', () => {
    it('default spec: 16-beat blend on A tempo, EQ follows the crossfade, filter transparent', () => {
        const A = meta('a', 128, 200, 0.3), B = meta('b', 130, 200);
        const s = defaultSpec(A, B);
        expect(s.masterBpm).toBe(128);
        expect(s.lengthBeats).toBe(16);
        expect(s.curves.xfade).toHaveLength(17);
        expect(s.curves.eqLow[16].v).toBeCloseTo(1);
        expect(s.curves.filter.every((p) => p.v === 0)).toBe(true);
        // blend starts inside the track with room for the 16 beats
        const tl = timeline(s, A, B);
        expect(tl.wallEnd).toBeLessThan(200);
        expect(tl.tAstart).toBeGreaterThan(0.3);
    });
    it('flatBeats keeps a constant value across the blend', () => {
        const f = flatBeats(16, 0);
        expect(evalCurve(f, 0)).toBe(0); expect(evalCurve(f, 9)).toBe(0); expect(evalCurve(f, 16)).toBe(0);
    });
});
