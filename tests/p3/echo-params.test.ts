import { describe, it, expect } from 'vitest';
import { echoParams } from '../../src/engine/engine';

// Pure parameter maths for the echo-out send. No audio: the audible tail is measured in tests/browser/auto-mix-echo.py.
describe('echo send parameters', () => {
    it('lands on a half beat by default, at 124 bpm', () => {
        const p = echoParams(60 / 124);
        expect(p.delaySec).toBeCloseTo(30 / 124, 6);
        expect(p.feedback).toBe(0.45);
        expect(p.wet).toBe(0.7);
    });
    it('follows the chosen division: 1 = one beat, 4 = a sixteenth of a beat', () => {
        expect(echoParams(0.5, { division: 1 }).delaySec).toBeCloseTo(0.5, 6);
        expect(echoParams(0.5, { division: 4 }).delaySec).toBeCloseTo(0.125, 6);
        expect(echoParams(0.5, { division: 99 }).delaySec).toBeCloseTo(0.5 / 8, 6); // clamped to 8
    });
    it('never lets the tail grow: feedback is capped below 1', () => {
        expect(echoParams(0.5, { feedback: 0.99 }).feedback).toBe(0.85);
        expect(echoParams(0.5, { feedback: -1 }).feedback).toBe(0);
    });
    it('never produces a comb filter: the delay has a 10 ms floor', () => {
        expect(echoParams(0.02, { division: 8 }).delaySec).toBe(0.01);
        expect(echoParams(0).delaySec).toBeCloseTo(0.25, 6); // a missing beat falls back to 120 bpm
    });
    it('keeps the return inside 0..1', () => {
        expect(echoParams(0.5, { wet: 3 }).wet).toBe(1);
        expect(echoParams(0.5, { wet: -3 }).wet).toBe(0);
    });
});
