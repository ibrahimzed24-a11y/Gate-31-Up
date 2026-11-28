import { describe, it, expect } from 'vitest';
import { vocalOutLabel, bassLabel } from '../src/components/VocalOutSwitch';
import type { TrackGrid } from '../src/engine/vocalout';
const g = (present: boolean | null, regions: [number, number][] | null = null): TrackGrid => ({ bpm: 120, firstBeat: 0, vocal: { present, confidence: 0.4, regions } });
const sp = { startBeatA: 0, lengthBeats: 32, slideBeats: 0, bInBeat: 0 };
describe('vocal out label', () => {
    it('auto is on only when both tracks are estimated vocal, and says why', () => {
        expect(vocalOutLabel({ ...sp, vocalOut: 'auto' }, g(true), g(true))).toBe('auto: on, both tracks sing here');
        expect(vocalOutLabel({ ...sp, vocalOut: 'auto' }, g(true), g(null))).toBe('auto: off, not sure, left alone');
        expect(vocalOutLabel({ ...sp }, undefined, undefined)).toBe('auto: off, not sure, left alone');
    });
    it('says the mix sits in a gap when the two vocal maps never overlap', () => {
        // 120 bpm: 32 beats = 16 s. A sings 0-5 s, B sings from 40 s: no overlap
        expect(vocalOutLabel({ ...sp }, g(true, [[0, 5]]), g(true, [[40, 60]]))).toBe('auto: off, the mix sits in a gap, nothing to remove');
    });
    it('forced modes read as the mode', () => { expect(vocalOutLabel({ ...sp, vocalOut: 'on' }, g(null), g(null))).toBe('on'); expect(vocalOutLabel({ ...sp, vocalOut: 'off' }, g(true), g(true))).toBe('off'); });
});
describe('bass label', () => {
    it('auto goes gradual when a vocal leans on the outgoing bass', () => {
        expect(bassLabel({ ...sp }, g(true, [[2, 10]]))).toContain('gradual');
        expect(bassLabel({ ...sp }, g(null))).toBe('auto: one step');
        expect(bassLabel({ ...sp, gradualBass: 'off' }, g(true, [[2, 10]]))).toBe('one step');
    });
});
