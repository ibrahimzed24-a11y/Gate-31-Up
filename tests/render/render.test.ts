import { describe, it, expect } from 'vitest';
import { renderProcessor, sine, impulse, peak, peakIndex, pitchHz, SR } from './harness';
import { Deck } from '../../src/engine/engine';

// Rendered-audio regression: gain, timing, limiter ceiling and key-lock pitch, asserted on fixtures
// rendered through the shipped worklet source. A regression fails here instead of printing a number.
describe('limiter (gate-limiter), rendered', () => {
    it('holds a hot signal at its ceiling and does not pass it through', () => {
        const out = renderProcessor('gate-limiter', [sine(220, 0.5, 1.0), sine(220, 0.5, 1.0)]);
        const p = peak(out[0], 4096);              // after the lookahead and gain ramp settle
        expect(p).toBeLessThanOrEqual(0.9445);     // ceiling is 0.944 (-0.5 dBFS)
        expect(p).toBeGreaterThan(0.9);            // and it is not squashing the signal to nothing
    });

    it('leaves a quiet signal alone (unity gain below the ceiling)', () => {
        const out = renderProcessor('gate-limiter', [sine(220, 0.5, 0.25), sine(220, 0.5, 0.25)]);
        expect(peak(out[0], 4096)).toBeCloseTo(0.25, 3);
    });

    it('delays the signal by exactly its 127-sample lookahead', () => {
        const out = renderProcessor('gate-limiter', [impulse(5000, 0.3, 0.5), impulse(5000, 0.3, 0.5)]);
        expect(peakIndex(out[0])).toBe(5000 + 127);
    });
});

describe('classic shifter (gate-shifter), rendered', () => {
    it('passes the pitch through at ratio 1', () => {
        const out = renderProcessor('gate-shifter', [sine(440, 0.5, 0.5)], { p: new Float32Array([1]) });
        expect(pitchHz(out[0].subarray(8192, 8192 + 8192))).toBeCloseTo(440, -1); // within ~3%
    });

    it('lifts the pitch by the key-lock ratio for +2 semitones', () => {
        const p = Math.pow(2, 2 / 12);
        const out = renderProcessor('gate-shifter', [sine(440, 0.6, 0.5)], { p: new Float32Array([p]) });
        expect(pitchHz(out[0].subarray(8192, 8192 + 8192))).toBeCloseTo(440 * p, -1);
    });
});

describe('deck gain, through the deck\'s own code', () => {
    it('turns a trim in dB into the amplitude the graph applies', () => {
        let applied = NaN;
        const d = Object.create(Deck.prototype) as any;
        d.e = { ctx: { currentTime: 0 } }; d.trimG = { gain: { setTargetAtTime: (v: number) => { applied = v; } } };
        d.setTrim(6);
        expect(applied).toBeCloseTo(Math.pow(10, 6 / 20), 6);   // +6 dB is x1.9953
        d.setTrim(-6);
        expect(applied).toBeCloseTo(0.501187, 5);
    });
});
