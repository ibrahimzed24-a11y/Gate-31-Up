import { describe, it, expect } from 'vitest';
import { sectionSpansFromMap, sectionAt, sectionSpans } from '../src/engine/sectionspan';
import type { TrackMap, Phrase, Section } from '../src/engine/position';

const map = (bars: number[], phrases: { bar: number; section: Section }[]): TrackMap => ({
    bars, energy: bars.map(() => 0.5), mid: null,
    phrases: phrases.map((p): Phrase => ({ bar: p.bar, sec: bars[p.bar] ?? 0, level: 0.5, section: p.section })),
    beatsPerBar: 4, sure: true,
});

describe('sectionSpansFromMap', () => {
    it('gives one block per labelled phrase, in seconds, in order', () => {
        const m = map([0, 2, 4, 6, 8], [{ bar: 0, section: 'intro' }, { bar: 1, section: 'build' }, { bar: 2, section: 'main' }, { bar: 3, section: 'outro' }]);
        expect(sectionSpansFromMap(m, 10)).toEqual([
            { start: 0, end: 2, section: 'intro', bar: 0 },
            { start: 2, end: 4, section: 'build', bar: 1 },
            { start: 4, end: 6, section: 'main', bar: 2 },
            { start: 6, end: 10, section: 'outro', bar: 3 },
        ]);
    });
    it('merges consecutive phrases that carry the same label, so a 16-bar drop is one drop', () => {
        const m = map([0, 2, 4, 6], [{ bar: 0, section: 'main' }, { bar: 1, section: 'drop' }, { bar: 2, section: 'drop' }]);
        const spans = sectionSpansFromMap(m, 8);
        expect(spans.map((s) => [s.start, s.end, s.section])).toEqual([[0, 2, 'main'], [2, 8, 'drop']]);
    });
    it('shows nothing when the track has no map, rather than inventing blocks', () => {
        expect(sectionSpansFromMap(null, 300)).toEqual([]);
        expect(sectionSpansFromMap(undefined, 300)).toEqual([]);
        expect(sectionSpansFromMap(map([], []), 300)).toEqual([]);
        expect(sectionSpansFromMap(map([0, 2], []), 300)).toEqual([]);
        expect(sectionSpans(null)).toEqual([]);
    });
    it('drops a phrase whose bar has no measured start and lets the block before it run to the next measured one', () => {
        const m = map([0, 2, 4], [{ bar: 0, section: 'intro' }, { bar: 99, section: 'drop' }, { bar: 2, section: 'outro' }]);
        expect(sectionSpansFromMap(m, 9).map((s) => [s.start, s.end, s.section])).toEqual([[0, 4, 'intro'], [4, 9, 'outro']]);
    });
    it('never runs past the end of the track and never goes backwards', () => {
        const m = map([0, 5, 10, 15], [{ bar: 0, section: 'intro' }, { bar: 1, section: 'main' }, { bar: 2, section: 'outro' }]);
        const spans = sectionSpansFromMap(m, 12);
        expect(spans[spans.length - 1].end).toBe(12);
        for (let i = 1; i < spans.length; i++) expect(spans[i].start).toBeGreaterThanOrEqual(spans[i - 1].end);
    });
    it('handles a one-phrase map as a single block from its bar to the end', () => {
        expect(sectionSpansFromMap(map([0, 2, 4], [{ bar: 1, section: 'main' }]), 20)).toEqual([{ start: 2, end: 20, section: 'main', bar: 1 }]);
    });
});

describe('sectionAt', () => {
    const spans = [{ start: 0, end: 2, section: 'intro' as Section, bar: 0 }, { start: 2, end: 6, section: 'drop' as Section, bar: 1 }];
    it('finds the block under a time, half open at the end', () => {
        expect(sectionAt(spans, 0)?.section).toBe('intro');
        expect(sectionAt(spans, 1.99)?.section).toBe('intro');
        expect(sectionAt(spans, 2)?.section).toBe('drop');
        expect(sectionAt(spans, 5.99)?.section).toBe('drop');
    });
    it('returns null outside every block', () => {
        expect(sectionAt(spans, 6)).toBeNull();
        expect(sectionAt(spans, -1)).toBeNull();
        expect(sectionAt([], 1)).toBeNull();
    });
});

describe('sectionSpans on a real track shape', () => {
    it('maps a constant-grid track and caches the result per track object', () => {
        const hi = new Float32Array(6000); for (let i = 0; i < hi.length; i++) hi[i] = 0.1 + 0.05 * Math.sin(i / 50);
        const m = { id: 't', name: 'x', duration: 60, bpm: 128, firstBeat: 0, key: '8A', camelot: '8A', bpmConf: 0.9, hi } as never;
        const a = sectionSpans(m), b = sectionSpans(m);
        expect(a.length).toBeGreaterThan(0);
        expect(b).toBe(a);
        for (const s of a) { expect(s.start).toBeGreaterThanOrEqual(0); expect(s.end).toBeLessThanOrEqual(60); expect(s.end).toBeGreaterThan(s.start); }
    });
});
