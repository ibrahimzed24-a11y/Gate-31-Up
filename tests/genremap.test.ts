import { describe, it, expect } from 'vitest';
import { genreKindFactor, GENRE_MAP, settingsFor } from '../src/engine/genremap';
import { FAMILIES } from '../src/engine/genre';
const g = (name: string, confidence = 1) => ({ name, confidence, source: 'tag' as const });
describe('genre map', () => {
    it('has settings for every family and every kind', () => { for (const f of FAMILIES) { const s = GENRE_MAP[f]; expect(Object.keys(s.kinds).sort()).toEqual(['breakdown-drop', 'cue-cut', 'energy-swap', 'main-main', 'mashup', 'outro-intro']); expect(s.maxBars).toBeGreaterThan(0); } });
    it('is neutral without a genre', () => { expect(genreKindFactor('cue-cut', 16, undefined).factor).toBe(1); expect(genreKindFactor('cue-cut', 16, g('Gospel')).factor).toBe(1); });
    it('prefers cuts for hip-hop, drops for trance, and stays a soft weight', () => {
        expect(genreKindFactor('cue-cut', 4, g('Hip-Hop')).factor).toBeGreaterThan(1);
        expect(genreKindFactor('breakdown-drop', 16, g('Trance')).factor).toBeGreaterThan(1);
        for (const f of FAMILIES) for (const k of Object.keys(GENRE_MAP[f].kinds) as never[]) { const x = genreKindFactor(k, 64, g(f)).factor; expect(x).toBeGreaterThan(0.6); expect(x).toBeLessThan(1.2); }
    });
    it('low confidence pulls toward neutral', () => { expect(genreKindFactor('cue-cut', 4, g('Hip-Hop', 0.3)).factor).toBeLessThan(genreKindFactor('cue-cut', 4, g('Hip-Hop', 1)).factor); });
    it('settings read through to the map', () => { expect(settingsFor('house').effects.length).toBeGreaterThan(0); });
});
