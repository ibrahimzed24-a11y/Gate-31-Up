import { describe, it, expect } from 'vitest';
import { shiftHalfBeat, halfBeatLabel, HALF_BEAT } from '../src/engine/halfbeat';
import { timeline, type TransitionSpec } from '../src/engine/studio';
import type { TrackMeta } from '../src/engine/engine';

const spec = (bInBeat: number): TransitionSpec => ({
    id: 's', name: 'test', aTrackId: 'a', bTrackId: 'b', masterBpm: 128, startBeatA: 0, lengthBeats: 64, slideBeats: 0, bInBeat,
    curves: { eqLow: 0, eqMid: 0, eqHigh: 0, filter: 0, volume: 0 } as unknown as TransitionSpec['curves'],
} as TransitionSpec);
const meta = (bpm: number): TrackMeta => ({ id: 'x', name: 'x', duration: 300, bpm, firstBeat: 0.4, key: '', camelot: '', bpmConf: 1, hi: new Float32Array(0) });

describe('one-tap half-beat shift for an unverified join', () => {
    it('moves B by half a beat either way and leaves everything else alone', () => {
        const s = spec(8);
        expect(shiftHalfBeat(s, 1).bInBeat).toBe(8.5);
        expect(shiftHalfBeat(s, -1).bInBeat).toBe(7.5);
        expect(shiftHalfBeat(s, 1).startBeatA).toBe(s.startBeatA);
        expect(shiftHalfBeat(s, 1).lengthBeats).toBe(s.lengthBeats);
    });
    it('the two directions undo each other', () => {
        const s = spec(8);
        expect(shiftHalfBeat(shiftHalfBeat(s, 1), -1).bInBeat).toBe(s.bInBeat);
    });
    it('a missing bInBeat is treated as 0, not NaN', () => {
        const s = spec(0); (s as { bInBeat?: number }).bInBeat = undefined as unknown as number;
        expect(shiftHalfBeat(s, 1).bInBeat).toBe(HALF_BEAT);
    });
    it('on the real timeline it moves B by exactly half a beat of B (128 BPM master, 124 BPM track)', () => {
        const a = meta(124), b = meta(124);
        const t0 = timeline(spec(8), a, b), t1 = timeline(shiftHalfBeat(spec(8), 1), a, b);
        expect(Math.abs((t1.tBin - t0.tBin) - 0.5 * 60 / 124)).toBeLessThan(1e-9);
    });
    it('the labels say what the buttons do', () => {
        expect(halfBeatLabel(1)).toContain('+½'); expect(halfBeatLabel(-1)).toContain('−½');
    });
});
