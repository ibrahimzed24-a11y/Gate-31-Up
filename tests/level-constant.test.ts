import { describe, it, expect } from 'vitest';
import { xfadeGains, eqDb } from '../src/engine/studio';
import { peelCurves32 } from '../src/engine/transition32';
import { evalCurve } from '../src/engine/studio';

// flat-spectrum model (each band carries a third of the power). SYNTHETIC model, not audio.
describe('transition level never dips (Ibrahim 8:10pm: only EQ bands remove elements, no volume fade)', () => {
    it('both deck volume gains are constant 1 across the whole blend', () => {
        for (let i = 0; i <= 100; i++) { const g = xfadeGains(i / 100); expect(g.gA).toBe(1); expect(g.gB).toBe(1); }
    });
    it('default crossfade: summed power through the blend stays within -0.5 dB of one deck and never above +3.1 dB', () => {
        let lo = 99, hi = -99;
        for (let i = 0; i <= 400; i++) { const x = i / 400, e = eqDb(x), p = 10 ** (e.dBA / 10) + 10 ** (e.dBB / 10), db = 10 * Math.log10(p); lo = Math.min(lo, db); hi = Math.max(hi, db); }
        expect(lo).toBeGreaterThan(-0.5); expect(hi).toBeLessThan(3.1);
    });
    it('the leaving deck ends closed (-40 dB) and the incoming deck ends open (0 dB)', () => {
        expect(eqDb(1).dBA).toBeCloseTo(-40, 5); expect(eqDb(1).dBB).toBeCloseTo(0, 5); expect(eqDb(0).dBA).toBeCloseTo(0, 5);
    });
    it('the leaving deck never rises (no level pumping)', () => {
        let prev = 1; for (let i = 0; i <= 200; i++) { const d = eqDb(i / 200).dBA; expect(d).toBeLessThanOrEqual(prev + 1e-9); prev = d; }
    });
    it('peel (32-bar default): outgoing deck volume lane is flat 1; summed power never drops below the incoming deck alone', () => {
        const c = peelCurves32(); let worst = 99;
        for (let b = 0; b <= 128; b++) {
            expect(evalCurve(c.gainA, b)).toBe(1);
            const pA = (10 ** (evalCurve(c.eqA.low, b) / 10) + 10 ** (evalCurve(c.eqA.mid, b) / 10) + 10 ** (evalCurve(c.eqA.high, b) / 10)) / 3;
            const pB = (10 ** (evalCurve(c.eqB.low, b) / 10) + 10 ** (evalCurve(c.eqB.mid, b) / 10) + 10 ** (evalCurve(c.eqB.high, b) / 10)) / 3;
            worst = Math.min(worst, 10 * Math.log10(pA + pB));
        }
        expect(worst).toBeGreaterThan(-0.1);
    });
});
