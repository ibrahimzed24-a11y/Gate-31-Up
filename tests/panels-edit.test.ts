import { describe, it, expect } from 'vitest';
import { Library } from '../src/engine/library/library';
import { addCueAtPlayhead, moveCueByMs, moveCueByBeats, relabelCue, removeCue, nudgeGridMs, setDownbeatAt, setBeatsPerBar, unlockGrid, gridLockText, nextCueId, msToSamples } from '../src/components/panels/editModel';
const SR = 48000, BEAT = 24000; // 120 BPM
function setup() {
    const lib = new Library(() => 1000);
    lib.add({ id: 't1', file: { path: '/x.wav', name: 'x.wav', sizeBytes: 1, mtimeMs: 1 }, audio: { sampleRate: SR, durationSamples: SR * 120, channels: 2 } });
    const beats = Array.from({ length: 200 }, (_, i) => 1000 + i * BEAT);
    const nothing = { value: null, confidence: null, reason: 'x' };
    lib.setAnalysis('t1', { version: 'v', trackId: 't1', name: 'x', durationSec: 120, sampleRate: SR, tempo: { value: { bpm: 120, variable: false, candidates: [120], segments: [] }, confidence: 1 }, beatgrid: { value: { beatsSamples: beats, downbeatSamples: beats.filter((_, i) => i % 4 === 0), beatsPerBar: 4, driftMs: 0 }, confidence: 0.9 }, key: nothing, energy: nothing, structure: nothing, genre: nothing, mixRegions: nothing, notes: [] } as never);
    return lib;
}
describe('cue and grid edit controller over the real Library', () => {
    it('adds a cue at the playhead snapped to a beat, with beat and bar filled', () => {
        const lib = setup(), r = addCueAtPlayhead(lib, 't1', 1000 + 8 * BEAT + 500, 'user', true); expect(r.ok).toBe(true);
        const c = lib.get('t1')!.cues.find((x) => x.cueId === 'manual_1')!; expect(c.samplePosition).toBe(1000 + 8 * BEAT); expect(Number.isInteger(c.samplePosition)).toBe(true); expect(c.meta.origin).toBe('manual'); expect(c.barPosition).not.toBeNull();
        expect(nextCueId(lib.get('t1')!.cues)).toBe('manual_2');
    });
    it('moves by ms and by beats in integer samples; the cue becomes manual', () => {
        const lib = setup(); addCueAtPlayhead(lib, 't1', 1000 + 4 * BEAT, 'user', false);
        expect(moveCueByMs(lib, 't1', 'manual_1', 10).ok).toBe(true); expect(lib.get('t1')!.cues[0].samplePosition).toBe(1000 + 4 * BEAT + msToSamples(10, SR));
        expect(moveCueByBeats(lib, 't1', 'manual_1', 2).ok).toBe(true); expect(lib.get('t1')!.cues[0].samplePosition).toBe(1000 + 6 * BEAT);
    });
    it('refusals become plain reasons, never throws', () => {
        const lib = setup();
        const a = moveCueByMs(lib, 't1', 'nope', 1); expect(a.ok).toBe(false); expect(a.message).toMatch(/no cue nope/);
        const b = addCueAtPlayhead(lib, 'ghost', 5); expect(b.ok).toBe(false);
        addCueAtPlayhead(lib, 't1', 1000, 'user', false); const c = moveCueByBeats(lib, 't1', 'manual_1', -5); expect(c.ok).toBe(false); expect(c.message).toMatch(/outside the beat grid/);
        const d = moveCueByMs(lib, 't1', 'manual_1', -1e6); expect(d.ok).toBe(false);
    });
    it('retype, relabel and delete', () => {
        const lib = setup(); addCueAtPlayhead(lib, 't1', 1000, 'user', false);
        expect(relabelCue(lib, 't1', 'manual_1', { type: 'drop', label: 'big drop' }).ok).toBe(true); const c = lib.get('t1')!.cues[0]; expect(c.type).toBe('drop'); expect(c.meta.label).toBe('big drop');
        expect(removeCue(lib, 't1', 'manual_1').ok).toBe(true); expect(lib.get('t1')!.cues).toHaveLength(0); expect(removeCue(lib, 't1', 'manual_1').ok).toBe(false);
    });
    it('a grid nudge shifts every beat by the exact sample count, locks the grid, and cue samples do not move', () => {
        const lib = setup(); addCueAtPlayhead(lib, 't1', 1000 + 4 * BEAT, 'user', false); const before = lib.get('t1')!.cues[0].samplePosition;
        expect(nudgeGridMs(lib, 't1', 1).ok).toBe(true); const t = lib.get('t1')!, g = t.analysis!.beatgrid.value!;
        expect(g.beatsSamples[0]).toBe(1000 + 48); expect(g.beatsSamples[10]).toBe(1000 + 48 + 10 * BEAT); expect(t.gridLockedByUser).toBe(true); expect(t.cues[0].samplePosition).toBe(before); expect(gridLockText(t)).toMatch(/locked by you/);
        expect(unlockGrid(lib, 't1').ok).toBe(true); expect(gridLockText(lib.get('t1')!)).toMatch(/may replace/);
    });
    it('bar 1 at the playhead moves the downbeats, beats per bar changes the bar length', () => {
        const lib = setup(); expect(setDownbeatAt(lib, 't1', 1000 + 2 * BEAT + 30).ok).toBe(true);
        let g = lib.get('t1')!.analysis!.beatgrid.value!; expect(g.downbeatSamples[0]).toBe(1000 + 2 * BEAT); expect(g.beatsSamples).toHaveLength(200);
        expect(setBeatsPerBar(lib, 't1', 3).ok).toBe(true); g = lib.get('t1')!.analysis!.beatgrid.value!; expect(g.beatsPerBar).toBe(3); expect(g.downbeatSamples[1] - g.downbeatSamples[0]).toBe(3 * BEAT);
        expect(setBeatsPerBar(lib, 't1', 99).ok).toBe(false);
    });
    it('a grid edit on an unanalysed track says why', () => {
        const lib = new Library(); lib.add({ id: 'u', file: { path: '/y', name: 'y', sizeBytes: 1, mtimeMs: 1 }, audio: { sampleRate: SR, durationSamples: SR, channels: 2 } });
        const r = nudgeGridMs(lib, 'u', 1); expect(r.ok).toBe(false); expect(r.message).toMatch(/no grid/);
    });
});
