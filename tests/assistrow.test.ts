import { describe, it, expect } from 'vitest';
import { bakeRecipe } from '../src/components/AssistRow';
import { defaultSpec, evalCurve } from '../src/engine/studio';
import type { TrackMeta } from '../src/engine/engine';
const meta = (id: string, bpm: number): TrackMeta => ({ id, name: id, duration: 200, bpm, firstBeat: 0.5, key: 'C', camelot: '8B', bpmConf: 0.9, hi: new Float32Array(10) });
describe('copy recipe to lanes', () => {
    it('writes the recipe into the EQ lanes and switches the recipe off', () => {
        const spec = { ...defaultSpec(meta('a', 124), meta('b', 124)), eqRecipe: true }, baked = bakeRecipe(spec);
        expect(baked.eqRecipe).toBe(false);
        const S = baked.bassSwapBeat!;
        expect(evalCurve(baked.curves.eqLow, S - 4)).toBeLessThan(0.05); expect(evalCurve(baked.curves.eqLow, S)).toBeCloseTo(0.5, 1); expect(evalCurve(baked.curves.eqLow, S + 4)).toBeGreaterThan(0.95); // lows: two-bar ramp centred on the swap beat
        expect(evalCurve(baked.curves.eqHigh, 0)).toBeLessThan(0.05); // incoming highs start low
        expect(evalCurve(baked.curves.eqMid, baked.lengthBeats)).toBeGreaterThan(0.95); // outgoing mids are gone by the end
        expect(baked.curves.xfade).toEqual(spec.curves.xfade); // the volume lane is untouched
    });
});
