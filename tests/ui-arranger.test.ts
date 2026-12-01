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
import { pairTransition } from '../src/engine/autoset';
const mk = (id: string, bpm: number, dur: number): any => ({ id, name: id, bpm, firstBeat: 0.1, duration: dur, bpmConf: 1 });
describe('64 bars only (Ibrahim, Dec 1 voice notes)', () => {
    it('defaultSpec is 64 bars', () => { expect(defaultSpec(mk('a', 120, 400), mk('b', 120, 400)).lengthBeats).toBe(256); });
    it('every auto join with room is 256 beats and says so when not on drums', () => {
        const r = pairTransition(mk('a', 120, 400), mk('b', 120, 400), 120);
        expect(r.spec.lengthBeats).toBe(256); expect(r.what).toMatch(/64-bar/);
    });
    it('a short outgoing track is shortened and says so', () => {
        const r = pairTransition(mk('a', 120, 60), mk('b', 120, 400), 120);
        expect(r.spec.lengthBeats).toBeLessThan(256); expect(r.what).toMatch(/no room for 64/);
    });
});
