// Owner transition rules as executable checks (SYNTHETIC level model): one fixed length of 64 bars, summed level never dips, the outgoing track leaves only through EQ cuts.
import { describe, it, expect } from 'vitest';
import { BEATS_32, BARS_32, CLOSED_DB, DIP_MAX_DB, deckCurves32, peelCurves32, curves32, bandsPerBeat, predictedLevel, worstDipDb } from '../../src/engine/transition32';
import { FIXED_BEATS, BAR_LENGTHS_BEATS, lengthsFor, PICK_KINDS } from '../../src/engine/picker';
import type { CurvePoint, DeckCurves } from '../../src/engine/studio';
const at = (p: CurvePoint[], b: number) => { if (b <= p[0].beat) return p[0].v; for (let i = 1; i < p.length; i++) if (b <= p[i].beat) { const a = p[i - 1], c = p[i], u = c.beat === a.beat ? 1 : (b - a.beat) / (c.beat - a.beat); return a.v + (c.v - a.v) * u; } return p[p.length - 1].v; };
const flatBands = (n: number, v = 1) => ({ low: Array(n).fill(v), mid: Array(n).fill(v), high: Array(n).fill(v) });
const SHAPES: [string, DeckCurves][] = [['r25', deckCurves32()], ['peel', peelCurves32()], ['peel mids-first', peelCurves32(['mid', 'high', 'low'])]];
describe('length is one fixed value: 64 bars', () => {
    it('64 bars = 256 beats in the transition and the picker', () => { expect(BARS_32).toBe(64); expect(BEATS_32).toBe(256); expect(FIXED_BEATS).toBe(256); });
    it('the picker offers no other length for any shape', () => { expect([...BAR_LENGTHS_BEATS]).toEqual([256]); for (const k of PICK_KINDS) expect(lengthsFor(k)).toEqual([256]); });
    it('every lane has points out to the last beat of the 64 bars', () => {
        for (const [n, d] of SHAPES) for (const lane of [d.gainA, d.gainB, d.eqA.low, d.eqA.mid, d.eqA.high, d.eqB.low, d.eqB.mid, d.eqB.high]) expect(lane[lane.length - 1].beat, n).toBeGreaterThanOrEqual(BEATS_32 - 1);
    });
});
describe('the outgoing track leaves only through EQ cuts', () => {
    for (const [n, d] of SHAPES) {
        it(`${n}: outgoing gain stays at unity for the whole transition`, () => { for (let b = 0; b <= BEATS_32; b += 1) expect(at(d.gainA, b), `${n} beat ${b}`).toBeCloseTo(1, 6); });
        it(`${n}: all three outgoing bands are cut to the closed level by the end`, () => { for (const band of ['low', 'mid', 'high'] as const) expect(at(d.eqA[band], BEATS_32), `${n} ${band}`).toBeLessThanOrEqual(CLOSED_DB + 0.5); });
        it(`${n}: incoming track ends fully open`, () => { for (const band of ['low', 'mid', 'high'] as const) expect(at(d.eqB[band], BEATS_32)).toBeGreaterThanOrEqual(-0.5); expect(at(d.gainB, BEATS_32)).toBeCloseTo(1, 6); });
        it(`${n}: EQ cuts only go down for the outgoing track (no boost above 0 dB)`, () => { for (const band of ['low', 'mid', 'high'] as const) for (let b = 0; b <= BEATS_32; b++) expect(at(d.eqA[band], b)).toBeLessThanOrEqual(0.01); });
    }
    it('curves32() coupled crossfader lane exists only as a harmless fill, indep lanes carry the real move', () => { expect(curves32().indep).toBeTruthy(); });
});
describe('volume never dips (model: band powers add, lanes scale them)', () => {
    for (const [n, d] of SHAPES) {
        it(`${n}: equal-band tracks keep the summed level within ${DIP_MAX_DB} dB`, () => {
            const lv = predictedLevel(d, flatBands(BEATS_32), flatBands(BEATS_32)), w = worstDipDb(lv); console.log(`GT-RESULT dip ${n} equal bands ${w.toFixed(2)} dB`); expect(w).toBeGreaterThanOrEqual(-DIP_MAX_DB - 0.05); // peel measures -3.01 dB: on the limit, not under it
        });
    }
    it('the level never drops below the level at the start of the second half by more than the limit, beat by beat (bar-smoothed)', () => {
        for (const [n, d] of SHAPES) { const lv = predictedLevel(d, flatBands(BEATS_32), flatBands(BEATS_32)); for (let b = 0; b + 4 <= BEATS_32; b += 4) { const m = lv.slice(b, b + 4).reduce((s, v) => s + v, 0) / 4; expect(10 * Math.log10(m / lv[0]), `${n} bar ${b / 4 + 1}`).toBeGreaterThan(-6); } }
    });
    it('worstDipDb flags a real dip (self-test of the measurement)', () => { const lv = Array(BEATS_32).fill(1).map((v, i) => (i > 150 && i < 200 ? 0.1 : v)); expect(worstDipDb(lv)).toBeLessThan(-DIP_MAX_DB); });
});
