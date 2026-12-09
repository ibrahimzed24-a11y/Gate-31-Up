import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { hqFallbackNotice, HQ_FALLBACK_TEXT } from '../../src/engine/enginenotice';

// P3: a degraded engine must not be silent. These pin when the notice appears, what it says, and that hiding it
// lasts only for the session.
describe('HQ fallback notice', () => {
    it('says nothing while the engine is still loading or when it loaded', () => {
        expect(hqFallbackNotice('pending', false)).toBe(null);
        expect(hqFallbackNotice('ok', false)).toBe(null);
    });

    it('names the fallback and what it costs when the engine failed', () => {
        const n = hqFallbackNotice('failed', false);
        expect(n).toBe(HQ_FALLBACK_TEXT);
        expect(n).toContain('quarter tone');
        expect(n).toContain('simple shifter');
        expect(n).not.toMatch(/Signalsmith|worklet|WASM/);
    });

    it('comes back after the session is over, not before', () => {
        expect(hqFallbackNotice('failed', true)).toBe(null);
        expect(hqFallbackNotice('failed', false)).toBe(HQ_FALLBACK_TEXT);
    });

    it('the deck renders it from this helper, and the hide is not persisted', () => {
        const app = readFileSync('src/components/App.tsx', 'utf8');
        expect(app).toContain('hqFallbackNotice(engine.stretchState');
        expect(app).toContain('data-hq-fallback');
        expect(app).toContain('let hqHidden = false');
        expect(app).not.toContain("localStorage.setItem('gate31.hq");
    });
});
