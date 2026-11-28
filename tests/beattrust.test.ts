import { describe, it, expect } from 'vitest';
import { trustedSpans, inTrusted, beatTrustSummary } from '../src/analysis/beattrust';
// shape measured on a real track's first 40 s: near-zero confidence until 30 s, then 0.4 to 0.7
const beats = Array.from({ length: 140 }, (_, i) => ({ time_seconds: 1.6 + i * 0.47, confidence: i < 62 ? (i % 7 === 0 ? 0.3 : 0.02) : 0.5 }));
describe('beat trust', () => {
    it('finds the locked part and not the guessed intro', () => {
        const sp = trustedSpans(beats); expect(sp.length).toBe(1); expect(sp[0].from).toBeGreaterThan(29); expect(inTrusted(sp, 10)).toBe(false); expect(inTrusted(sp, 40, 50)).toBe(true);
    });
    it('summarises in plain words', () => { const s = beatTrustSummary(beats, 70); expect(s.firstTrusted).toBeGreaterThan(29); expect(s.text).toMatch(/reliable from \d+ s on/); expect(s.label).not.toBe('sure'); });
    it('a short lucky run is not trusted', () => { const b = beats.map((x, i) => ({ ...x, confidence: i >= 10 && i < 14 ? 0.6 : 0.01 })); expect(trustedSpans(b)).toEqual([]); });
});
