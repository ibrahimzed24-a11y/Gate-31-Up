import { describe, it, expect, beforeEach } from 'vitest';
import { autoChainOn, setAutoChain } from '../src/engine/chains';

describe('auto ready-made switch', () => {
    beforeEach(() => { (globalThis as any).localStorage = (() => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; })(); });
    it('is on by default', () => { expect(autoChainOn()).toBe(true); });
    it('can be turned off and on', () => { setAutoChain(false); expect(autoChainOn()).toBe(false); setAutoChain(true); expect(autoChainOn()).toBe(true); });
});
