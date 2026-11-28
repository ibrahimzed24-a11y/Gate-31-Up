import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { DRUMS_SOURCE, VOCAL_SOURCE, DRUM_NOTES, VOCAL_NOTES, VOCAL_BANDS, KICK_BODY_HZ, qPolicyOk, presenceShare } from '../src/knowledge/drumsvocals';
const doc = readFileSync('docs/knowledge/DJ-RULES.md', 'utf8');
describe('drum and vocal knowledge', () => {
    it('sources in doc, notes filled', () => { expect(doc).toContain(DRUMS_SOURCE); expect(doc).toContain(VOCAL_SOURCE); for (const n of [...DRUM_NOTES, ...VOCAL_NOTES]) { expect(n.fromPage.length).toBeGreaterThan(20); expect(n.useHere.length).toBeGreaterThan(20); } });
    it('vocal bands ordered and non-overlapping except box/body edge', () => { for (let i = 1; i < VOCAL_BANDS.length; i++) expect(VOCAL_BANDS[i].lo).toBeGreaterThanOrEqual(VOCAL_BANDS[i - 1].hi); expect(KICK_BODY_HZ).toEqual([60, 80]); });
    it('boost wide cut narrow', () => { expect(qPolicyOk(0.7, 2)).toBe(true); expect(qPolicyOk(3, 1)).toBe(false); });
    it('SYNTHETIC: presence share of a 3 kHz vs a 100 Hz line', () => { const s = new Float32Array(1000); s[300] = 1; expect(presenceShare(s, 10)).toBe(1); const k = new Float32Array(1000); k[10] = 1; expect(presenceShare(k, 10)).toBe(0); });
});
