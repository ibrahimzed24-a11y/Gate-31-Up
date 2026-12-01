import { describe, it, expect } from 'vitest';
import { buildAnalysisObject, generateAnalysisReport, ANALYSIS_OBJECT_VERSION } from '../src/engine/core/analysisobject';
const m: any = { id: 'x', name: 'SYNTHETIC', duration: 10, bpm: 120, firstBeat: 0, key: 'A', camelot: '8B', bpmConf: 0.9, hi: new Float32Array(10) };
describe('analysis object (SYNTHETIC meta)', () => {
    it('is versioned, JSON-safe and marks missing parts with a reason, never invents them', () => {
        const o = buildAnalysisObject(m); expect(o.version).toBe(ANALYSIS_OBJECT_VERSION);
        expect(JSON.parse(JSON.stringify(o)).trackId).toBe('x');
        expect(o.beatgrid.value).toBeNull(); expect(o.beatgrid.reason).toBeTruthy(); expect(o.genre.value).toBeNull(); expect(o.tempo.value!.bpm).toBe(120);
    });
    it('beats are stored as sample positions', () => {
        const g: any = { tempo: { global_bpm: 120, variable: false, candidates_bpm: [120] }, tempo_segments: [], meter: { numerator: 4, denominator: 4, downbeat_confidence: 0.1 }, beat_events: [0, 0.5, 1].map((t, i) => ({ time_seconds: t, beat_in_bar: i + 1 })), overall_confidence: 0.8, user_corrections: [], low_confidence_reasons: [] };
        const o = buildAnalysisObject({ ...m, grid: g }, 48000); expect(o.beatgrid.value!.beatsSamples).toEqual([0, 24000, 48000]); expect(o.beatgrid.value!.downbeatSamples).toEqual([0]);
        expect(o.notes.length).toBe(1); expect(generateAnalysisReport(o)).toContain('3 beats');
    });
    it('report says NOT AVAILABLE for missing parts', () => { expect(generateAnalysisReport(buildAnalysisObject(m))).toContain('NOT AVAILABLE'); });
});
