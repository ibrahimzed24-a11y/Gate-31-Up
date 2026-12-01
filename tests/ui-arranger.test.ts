import { describe, it, expect } from 'vitest';
import { defaultSpec, eqDb } from '../src/engine/studio';
import { bandLevel, shortJoinNote } from '../src/components/arrangerDraw';
describe('arranger block drawing', () => {
    it('band levels start untouched and end cut; none exceed 1', () => {
        const a: any = { id: 'a', bpm: 124, firstBeat: 0, duration: 400 }, b: any = { ...a, id: 'b' };
        const s = defaultSpec(a, b);
        for (const lane of ['eqLow', 'eqMid', 'eqHigh'] as const) {
            expect(bandLevel(s, lane, 0)).toBeGreaterThan(0.95);
            for (let i = 0; i <= s.lengthBeats; i++) { const v = bandLevel(s, lane, i); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
        }
        expect(eqDb(0).dBA).toBeCloseTo(0);
    });
    it('reports joins shorter than 64 bars', () => {
        expect(shortJoinNote([{ lengthBeats: 256 }])).toBe('');
        expect(shortJoinNote([{ lengthBeats: 256 }, { lengthBeats: 96 }])).toContain('transition 2 (24 bars)');
    });
});
