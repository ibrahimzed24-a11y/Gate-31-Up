import { describe, it, expect } from 'vitest';
import { genreKey, genreLabel } from '../src/components/GenreChip';
describe('genre filter key', () => {
    it('groups sub-genres into their family, falls back to the name', () => {
        expect(genreKey({ name: 'Deep House', confidence: 0.9, source: 'tag' })).toBe('house');
        expect(genreKey({ name: 'Tech House', confidence: 0.7, source: 'audio' })).toBe(genreKey({ name: 'House', confidence: 0.9, source: 'tag' }));
        expect(genreKey({ name: 'Ambient', confidence: 0.9, source: 'tag' })).toBe('ambient');
        expect(genreKey(undefined)).toBeNull();
    });
    it('a weak audio estimate gets no filter key, so it is never offered as a genre', () => {
        expect(genreKey({ name: 'Tech House', confidence: 0.64, source: 'audio' })).toBeNull();
    });
    it('labels read naturally', () => { expect(genreLabel('drum and bass')).toBe('Drum And Bass'); expect(genreLabel('house')).toBe('House'); });
});
