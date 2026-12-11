import { describe, it, expect } from 'vitest';
import { buildAnalysisObject, generateAnalysisReport } from '../src/engine/core/analysisobject';
import { tempoSegments } from '../src/engine/beatgrid';

/** beats on a metronome at `bpm`, each with the given onset confidence */
const beatsAt = (bpm: number, n: number, conf = 1) => {
    const t: number[] = [], c: number[] = [];
    for (let i = 0; i < n; i++) { t.push(i * 60 / bpm); c.push(conf); }
    return { t, c };
};

const meta = (grid: any) => ({ id: 'sb', name: 'SOMEWHERE BETWEEN', duration: 297, bpm: 130.17, firstBeat: 0, key: 'F', camelot: '4A', bpmConf: 0.66, hi: new Float32Array(10), grid } as any);

/** a grid shaped like the one measured on "Somewhere Between": 629 beats, 107 ms of drift, a sparse intro */
const realishGrid = (confOf: (i: number) => number = (i) => (i < 12 ? 0.1 : 0.9)) => {
    const { t } = beatsAt(130.17, 629);
    return {
        analysis_version: 'beatgrid-v6', duration_seconds: 297, sample_rate: 22050,
        tempo: { global_bpm: 130.17, candidates_bpm: [129.6, 64.8], variable: true, max_drift_ms: 107 },
        meter: { numerator: 4, denominator: 4, downbeat_confidence: 0.15 },
        beat_events: t.map((x, i) => ({ time_seconds: Math.round(x * 1000) / 1000, source_sample: Math.round(x * 22050), beat_index: i, bar_index: Math.floor(i / 4), beat_in_bar: (i % 4) + 1, confidence: confOf(i), source: 'algorithm' })),
        tempo_segments: tempoSegments(t, t.map((_, i) => confOf(i))),
        overall_confidence: 0.66, low_confidence_reasons: [], user_corrections: [],
    };
};

describe('drift reaches the analysis object', () => {
    it('copies the measured drift instead of a hardcoded null', () => {
        const o = buildAnalysisObject(meta(realishGrid()), 22050);
        expect(o.beatgrid.value!.driftMs).toBe(107);
    });
    it('says it in the panel line', () => {
        const report = generateAnalysisReport(buildAnalysisObject(meta(realishGrid()), 22050));
        console.log(report.split('\n').slice(0, 3).join('\n'));
        expect(report).toContain('beats drift up to 107 ms from a constant tempo');
        expect(report).not.toContain('drift not measured');
    });
    it('stays null when the grid carries no drift measurement, so an old grid never shows a made-up number', () => {
        const g: any = realishGrid(); delete g.tempo.max_drift_ms;
        const o = buildAnalysisObject(meta(g), 22050);
        expect(o.beatgrid.value!.driftMs).toBeNull();
        expect(generateAnalysisReport(o)).not.toContain('beats drift up to');
    });
    it('reads the way the panel should on this file', () => {
        const report = generateAnalysisReport(buildAnalysisObject(meta(realishGrid()), 22050));
        expect(report).toContain('Tempo: 130.17 BPM, varies');
        expect(report).toContain('Beat grid: 629 beats, 158 bars, beats drift up to 107 ms from a constant tempo (confidence 0.66)');
    });
});

describe('tempo windows that cannot support a number', () => {
    it('leaves a confident window exactly as the old 16-beat ratio had it', () => {
        const { t, c } = beatsAt(130, 96);
        const s = tempoSegments(t, c);
        expect(s[0].start_seconds).toBe(t[0]);
        expect(s[0].end_seconds).toBe(t[16]);
        expect(s[0].start_bpm).toBe(Math.round(60 * 16 / (t[16] - t[0]) * 10) / 10);
        expect(s[0].confidence).toBe(1);
        expect(s.length).toBe(6);
    });
    it('widens a window whose beats are not on real onsets instead of reading a tempo off nothing', () => {
        const { t, c } = beatsAt(130, 96);
        for (let i = 0; i < 16; i++) c[i] = 0.1;          // sparse intro: tracker beats, no onsets under them
        const s = tempoSegments(t, c);
        expect(s[0].confidence).toBeGreaterThanOrEqual(0.5);
        expect(s[0].end_seconds).toBeGreaterThan(t[16]);   // wider than the plain 16 beats
        expect(s[0].end_seconds).toBe(t[32]);
        expect(s[0].start_bpm).toBe(130);
    });
    it('reports a window it still cannot support with its confidence, never as a plain number', () => {
        const { t, c } = beatsAt(130, 96);
        for (let i = 0; i < 64; i++) c[i] = 0.1;           // 64 beats with nothing under them, then a real groove
        const s = tempoSegments(t, c);
        expect(s[0].end_seconds).toBe(t[64]);              // widened as far as it goes
        expect(s[0].confidence).toBe(0);                   // and still no support: reported, not hidden
    });
    it('judges support against the track, not against an absolute number: a quiet track is not all sparse', () => {
        const { t, c } = beatsAt(130, 96, 0.12);           // every beat weak, but evenly so
        const s = tempoSegments(t, c);
        expect(s.every((x) => x.confidence === 1)).toBe(true);
    });
    it('never widens past 64 beats', () => {
        const { t, c } = beatsAt(130, 200, 0.9);
        for (let i = 0; i < 64; i++) c[i] = 0.05;           // 64 unsupported beats at the start, a real groove after
        const s = tempoSegments(t, c);
        expect(s[0].end_seconds).toBe(t[64]);
        expect(s[0].confidence).toBe(0);
    });
    it('says how many windows could not be measured when widening is not enough', () => {
        const g: any = realishGrid((i) => (i < 80 ? 0.05 : 0.9));   // a long stretch with nothing under the beats
        const report = generateAnalysisReport(buildAnalysisObject(meta(g), 22050));
        console.log(report.split('\n')[1]);
        expect(report).toMatch(/, \d+ of \d+ tempo windows too sparse to measure \(confidence/);
    });
    it('says nothing about sparse windows on this file, because widening the intro gives it supported beats', () => {
        const report = generateAnalysisReport(buildAnalysisObject(meta(realishGrid()), 22050));
        expect(report).not.toContain('too sparse to measure');
        expect(report).toContain('Tempo: 130.17 BPM, varies');
    });
});
