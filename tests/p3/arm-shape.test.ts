import { describe, it, expect } from 'vitest';
import { armShape, builtinShapes } from '../../src/engine/livetrans';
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
        expect(sh.name).toBe('Suggested 4-bar blend');
    });
    it('a built-in seamless preset keeps its own bass swap beat', () => {
        const preset = builtinShapes().find((s) => s.name === 'Seamless blend (16 beats)')!;
        const sh = armShape({ ...cand, shape: preset });
        expect(sh.seamless!.swapBeat).toBe(preset.seamless!.swapBeat);
    });
});
