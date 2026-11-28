import { describe, it, expect } from 'vitest';
import { pluginLeaves } from '../src/engine/livepl';

describe('which plugins hold their end state', () => {
    it('hand-fired plugins release the deck afterwards', () => {
        for (const p of ['filterSweep', 'bassSwap', 'echoOut', 'reverbWash', 'tapeStop', 'beatRepeat']) expect(pluginLeaves(p, null)).toBe(false);
    });
    it('the armed transition keeps the leaving deck out, except Beat Repeat', () => {
        expect(pluginLeaves('bassSwap', 0)).toBe(true);
        expect(pluginLeaves('filterSweep', 1)).toBe(true);
        expect(pluginLeaves('beatRepeat', 0)).toBe(false);
    });
});
