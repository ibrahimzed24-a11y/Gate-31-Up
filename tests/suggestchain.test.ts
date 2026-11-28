import { describe, it, expect } from 'vitest';
import { CHAINS, suggestChain } from '../src/engine/chains';

describe('ready-made chain suggestion (draft rule)', () => {
    it('every chain lists the genres it suits', () => { for (const c of CHAINS) expect(c.genres.length).toBeGreaterThan(0); });
    it('same family picks the chain made for it', () => {
        expect(suggestChain('House', 'Deep House')).toBe('progressive-16');
        expect(suggestChain('Drum and Bass', 'Drum & Bass')).toBe('quick-swap-8');
        expect(suggestChain('Hip-Hop', 'Hip Hop')).toBe('echo-exit-8');
    });
    it('different families get the clean echo exit', () => { expect(suggestChain('House', 'Hip-Hop')).toBe('echo-exit-8'); });
    it('unknown genre suggests nothing', () => { expect(suggestChain(undefined, 'House')).toBeNull(); expect(suggestChain('zzz', 'House')).toBeNull(); });
});
