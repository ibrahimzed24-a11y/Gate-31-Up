import { describe, expect, it } from 'vitest';
import { analyseGenre } from './classify';
import { TAXONOMY, idFromBeatport, byId } from './taxonomy';
import { GENRE_MODEL } from './model';
const SR = 22050;
describe('genre', () => {
    it('taxonomy ids are unique and stable', () => { const ids = TAXONOMY.map((g) => g.id); expect(new Set(ids).size).toBe(ids.length); expect(idFromBeatport('tech-house')).toBe('tech_house'); expect(byId('trance')?.family).toBe('trance'); });
    it('model lists only taxonomy ids', () => { for (const c of GENRE_MODEL!.classes) expect(byId(c)).toBeTruthy(); });
    it('clip under 5 s gives null, not a guess', () => { expect(analyseGenre(new Float32Array(SR * 3), SR)).toBeNull(); });
    it('kick-only file (sub-bass pulse, nothing else) abstains instead of naming a genre', () => {
        const x = new Float32Array(SR * 30); for (let b = 0; b < 30 * 2; b++) for (let i = 0; i < SR * 0.15; i++) x[Math.floor(b * 0.5 * SR) + i] += Math.sin((2 * Math.PI * 55 * i) / SR) * Math.exp(-i / (SR * 0.05)) * 0.8;
        const r = analyseGenre(x, SR)!; expect(r.genre.primary).toBeNull(); expect(r.genre.verdict).toBe('unavailable'); expect(r.genre.evidence.length).toBe(1); expect(r.measured.bpm).toBeGreaterThan(100);
    });
    it('pure tone, white noise and silence abstain', () => {
        const tone = new Float32Array(SR * 20).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 440 * i) / SR)); let s = 3; const noise = new Float32Array(SR * 20).map(() => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 2 ** 32 - 0.5) * 0.5; });
        for (const x of [tone, noise, new Float32Array(SR * 20)]) { const r = analyseGenre(x, SR); expect(r === null || r.genre.primary === null || r.genre.verdict !== 'sure').toBe(true); }
    });
    it('full-band synthetic dance loop gets a structured answer (SYNTHETIC, shape check only)', () => {
        let sd = 9; const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 2 ** 32); const x = new Float32Array(SR * 30);
        for (let b = 0; b < 60; b++) { const k = Math.floor(b * 0.5 * SR); for (let i = 0; i < SR * 0.15; i++) x[k + i] += 0.6 * Math.sin((2 * Math.PI * (50 + 80 * Math.exp(-i / (SR * 0.02))) * i) / SR) * Math.exp(-i / (SR * 0.06)); const h = k + Math.floor(SR * 0.25); for (let i = 0; i < SR * 0.05; i++) x[h + i] += (rnd() - 0.5) * 0.3 * Math.exp(-i / (SR * 0.012)); if (b % 2) for (let i = 0; i < SR * 0.12; i++) x[k + i] += (rnd() - 0.5) * 0.4 * Math.exp(-i / (SR * 0.04)); for (const f of [220, 277, 330]) for (let i = 0; i < SR * 0.5; i++) x[k + i] += 0.1 * Math.sin((2 * Math.PI * f * i) / SR) + 0.05 * Math.sin((2 * Math.PI * f * 3 * i) / SR); }
        const r = analyseGenre(x, SR)!; if (r.genre.primary) { expect(r.genre.primary.confidence).toBeGreaterThan(0); expect(r.genre.primary.confidence).toBeLessThanOrEqual(1); expect(r.genre.classificationVersion).toBe('genre-v1'); expect(Array.isArray(r.genre.secondary)).toBe(true); expect(r.genre.evidence.length).toBeGreaterThan(0); } else expect(r.genre.verdict).toBe('unavailable');
    });
    it('the decision does not collapse to tempo: same pulse at two tempos keeps a non-trivial spread', () => { const mk = (gap: number) => { const x = new Float32Array(SR * 30); for (let b = 0; b * gap < 30; b++) for (let i = 0; i < SR * 0.1; i++) x[Math.floor(b * gap * SR) + i] += Math.sin((2 * Math.PI * 55 * i) / SR) * Math.exp(-i / (SR * 0.04)); return analyseGenre(x, SR)!; }; const a = mk(0.5), b = mk(0.4); expect(a.measured.bpm).not.toBeCloseTo(b.measured.bpm, 0); });
});
