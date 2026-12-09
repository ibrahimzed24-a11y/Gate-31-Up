import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { keyShift, keyDeltaSemis } from '../../src/engine/setkey';

// P3 harmonic protection: the deck must name the key the track is really playing, not the key the DJ asked for.
// A pitch shift moves the root and keeps the mode, so a minor track sent to a major set key lands on a minor key.
describe('what the deck actually plays after a set-key shift', () => {
    it('names the shifted key, not the target, when the mode differs', () => {
        const k = keyShift('8A', '8B');            // A minor -> set key C major, +3 st
        expect(k).toEqual({ semis: 3, to: '5A', modeKept: true });   // C minor, not C major
        expect(keyShift('5A', '5B')).toEqual({ semis: 3, to: '2A', modeKept: true });   // C minor -> D# major: lands on D# minor (2A)
    });

    it('names the set key when the mode already matches', () => {
        expect(keyShift('8A', '9A')).toEqual({ semis: -5, to: '9A', modeKept: false });
        expect(keyShift('8B', '8B')).toEqual({ semis: 0, to: '8B', modeKept: false });
        expect(keyShift('3B', '1B')).toEqual({ semis: -2, to: '1B', modeKept: false });
    });

    it('the shift it reports is the shift the audio gets', () => {
        for (const from of ['1A', '5B', '8A', '12B']) for (const to of ['1A', '4B', '8B', '11A']) {
            const k = keyShift(from, to)!;
            expect(k.semis).toBe(keyDeltaSemis(from, to));
            expect(Math.abs(k.semis)).toBeLessThanOrEqual(6);        // never more than a tritone
            const back = keyShift(k.to, to)!;
            expect(back.semis).toBe(0);                               // the key it reported really is on the set key's root
        }
    });

    it('the deck label reads this helper, so it cannot claim a key the audio is not in', () => {
        const app = readFileSync('src/components/App.tsx', 'utf8');
        expect(app).toContain('keyShift(m.camelot');
        expect(app).not.toContain('> → {engine.setKey}');
    });
});
