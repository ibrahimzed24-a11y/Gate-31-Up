import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { biquadDb, FLAT_Q, EQ_DESIGNS, EQ_SOURCES, RESONANCE_CAP_DB, BASS_SHELF_HZ, EQ_PHASE } from '../src/knowledge/eqmoves';
// the filter maths here is the standard biquad response (RBJ cookbook), checked against the facts the sources state
describe('EQ moves (sources: Sonarworks S1 to S3)', () => {
    it('a flat pass filter is -3 dB at the cut-off and has no bump (S1: corner = -3 dB point, flat = no resonance)', () => {
        for (const t of ['highpass', 'lowpass'] as const) {
            expect(biquadDb(t, 1000, FLAT_Q, 0, 1000)).toBeCloseTo(-3.01, 1);
            for (const f of [50, 200, 500, 800, 1200, 3000, 10000]) expect(biquadDb(t, 1000, FLAT_Q, 0, f)).toBeLessThanOrEqual(0.01);
        }
    });
    it('one biquad is 12 dB/octave, two in a row 24 dB/octave (S1 slopes)', () => {
        const a = biquadDb('highpass', 1000, FLAT_Q, 0, 125), b = biquadDb('highpass', 1000, FLAT_Q, 0, 62.5);
        expect(b - a).toBeCloseTo(-12, 0); expect((b - a) * 2).toBeCloseTo(-24, 0);
    });
    it('a resonant pass filter peaks at the cut-off (S1) and the lowpass cascade stays under the cap (draft)', () => {
        expect(biquadDb('lowpass', 1000, 3, 0, 1000)).toBeGreaterThan(8);
        // the Filter Sweep amount knob at full: first stage Q = FLAT_Q + 0.5 dB-ish steps, second stage flat
        const peak = Math.max(...Array.from({ length: 200 }, (_, i) => biquadDb('lowpass', 1000, FLAT_Q + 0.5, 0, 500 + i * 5) + biquadDb('lowpass', 1000, FLAT_Q, 0, 500 + i * 5)));
        expect(peak).toBeLessThanOrEqual(RESONANCE_CAP_DB);
    });
    it('the bass swap shelf cuts the lows and leaves the highs alone (S1 shelf)', () => {
        expect(biquadDb('lowshelf', BASS_SHELF_HZ, FLAT_Q, -20, 30)).toBeLessThan(-18);
        expect(Math.abs(biquadDb('lowshelf', BASS_SHELF_HZ, FLAT_Q, -20, 8000))).toBeLessThan(0.5);
    });
    it('the transition code really uses these designs', () => {
        const pb = readFileSync('src/engine/pluginbus.ts', 'utf8'), ar = readFileSync('src/engine/arranger.ts', 'utf8');
        expect(pb).toContain('knowledge/eqmoves'); expect(ar).toContain('knowledge/eqmoves');
        expect(pb).not.toMatch(/highpass'; f2?\.Q\.value = 0\.7/); expect(pb).toContain('BASS_SHELF_HZ'); expect(ar).toMatch(/hp\.Q\.value = FLAT_Q/);
        expect(EQ_DESIGNS.filterSweepHigh.stages).toBe(2); expect(EQ_DESIGNS.entranceHighpass.q).toBe(FLAT_Q);
    });
    it('blends use minimum-phase EQ only and every design says what is from a source and what is a draft', () => {
        expect(EQ_PHASE).toBe('minimum'); for (const d of Object.values(EQ_DESIGNS)) { expect(d.from).toMatch(/\[S[123]\]/); expect(d.draft.length).toBeGreaterThan(10); }
        for (const u of Object.values(EQ_SOURCES)) expect(u).toContain('sonarworks.com/blog/learn/');
    });
});
