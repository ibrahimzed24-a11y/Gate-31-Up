import { describe, it, expect } from 'vitest';
import { genreKey, genreLabel } from '../src/components/GenreChip';
describe('genre filter key', () => {
    it('groups sub-genres into their family, falls back to the name', () => {
        expect(genreKey({ name: 'Deep House', confidence: 0.6, source: 'tag' })).toBe('house');
        expect(genreKey({ name: 'Tech House', confidence: 0.6, source: 'audio' })).toBe(genreKey({ name: 'House', confidence: 0.9, source: 'tag' }));
        expect(genreKey({ name: 'Ambient', confidence: 0.5, source: 'tag' })).toBe('ambient');
        expect(genreKey(undefined)).toBeNull();
    });
    it('labels read naturally', () => { expect(genreLabel('drum and bass')).toBe('Drum And Bass'); expect(genreLabel('house')).toBe('House'); });
});
