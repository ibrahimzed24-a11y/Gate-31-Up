import { describe, it, expect } from 'vitest';
import { barOneHint } from '../src/engine/barhint';
import type { BeatGrid } from '../src/engine/beatgrid';

const g = (downbeat: number, beats = 3): BeatGrid => ({
    analysis_version: 'test', duration_seconds: 100, sample_rate: 22050,
    tempo: { global_bpm: 124, candidates_bpm: [124], variable: false },
    meter: { numerator: 4, denominator: 4, downbeat_confidence: downbeat },
    beat_events: Array.from({ length: beats }, (_, i) => ({ time_seconds: i * 0.48, source_sample: 0, beat_index: i, bar_index: 0, beat_in_bar: i % 4, confidence: 1, source: 'algorithm' as const })),
    tempo_segments: [], overall_confidence: 0.8, low_confidence_reasons: [], user_corrections: [],
});

describe('bar 1 hint (the one-tap fix for an ambiguous bar line)', () => {
    it('an ambiguous bar 1 says so, with its confidence, and names the Bar +1 button', () => {
        const t = barOneHint(g(0.08));
        expect(t).toContain('Bar +1'); expect(t).toContain('8%');
    });
    it('a sure downbeat shows nothing', () => expect(barOneHint(g(0.6))).toBeNull());
    it('the threshold itself counts as sure', () => expect(barOneHint(g(0.3))).toBeNull());
    it('no grid yet: nothing to say', () => expect(barOneHint(undefined)).toBeNull());
    it('a grid with no beats says nothing (nothing to correct)', () => expect(barOneHint(g(0.05, 0))).toBeNull());
    it('a missing confidence field is treated as unsure, not as sure', () => {
        const x = g(0.08) as BeatGrid; (x.meter as { downbeat_confidence?: number }).downbeat_confidence = undefined as unknown as number;
        expect(barOneHint(x)).toContain('Bar +1');
    });
});
