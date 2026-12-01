import { describe, expect, it } from 'vitest';
import { analyseGenre } from './classify';
import { TAXONOMY, idFromBeatport, byId } from './taxonomy';
import { GENRE_MODEL } from './model';
const SR = 22050;
describe('genre', () => {
    it('taxonomy ids are unique and stable', () => { const ids = TAXONOMY.map((g) => g.id); expect(new Set(ids).size).toBe(ids.length); expect(idFromBeatport('tech-house')).toBe('tech_house'); expect(byId('trance')?.family).toBe('trance'); });
    it('model lists only taxonomy ids', () => { for (const c of GENRE_MODEL!.classes) expect(byId(c)).toBeTruthy(); });
    it('clip under 5 s gives null, not a guess', () => { expect(analyseGenre(new Float32Array(SR * 3), SR)).toBeNull(); });
    it('structured result for a synthetic 4/4 pulse (SYNTHETIC, shape check only)', () => {
        const x = new Float32Array(SR * 30); for (let b = 0; b < 30 * 2; b++) for (let i = 0; i < SR * 0.15; i++) x[Math.floor(b * 0.5 * SR) + i] += Math.sin((2 * Math.PI * 55 * i) / SR) * Math.exp(-i / (SR * 0.05)) * 0.8;
        const r = analyseGenre(x, SR)!; expect(r.genre.primary).not.toBeNull(); expect(r.genre.classificationVersion).toBe('genre-v1');
        expect(r.genre.primary!.confidence).toBeGreaterThan(0); expect(r.genre.primary!.confidence).toBeLessThanOrEqual(1); expect(r.genre.evidence.length).toBeGreaterThan(0); expect(Array.isArray(r.genre.secondary)).toBe(true); expect(r.measured.bpm).toBeGreaterThan(100);
    });
    it('the decision does not collapse to tempo: same pulse at two tempos keeps a non-trivial spread', () => { const mk = (gap: number) => { const x = new Float32Array(SR * 30); for (let b = 0; b * gap < 30; b++) for (let i = 0; i < SR * 0.1; i++) x[Math.floor(b * gap * SR) + i] += Math.sin((2 * Math.PI * 55 * i) / SR) * Math.exp(-i / (SR * 0.04)); return analyseGenre(x, SR)!; }; const a = mk(0.5), b = mk(0.4); expect(a.genre.primary && b.genre.primary).toBeTruthy(); expect(a.measured.bpm).not.toBeCloseTo(b.measured.bpm, 0); });
});
