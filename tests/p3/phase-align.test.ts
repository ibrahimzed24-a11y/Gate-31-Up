import { describe, it, expect } from 'vitest';
import { Deck } from '../../src/engine/engine';

// P3 beatmatching: the phase alignment the app already does, measured instead of assumed.
// A deck shell holds only what phaseError/syncPhase touch, with seek() captured so the target can be checked.
function deck(bpm: number, at: number, duration = 300) {
    const d = Object.create(Deck.prototype) as any;
    d.meta = { id: 'd', name: 'd', duration, bpm, firstBeat: 0.2, bpmConf: 1, hi: new Float32Array(0) };
    d.rate = 1; d.playing = false; d.anchorPos = at; d.braking = false; d.shifter = null;
    d.buffer = { duration };
    d.e = { ctx: { currentTime: 0, sampleRate: 48000 }, hqActive: () => false };
    d.useStretch = () => false;
    let target = NaN;
    d.seek = (t: number) => { target = t; d.anchorPos = t; };
    return { d, sought: () => target };
}

describe('beat phase alignment (measured)', () => {
    it('reports the phase error in seconds, folded into plus or minus half a beat', () => {
        // same tempo, so the arithmetic is unambiguous: B sits 0.25 s (0.533 of a beat) after A,
        // which folds to -0.4667 of a beat, i.e. -0.2188 s at 128 BPM
        const A = deck(128, 10.0), B = deck(128, 10.25);
        const beat = 60 / 128, e = A.d.phaseError(B.d);
        expect(e).toBeCloseTo(((0.25 / beat) - Math.round(0.25 / beat)) * beat, 6);
        expect(e).toBeCloseTo(-0.21875, 6);
        expect(Math.abs(e)).toBeLessThanOrEqual(beat / 2 + 1e-9);
        // different tempos still give an error inside half a beat, never a whole one
        expect(Math.abs(A.d.phaseError(deck(124, 10.3).d))).toBeLessThanOrEqual(beat / 2 + 1e-9);
    });

    it('seeks so that the beats land aligned, and the residual is under a millisecond', () => {
        const A = deck(128, 10.0), B = deck(124, 10.3);
        const msg = A.d.syncPhase(B.d);
        expect(msg).toBe('');
        const target = A.sought();
        expect(Number.isFinite(target)).toBe(true);
        const residualMs = Math.abs(A.d.phase(target) - B.d.phase(B.d.pos())) * (60 / 128) * 1000;
        console.log(`[PHASE] A seek ${target.toFixed(4)} s, residual after align ${residualMs.toFixed(3)} ms`);
        expect(residualMs).toBeLessThan(1);
    });

    it('refuses to claim alignment when a deck has no tempo', () => {
        const A = deck(128, 10.0), B = deck(0, 10.3);
        expect(A.d.syncPhase(B.d)).toMatch(/need a detected BPM/);
    });
});
