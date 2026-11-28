import { describe, it, expect } from 'vitest';
import { gateHighLane, phraseEndBeat, evalCurve } from '../src/engine/studio';
const ramp = (L: number) => [{ beat: 0, v: 0 }, { beat: L, v: 1 }];
describe('incoming highs phrase gate', () => {
    it('holds highs closed until the gate, then opens gradually', () => {
        const c = gateHighLane(ramp(64), 64, 32);
        expect(evalCurve(c, 0)).toBe(0); expect(evalCurve(c, 32)).toBe(0);
        expect(evalCurve(c, 40)).toBeGreaterThan(0); expect(evalCurve(c, 40)).toBeLessThan(evalCurve(c, 64));
        for (let i = 33; i <= 64; i++) expect(evalCurve(c, i)).toBeGreaterThanOrEqual(evalCurve(c, i - 1) - 1e-9);
        expect(evalCurve(c, 64)).toBeCloseTo(1, 2);
    });
    it('never steps: the opening takes at least 8 beats, even when the gate is late', () => {
        const c = gateHighLane(ramp(32), 32, 32); // gate at the very end of the blend
        expect(evalCurve(c, 24)).toBe(0);
        for (let i = 1; i <= 32; i++) expect(evalCurve(c, i) - evalCurve(c, i - 1)).toBeLessThan(0.3);
        expect(evalCurve(c, 32)).toBeCloseTo(1, 2);
    });
    it('leaves very short blends alone', () => { expect(gateHighLane(ramp(8), 8, 32)).toEqual(ramp(8)); });
    it('phrase end falls back to 32 beats and uses the next 8-bar cue otherwise', () => {
        expect(phraseEndBeat({ startBeatA: 0, masterBpm: 120 }, undefined)).toBe(32);
        const m = { bpm: 120, firstBeat: 0, bpmConf: 1, duration: 300 } as never;
        expect(phraseEndBeat({ startBeatA: 0, masterBpm: 120 }, m)).toBeCloseTo(32, 3); // on a phrase start: the phrase ends 8 bars later
        expect(phraseEndBeat({ startBeatA: 16, masterBpm: 120 }, m)).toBeCloseTo(16, 3); // mid phrase: ends at the next cue
    });
});
