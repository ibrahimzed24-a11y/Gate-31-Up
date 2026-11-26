import { describe, it, expect } from 'vitest';
import { autoCuePoints } from '../src/engine/autocue';
import type { TrackMeta } from '../src/engine/engine';
import type { BeatGrid } from '../src/engine/beatgrid';

const meta = (over: Partial<TrackMeta>): TrackMeta => ({
    id: 't1', name: 't', duration: 120, bpm: 120, firstBeat: 0.5, key: 'A minor', camelot: '8A', bpmConf: 0.8,
    hi: new Float32Array(12000).fill(0.3), ...over,
} as TrackMeta);

const grid = (bpm: number, firstBeat: number, seconds: number, confidence: number): BeatGrid => {
    const bl = 60 / bpm, n = Math.floor((seconds - firstBeat) / bl);
    return {
        analysis_version: 'beatgrid-v1', duration_seconds: seconds, sample_rate: 22050,
        tempo: { global_bpm: bpm, candidates_bpm: [bpm], variable: false },
        meter: { numerator: 4, denominator: 4, downbeat_confidence: 0.9 },
        beat_events: Array.from({ length: n }, (_, i) => ({ time_seconds: firstBeat + i * bl, source_sample: Math.round((firstBeat + i * bl) * 22050), beat_index: i, bar_index: Math.floor(i / 4), beat_in_bar: (i % 4) + 1, confidence, source: 'algorithm' as const })),
        tempo_segments: [], overall_confidence: confidence, low_confidence_reasons: [], user_corrections: [],
    };
};

describe('autoCuePoints', () => {
    it('detects a real section boundary from a measured energy step', () => {
        const m = meta({ grid: grid(120, 0.5, 120, 0.9) });
        // loud first half, quiet second half starting at bar 16 (t = 0.5 + 64 * 0.5 = 32.5s)
        m.hi.fill(0.6, 0, 3250); m.hi.fill(0.1, 3250);
        const r = autoCuePoints(m);
        expect(r).not.toBeNull();
        expect(r!.how).toBe('sections');
        expect(r!.points[0]).toBeCloseTo(0.5, 3); // first downbeat
        expect(r!.points[1]).toBeCloseTo(32.5, 1); // the bar where the energy actually steps
        expect(r!.points.length).toBeLessThanOrEqual(4);
    });
    it('falls back to every 16 beats on the measured grid when energy is flat', () => {
        const m = meta({ grid: grid(120, 0.5, 120, 0.9) }); // flat hi
        const r = autoCuePoints(m);
        expect(r!.how).toBe('grid16');
        expect(r!.points).toEqual([0.5, 8.5, 16.5, 24.5].map((v) => expect.closeTo(v, 3)));
    });
    it('uses the constant grid when only BPM is trusted (no beat grid yet)', () => {
        const r = autoCuePoints(meta({})); // bpm 120, firstBeat 0.5, bpmConf 0.8
        expect(r!.how).toBe('grid16');
        expect(r!.points[0]).toBeCloseTo(0.5, 3);
        expect(r!.points[1]).toBeCloseTo(8.5, 3);
    });
    it('refuses to guess when neither grid nor BPM is confident', () => {
        expect(autoCuePoints(meta({ bpmConf: 0.2 }))).toBeNull();
        expect(autoCuePoints(meta({ grid: grid(120, 0.5, 120, 0.4), bpmConf: 0.2 }))).toBeNull();
    });
    it('never returns more than 4 points, inside the track', () => {
        const m = meta({ grid: grid(140, 0.2, 60, 0.95) });
        const r = autoCuePoints(m);
        expect(r!.points.length).toBeLessThanOrEqual(4);
        for (const p of r!.points) { expect(p).toBeGreaterThanOrEqual(0); expect(p).toBeLessThan(60); }
    });
});
