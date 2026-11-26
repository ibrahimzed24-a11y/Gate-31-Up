import { describe, it, expect } from 'vitest';
import { camelotRoot, keyDeltaSemis, stepCamelot, CAMELOT_KEYS } from '../src/engine/setkey';

describe('camelotRoot', () => {
    it('maps the well-known wheel anchors', () => {
        expect(camelotRoot('8A')).toBe(9);  // A minor
        expect(camelotRoot('8B')).toBe(0);  // C major
        expect(camelotRoot('5A')).toBe(0);  // C minor
        expect(camelotRoot('5B')).toBe(3);  // Eb major
        expect(camelotRoot('1A')).toBe(8);  // Ab minor
        expect(camelotRoot('1B')).toBe(11); // B major
    });
    it('rejects unknown keys', () => {
        expect(camelotRoot('')).toBeNull();
        expect(camelotRoot('?')).toBeNull();
        expect(camelotRoot('13A')).toBeNull();
        expect(camelotRoot('Am')).toBeNull();
    });
});

describe('keyDeltaSemis', () => {
    it('is zero for the same key', () => {
        expect(keyDeltaSemis('8A', '8A')).toBe(0);
    });
    it('takes the shortest path up', () => {
        expect(keyDeltaSemis('8A', '8B')).toBe(3);  // A minor -> C major: +3
        expect(keyDeltaSemis('8A', '9A')).toBe(-5); // A -> E: -5 beats +7
    });
    it('takes the shortest path down', () => {
        expect(keyDeltaSemis('8B', '8A')).toBe(-3);
    });
    it('wraps around the octave', () => {
        expect(keyDeltaSemis('12A', '1A')).toBe(-5); // C#m(1) -> Abm(8): +7 wraps to -5
        expect(keyDeltaSemis('1A', '12A')).toBe(5);
    });
    it('returns null when a key is unknown (caller applies no shift)', () => {
        expect(keyDeltaSemis('', '8A')).toBeNull();
        expect(keyDeltaSemis('8A', '')).toBeNull();
    });
    it('covers all 24 wheel keys', () => {
        expect(CAMELOT_KEYS.length).toBe(24);
        for (const k of CAMELOT_KEYS) expect(camelotRoot(k)).not.toBeNull();
    });
});

describe('stepCamelot', () => {
    it('steps the root and keeps the mode', () => {
        expect(stepCamelot('8A', 1)).toBe('3A'); // A minor root 9 -> Bb minor root 10 = 3A
        expect(stepCamelot('8B', 1)).toBe('3B'); // C major root 0 -> Db major root 1 = 3B
    });
    it('wraps around the wheel', () => {
        const up = stepCamelot('8A', 12);
        expect(up).toBe('8A');
        expect(stepCamelot('8A', -12)).toBe('8A');
    });
    it('step then keyDeltaSemis equals the step', () => {
        const n = stepCamelot('8A', 1)!;
        expect(keyDeltaSemis('8A', n)).toBe(1);
        const d = stepCamelot('8B', -1)!;
        expect(keyDeltaSemis('8B', d)).toBe(-1);
    });
    it('returns null for unknown keys', () => {
        expect(stepCamelot('X', 1)).toBeNull();
    });
});
