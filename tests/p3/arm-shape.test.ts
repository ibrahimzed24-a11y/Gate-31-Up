import { describe, it, expect } from 'vitest';
import { armShape, builtinShapes, liveShapeFromSpec, auditionSpec, livePlan } from '../../src/engine/livetrans';
import { defaultCurves } from '../../src/engine/studio';
import { shapeFor } from '../../src/engine/seamless';

// Live presets must be usable at a Position Engine candidate's start point: the candidate supplies aSrc/bSrc,
// the chosen shape must supply the curves and the length. Before armShape existed, arm() overwrote the shape with
// shapeFor(at.kind, bars*4) and the caller's shape was thrown away (the UI could never reach a preset).
describe('arming a candidate with an explicitly chosen shape', () => {
    const cand = { aSrc: 63.87, bSrc: 0.5, bars: 4, kind: 'main-main' as const };
    it('keeps the chosen shape curves and length, not the kind default', () => {
        const preset = builtinShapes().find((s) => s.name === 'Filter sweep (16 beats)')!;
        const sh = armShape({ ...cand, shape: preset });
        expect(sh.name).toBe('Filter sweep (16 beats)');
        expect(sh.lengthBeats).toBe(16);
        expect(sh.curves).toEqual(preset.curves);
        expect(sh.curves.filter).toEqual(preset.curves.filter);
        // the filter sweep's filter lane really moves, which is what distinguishes it from the kind default
        const vals = sh.curves.filter.map((p) => p.v);
        expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(0.5);
        expect(shapeFor('main-main', 16).curves.filter.every((p) => p.v === 0)).toBe(true);
    });
    it('falls back to the kind default when no shape is given', () => {
        const sh = armShape(cand);
        expect(sh.lengthBeats).toBe(16);
        expect(sh.seamless!.swapBeat).toBe(shapeFor('main-main', 16).bassSwapBeat);
        // the name has to say which transition it is: the audition and the armed line both print it
        expect(sh.name).toBe('Main to main swap, 4 bars');
    });
    it('a built-in seamless preset keeps its own bass swap beat', () => {
        const preset = builtinShapes().find((s) => s.name === 'Seamless blend (16 beats)')!;
        const sh = armShape({ ...cand, shape: preset });
        expect(sh.seamless!.swapBeat).toBe(preset.seamless!.swapBeat);
    });
});

// Step 3: the transition designed in Studio is handed to Live by OPEN IN LIVE and must arm unchanged.
describe('a Studio transition becomes a Live shape', () => {
    const spec = { kindTitle: 'Mashup', lengthBeats: 32, slideBeats: 0, curves: { ...defaultCurves(32), filter: [{ beat: 0, v: 0 }, { beat: 32, v: 0.9 }] }, bassSwapBeat: 16 };
    it('keeps the curves, the length and the bass hand-off', () => {
        const sh = liveShapeFromSpec(spec);
        expect(sh.lengthBeats).toBe(32);
        expect(sh.curves.filter).toEqual(spec.curves.filter);
        expect(sh.seamless).toEqual({ swapBeat: 16 });
        expect(sh.name).toBe('Studio: Mashup');
        expect(sh.builtin).toBe(false);
    });
    it('names itself by its size when the spec has no kind title', () => {
        expect(liveShapeFromSpec({ ...spec, kindTitle: undefined }).name).toBe('Studio: 8 bars');
        expect(liveShapeFromSpec({ ...spec, kindTitle: undefined, lengthBeats: 6 }).name).toBe('Studio: 6 beats');
    });
    it('arms through a candidate without being replaced by the kind default', () => {
        const sh = armShape({ aSrc: 63.87, bSrc: 0.5, bars: 4, kind: 'main-main', shape: liveShapeFromSpec(spec) });
        expect(sh.lengthBeats).toBe(32);
        expect(sh.curves.filter).toEqual(spec.curves.filter);
        expect(sh.name).toBe('Studio: Mashup');
    });
});

// The Live audition renders the same blend offline, so it needs a Studio spec built from the Live plan:
// the same curves and length, and the candidate's start points expressed as beat indexes on each track.
describe('an audition spec for the Live plan', () => {
    const a = { id: 'a', name: 'A', duration: 200, bpm: 124, firstBeat: 0.484 } as unknown as import('../../src/engine/engine').TrackMeta;
    const b = { id: 'b', name: 'B', duration: 200, bpm: 124, firstBeat: 0.305 } as unknown as import('../../src/engine/engine').TrackMeta;
    it('carries the shape and puts the start points on the right beats', () => {
        const sh = builtinShapes()[0]; // Seamless blend (16 beats), bass swap at beat 8
        const spec = auditionSpec(a, b, sh, 63.87, 0.5);
        expect(spec.masterBpm).toBe(124);
        expect(spec.lengthBeats).toBe(16);
        expect(spec.curves).toEqual(sh.curves);
        expect(spec.startBeatA).toBeCloseTo((63.87 - 0.484) / (60 / 124), 6);
        expect(spec.bInBeat).toBeCloseTo((0.5 - 0.305) / (60 / 124), 6);
        expect(spec.bassSwapBeat).toBe(8);
        expect(spec.name).toContain('Audition');
    });
});

// The two choices in the AUTO MIX row (which shape or type, and how long) have to combine into one plan,
// and the engine's own pick has to survive when the user leaves both on Auto.
describe('the Live plan from the row choices', () => {
    const pick = { kind: 'mashup' as const, bars: 16 };
    const shapes = builtinShapes();
    it('Auto keeps the engine pick', () => {
        const p = livePlan('auto', pick, shapes, 0);
        expect(p.kind).toBe('mashup'); expect(p.bars).toBe(16); expect(p.shape).toBeUndefined();
    });
    it('a named type replaces the kind and keeps the pick length', () => {
        const p = livePlan('kind:echo-out', pick, shapes, 0);
        expect(p.kind).toBe('echo-out'); expect(p.bars).toBe(16); expect(p.shape).toBeUndefined(); expect(p.label).toBe('Echo out');
    });
    it('a named shape replaces the shape, not the kind', () => {
        const p = livePlan('Filter sweep (16 beats)', pick, shapes, 0);
        expect(p.kind).toBe('mashup'); expect(p.shape!.name).toBe('Filter sweep (16 beats)');
    });
    it('a length override wins over the pick, and zero means Auto', () => {
        expect(livePlan('auto', pick, shapes, 8).bars).toBe(8);
        expect(livePlan('auto', pick, shapes, 0).bars).toBe(16);
    });
});

// A forced type has to arm the curves that type owns, not the engine's default for the window.
describe('a forced transition type', () => {
    it('arms the curves shapeFor gives that type, and says which type it is', () => {
        const plan = livePlan('kind:echo-out', { kind: 'mashup', bars: 16 }, builtinShapes(), 0);
        const sh = armShape({ aSrc: 64, bSrc: 0, bars: plan.bars, kind: plan.kind });
        const own = shapeFor('echo-out', 64);
        expect(sh.name).toBe('Echo out, 16 bars');
        expect(sh.seamless!.swapBeat).toBe(own.bassSwapBeat);
        expect(sh.curves.gain).toEqual(own.curves.gain);
        expect(sh.curves.filter).toEqual(own.curves.filter);
    });
});
