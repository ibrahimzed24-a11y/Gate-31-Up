import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Deck, Engine } from '../../src/engine/engine';

// P3 tempo-range warning: SYNC will not stretch a track past the point where the stretch stops being transparent.
// The limit is one named constant, Engine.MAX_SYNC_STRETCH = 8%, and the refusal says the number it would have needed.
function deck(bpm: number) {
    const d = Object.create(Deck.prototype) as any;
    d.meta = { id: 'd', name: 'd', duration: 1000, bpm, firstBeat: 0, bpmConf: 1, hi: new Float32Array(0) };
    d.rate = 1; d.setRate = (r: number) => { d.rate = r; };
    return d;
}

describe('tempo-range warning at the SYNC button', () => {
    it('refuses a match past +8% and says the percentage it would have needed', () => {
        const A = deck(130), B = deck(120);          // the deck being matched would need 130/120 = +8.33%
        const msg = B.syncTempo(A);
        expect(msg).toContain('+8.3%');
        expect(msg).toContain('±8%');
        expect(B.rate).toBe(1);                       // the deck is left exactly where it was
    });

    it('refuses a match past -8% the same way', () => {
        const A = deck(110), B = deck(120);          // 110/120 = -8.33%
        const msg = B.syncTempo(A);
        expect(msg).toContain('-8.3%');
        expect(B.rate).toBe(1);
    });

    it('allows exactly 8%, both directions', () => {
        const up = deck(129.6), upT = deck(120);      // +8.000%
        expect(upT.syncTempo(up)).toBe('');
        expect(upT.rate).toBeCloseTo(1.08, 9);
        const dn = deck(110.4), dnT = deck(120);      // -8.000%
        expect(dnT.syncTempo(dn)).toBe('');
        expect(dnT.rate).toBeCloseTo(0.92, 9);
    });

    it('still takes a half-time match inside the range', () => {
        const A = deck(250), B = deck(120);           // 2.083x -> halved to 1.0417
        expect(B.syncTempo(A)).toBe('');
        expect(B.rate).toBeCloseTo(125 / 120, 6);
    });

    it('the UI warning reads the same constant, so the two cannot drift apart', () => {
        const app = readFileSync('src/components/App.tsx', 'utf8');
        expect(app).toContain('Engine.MAX_SYNC_STRETCH');
        expect(app).toContain('data-tempo-warn');
    });
});
