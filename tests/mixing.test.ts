import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { PAN_NOTES, PAN_SOURCE, monoLossDb, lowEndWidth, lrBalanced, LEVEL_NOTES, LEVEL_SOURCE, matchGainDb, MASTER_NOTES, MASTER_SOURCE, levelStepOk, MIX_NOTES, MIX_SOURCE, blendHasHeadroom, lowEndClash, peakDb } from '../src/knowledge/mixing';
describe('mixing rules', () => {
    it('notes keep source and doc names it', () => { expect(readFileSync('docs/knowledge/DJ-RULES.md', 'utf8')).toContain(MIX_SOURCE); for (const n of MIX_NOTES) { expect(n.fromPage.length).toBeGreaterThan(20); expect(n.useHere.length).toBeGreaterThan(20); } });
    it('headroom: -6 dB ok, -1 dB not', () => { expect(blendHasHeadroom(0.5)).toBe(true); expect(blendHasHeadroom(0.89)).toBe(false); expect(Math.round(peakDb(0.5))).toBe(-6); });
    it('two full basses clash, a swap does not', () => { expect(lowEndClash(1, 1)).toBe(true); expect(lowEndClash(0.2, 1)).toBe(false); });
    it('mastering page notes + source in doc', () => { expect(readFileSync('docs/knowledge/DJ-RULES.md', 'utf8')).toContain(MASTER_SOURCE); for (const n of MASTER_NOTES) { expect(n.fromPage.length).toBeGreaterThan(20); expect(n.useHere.length).toBeGreaterThan(20); } });
    it('level step: 2 dB ok, 6 dB not', () => { expect(levelStepOk(-14, -12)).toBe(true); expect(levelStepOk(-14, -8)).toBe(false); });
    it('level page notes + source in doc', () => { expect(readFileSync('docs/knowledge/DJ-RULES.md', 'utf8')).toContain(LEVEL_SOURCE); for (const n of LEVEL_NOTES) { expect(n.fromPage.length).toBeGreaterThan(20); expect(n.useHere.length).toBeGreaterThan(20); } });
    it('level match: ref at -10 vs mix at -14 lowers ref by 4 dB', () => { expect(matchGainDb(-14, -10)).toBe(-4); });
    it('pan page notes + source in doc', () => { expect(readFileSync('docs/knowledge/DJ-RULES.md', 'utf8')).toContain(PAN_SOURCE); for (const n of PAN_NOTES) { expect(n.fromPage.length).toBeGreaterThan(20); expect(n.useHere.length).toBeGreaterThan(20); } });
    it('SYNTHETIC: mono safe, out of phase, side-heavy', () => {
        const n = 4410, a = new Float32Array(n).map((_, i) => Math.sin(i / 20));
        const neg = a.map((v) => -v);
        expect(monoLossDb(a, a)).toBeCloseTo(0, 5);
        expect(monoLossDb(a, neg)).toBeGreaterThan(40);
        expect(lowEndWidth(a, a)).toBeCloseTo(0, 5);
        expect(lowEndWidth(a, neg)).toBeCloseTo(1, 5);
        expect(lrBalanced(-6, -6.5)).toBe(true); expect(lrBalanced(-6, -9)).toBe(false);
    });
});
