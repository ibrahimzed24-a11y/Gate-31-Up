import { describe, it, expect } from 'vitest';
import { barBeat, fmtBarBeat, fmtLength, lengthOptions, endBeat, beatsToSeconds } from '../src/engine/musical';
describe('musical time (guide sections 1 and 3)', () => {
    it('bars and beats, 4/4: beat 0 is bar 1 beat 1', () => {
        expect(barBeat(0)).toEqual({ bar: 1, beat: 1 }); expect(barBeat(3)).toEqual({ bar: 1, beat: 4 }); expect(barBeat(4)).toEqual({ bar: 2, beat: 1 }); expect(barBeat(33)).toEqual({ bar: 9, beat: 2 });
        expect(fmtBarBeat(36)).toBe('Bar 10 · Beat 1');
    });
    it('lengths use the guide table: 1/4 bar = 1 beat ... 32 bars = 128 beats', () => {
        expect([1, 2, 4, 8, 16, 32, 64, 128].map(fmtLength)).toEqual(['1/4 bar', '1/2 bar', '1 bar', '2 bars', '4 bars', '8 bars', '16 bars', '32 bars']);
        expect(fmtLength(6)).toBe('1 bar 2 beats'); expect(fmtLength(3)).toBe('3 beats');
    });
    it('the picker only offers lengths that fit and always keeps the current one', () => {
        expect(lengthOptions(8, 16).map((o) => o.beats)).toEqual([1, 2, 4, 8, 16]);
        expect(lengthOptions(6, 10).map((o) => o.beats)).toEqual([1, 2, 4, 6, 8]);
    });
    it('end = start + length; seconds = 60 / BPM x beats (128 BPM: 8 bars = 15 s, 1 bar = 1.875 s)', () => {
        expect(endBeat(4, 8)).toBe(12);
        expect(beatsToSeconds(32, 128)).toBeCloseTo(15, 9); expect(beatsToSeconds(4, 128)).toBeCloseTo(1.875, 9); expect(beatsToSeconds(1, 128)).toBeCloseTo(0.46875, 9);
    });
});
