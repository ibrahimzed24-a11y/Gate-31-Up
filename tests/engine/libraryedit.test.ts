import { describe, it, expect } from 'vitest';
import { Library, LibraryError } from '../../src/engine/library';
import { buildAnalysisObject } from '../../src/engine/core/analysisobject';
// SYNTHETIC grid: 120 BPM at 48 kHz = a beat every 24000 samples, 4/4.
const SR = 48000, mk = () => {
    const lib = new Library(); lib.add({ id: 't', file: { path: '/t', name: 't', sizeBytes: 1, mtimeMs: 1 }, audio: { sampleRate: SR, durationSamples: SR * 200, channels: 2 } });
    const g: any = { tempo: { global_bpm: 120, variable: false, candidates_bpm: [120] }, tempo_segments: [], meter: { numerator: 4, denominator: 4, downbeat_confidence: 0.9 }, beat_events: Array.from({ length: 200 }, (_, i) => ({ time_seconds: i * 0.5, beat_in_bar: (i % 4) + 1 })), overall_confidence: 0.9, user_corrections: [], low_confidence_reasons: [] };
    lib.setAnalysis('t', buildAnalysisObject({ id: 't', name: 't', duration: 200, bpm: 120, firstBeat: 0, key: 'A', camelot: '8A', bpmConf: 1, hi: new Float32Array(1), grid: g } as any, SR)); return lib;
};
describe('manual cue edits (SYNTHETIC grid)', () => {
    it('addCueAt fills beat and bar from the grid; spec example 256 beats = bar 65', () => {
        const lib = mk(), c = lib.addCueAt('t', 'drop', 'drop', 24000 * 256); expect([c.beatPosition, c.barPosition, c.meta.origin]).toEqual([256, 65, 'manual']);
        const d = lib.addCueAt('t', 'x', 'cue', 24000 * 8 + 1234, { snap: true }); expect(d.samplePosition).toBe(24000 * 8);
        expect(() => lib.addCueAt('t', 'drop', 'drop', 5)).toThrow(/exists/);
    });
    it('moveCue: exact sample, optional snap, becomes manual, confidence cleared, re-sorted, validated', () => {
        const lib = mk(); lib.addCueAt('t', 'a', 'cue', 100000); lib.addCueAt('t', 'b', 'cue', 200000);
        const m = lib.moveCue('t', 'a', 300017); expect(m.samplePosition).toBe(300017); expect(lib.get('t')!.cues.map((c) => c.cueId)).toEqual(['b', 'a']); expect(m.confidence).toBeNull();
        expect(lib.moveCue("t", "a", 290017, { snap: true }).samplePosition).toBe(288000); expect(() => lib.moveCue("t", "a", SR * 200)).toThrow(LibraryError); expect(() => lib.moveCue('t', 'zz', 5)).toThrow();
        expect(lib.get('t')!.cues.find((c) => c.cueId === 'a')!.samplePosition).toBe(288000);
    });
    it('a moved auto cue survives re-analysis (it is manual now)', () => {
        const lib = mk(); lib.setAnalysis('t', lib.get('t')!.analysis!, [{ cueId: 'auto1', type: 'drop', samplePosition: 1000, sampleRate: SR, beatPosition: null, barPosition: null, phrasePosition: null, channelRef: 0, confidence: 0.8, meta: { origin: 'auto' } }]);
        lib.moveCue('t', 'auto1', 5000); lib.setAnalysis('t', lib.get('t')!.analysis!, []); expect(lib.get('t')!.cues[0].samplePosition).toBe(5000);
    });
    it('relabelCue changes type and label only', () => { const lib = mk(); lib.addCueAt('t', 'a', 'cue', 100000); const c = lib.relabelCue('t', 'a', { type: 'breakdown', label: 'bridge' }); expect([c.type, c.meta.label, c.samplePosition]).toEqual(['breakdown', 'bridge', 100000]); });
});
describe('manual beat grid (SYNTHETIC)', () => {
    it('nudgeGrid shifts every beat, locks the grid, restamps cue beats, never moves cue samples', () => {
        const lib = mk(); lib.addCueAt('t', 'a', 'drop', 24000 * 16); lib.nudgeGrid('t', 480);
        const t = lib.get('t')!; expect(t.analysis!.beatgrid.value!.beatsSamples[0]).toBe(480); expect(t.gridLockedByUser).toBe(true); expect(t.cues[0].samplePosition).toBe(24000 * 16);
        expect(t.cues[0].beatPosition).toBeCloseTo(16 - 480 / 24000, 3); expect(t.analysis!.tempo.value!.bpm).toBeCloseTo(120, 6);
    });
    it('re-analysis cannot overwrite the hand-set grid until unlockGrid', () => {
        const lib = mk(); lib.nudgeGrid('t', 100); const a = buildAnalysisObject({ id: 't', name: 't', duration: 200, bpm: 130, firstBeat: 0, key: 'A', camelot: '8A', bpmConf: 1, hi: new Float32Array(1) } as any, SR);
        lib.setAnalysis('t', a); expect(lib.get('t')!.analysis!.tempo.value!.bpm).toBeCloseTo(120, 6); lib.unlockGrid('t'); lib.setAnalysis('t', a); expect(lib.get('t')!.analysis!.tempo.value!.bpm).toBe(130);
    });
    it('setGrid: variable tempo flagged, downbeat index, bad input refused', () => {
        const lib = mk(), b = [0]; for (let i = 0; i < 40; i++) b.push(b[i] + (i < 20 ? 24000 : 20000));
        lib.setGrid('t', b, { firstDownbeatIndex: 1 }); const g = lib.get('t')!.analysis!; expect(g.tempo.value!.variable).toBe(true); expect(g.beatgrid.value!.downbeatSamples.slice(0, 2)).toEqual([b[1], b[5]]);
        expect(lib.musicalPosition('t', b[5])).toEqual({ beatPosition: 4, barPosition: 2 });
        expect(() => lib.setGrid('t', [0, 100, 100])).toThrow(/increasing/); expect(() => lib.setGrid('t', [0, 1.5])).toThrow(); expect(() => lib.setGrid('t', [0, 24000], { beatsPerBar: 0 })).toThrow(); expect(() => lib.setGrid('t', [0, 24000], { firstDownbeatIndex: 4 })).toThrow();
        expect(() => lib.setGrid('t', [0, SR * 400])).toThrow(/past the end/);
    });
    it('needs an analysed track; nudge needs a grid', () => { const lib = new Library(); lib.add({ id: 'u', file: { path: '/u', name: 'u', sizeBytes: 1, mtimeMs: 1 }, audio: { sampleRate: SR, durationSamples: SR, channels: 2 } }); expect(() => lib.setGrid('u', [0, 24000])).toThrow(/analyse/); expect(() => lib.nudgeGrid('u', 5)).toThrow(/no grid/); expect(lib.beatMap('u')).toBeNull(); expect(lib.addCueAt('u', 'c', 'cue', 10).beatPosition).toBeNull(); });
    it('edited library round-trips through JSON', () => { const lib = mk(); lib.nudgeGrid('t', 7); lib.addCueAt('t', 'a', 'cue', 9999); expect(Library.fromJSON(JSON.parse(JSON.stringify(lib.toJSON()))).list()).toEqual(lib.list()); });
});
