import { describe, it, expect } from 'vitest';
import { TAXONOMY, PARENTS, isKnownGenre, parentsOf, matchTag, folderFor, popularityRank } from './genretaxonomy';
describe('R24 chosic genre library', () => {
    it('has the 17 parents and 8282 tags read from the page', () => {
        expect(PARENTS.length).toBe(17);
        expect(Object.values(TAXONOMY).reduce((n, a) => n + a.length, 0)).toBe(8282);
        expect(PARENTS).toContain('Electronic');
    });
    it('knows house family tags under Electronic', () => {
        for (const g of ['house', 'deep house', 'tech house', 'melodic house', 'techno', 'downtempo', 'progressive house']) expect(parentsOf(g)).toContain('Electronic');
        expect(popularityRank('Electronic', 'electronic')).toBe(0);
    });
    it('matches file tags', () => {
        expect(isKnownGenre('Deep House')).toBe(true);
        expect(matchTag('Deep House')).toBe('deep house');
        expect(matchTag('Progressive House / Dance')).toBe('progressive house');
        expect(matchTag('zzzz not a genre')).toBeNull();
        expect(matchTag('')).toBeNull();
    });
    it('files into folders', () => {
        expect(folderFor('deep house')?.path).toBe('Electronic/deep house');
        expect(folderFor('house')?.parent).toBe('Electronic');
        expect(folderFor('nonsense')).toBeNull();
    });
});
