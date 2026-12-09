import { describe, it, expect } from 'vitest';
import { GENRE_SHOW_MIN_CONFIDENCE, shownGenre, genreFromTag } from '../src/engine/genre';

// The display gate: a weak audio estimate is shown as nothing, never as a guess.
describe('shownGenre', () => {
    it('hides an audio estimate below the threshold', () => {
        expect(shownGenre({ name: 'techno', confidence: 0.64, source: 'audio' })).toBeUndefined();
        expect(shownGenre({ name: 'techno', confidence: 0.2, source: 'audio' })).toBeUndefined();
    });
    it('shows an audio estimate at or above the threshold', () => {
        expect(shownGenre({ name: 'techno', confidence: GENRE_SHOW_MIN_CONFIDENCE, source: 'audio' })?.name).toBe('techno');
        expect(shownGenre({ name: 'house', confidence: 0.91, source: 'audio' })?.name).toBe('house');
    });
    it('always shows a genre that came from the file tag', () => {
        const g = genreFromTag('Deep House');
        expect(g && shownGenre(g)?.name).toBe('Deep House');
    });
    it('hides nothing that is missing', () => {
        expect(shownGenre(undefined)).toBeUndefined();
        expect(shownGenre(null)).toBeUndefined();
        expect(shownGenre({ name: '', confidence: 1, source: 'audio' })).toBeUndefined();
    });
});
