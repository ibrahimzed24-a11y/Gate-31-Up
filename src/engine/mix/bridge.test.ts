import { describe, it, expect } from 'vitest';
import { bridgeSpans, MAX_BRIDGE_GAP_BEATS } from './sync';
describe('drumless gap bridging (SYNTHETIC numbers)', () => {
    it('bridges a 4 s gap at 127 BPM, keeps a 20 s break as a split', () => {
        const r = bridgeSpans([{ from: 1, to: 114 }, { from: 118, to: 163 }, { from: 183, to: 200 }], 127);
        expect(r).toEqual([{ from: 1, to: 163 }, { from: 183, to: 200 }]);
    });
    it('limit is 16 beats', () => { expect(MAX_BRIDGE_GAP_BEATS).toBe(16); expect(bridgeSpans([{ from: 0, to: 10 }, { from: 10 + 16 * 60 / 120 + 0.01, to: 30 }], 120).length).toBe(2); expect(bridgeSpans([{ from: 0, to: 10 }, { from: 10 + 16 * 60 / 120, to: 30 }], 120).length).toBe(1); });
});
