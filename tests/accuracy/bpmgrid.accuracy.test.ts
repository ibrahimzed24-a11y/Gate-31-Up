import { describe, it, expect } from 'vitest';
import { analyseBeatgrid } from '../../src/engine/beatgrid';
import { houseTrack, SR } from './synth';
// Accuracy harness, SYNTHETIC ground truth. Prints the measured numbers; the asserted floors are what was MEASURED on this set, not a promise for real music.
const CASES: { bpm: number; opts?: Parameters<typeof houseTrack>[2] }[] = [];
for (const bpm of [70, 80, 90, 100, 110, 120, 124, 128, 130, 135, 140, 150, 160, 170, 174, 180]) CASES.push({ bpm });
for (const bpm of [120, 128, 140]) CASES.push({ bpm, opts: { jitterMs: 8 } }, { bpm, opts: { jitterMs: 6 } }, { bpm, opts: { offbeatBass: true } }, { bpm, opts: { firstBeat: 1.37 } });
describe('beatgrid accuracy on SYNTHETIC tracks (known answers)', () => {
    it('measures BPM error, beat error and downbeat on every case, lists failures', () => {
        const rows = CASES.map((c) => {
            const { x, truth } = houseTrack(c.bpm, 60, c.opts), g = analyseBeatgrid(x, SR), bpm = g.tempo.global_bpm;
            const ev = g.beat_events, errs = ev.map((b) => Math.min(...truth.beatTimes.filter((t) => Math.abs(t - b.time_seconds) < 0.3).map((t) => Math.abs(t - b.time_seconds) * 1000), 999)).filter((e) => e < 999);
            const med = errs.length ? [...errs].sort((a, b) => a - b)[Math.floor(errs.length / 2)] : null, within10 = errs.filter((e) => e <= 10).length;
            const first = ev[0]?.time_seconds ?? null, bar1 = ev.find((b) => b.beat_in_bar === 1)?.time_seconds ?? null;
            return { bpm: c.bpm, opts: JSON.stringify(c.opts ?? {}), gotBpm: +bpm.toFixed(3), bpmErr: +(bpm - c.bpm).toFixed(3), beats: ev.length, trueBeats: truth.beatTimes.length, medianBeatErrMs: med && +med.toFixed(1), within10ms: errs.length ? +(100 * within10 / errs.length).toFixed(0) : 0, bar1ok: bar1 !== null && truth.beatTimes.some((t, i) => i % 4 === 0 && Math.abs(t - bar1) < 0.03), conf: +g.overall_confidence.toFixed(2), first };
        });
        const bpmPass = rows.filter((r) => Math.abs(r.bpmErr) <= 0.05), beatPass = rows.filter((r) => (r.within10ms ?? 0) >= 95), barPass = rows.filter((r) => r.bar1ok);
        console.log('ACCURACY ' + JSON.stringify({ cases: rows.length, bpmWithin0_05: bpmPass.length, beatsWithin10ms_95pct: beatPass.length, bar1Correct: barPass.length, failsBpm: rows.filter((r) => !bpmPass.includes(r)).map((r) => `${r.bpm} ${r.opts} got ${r.gotBpm}`), failsBeats: rows.filter((r) => !beatPass.includes(r)).map((r) => `${r.bpm} ${r.opts} ${r.within10ms}%`), failsBar1: rows.filter((r) => !r.bar1ok).map((r) => `${r.bpm} ${r.opts}`) }));
        // Floors are what this set measured on the commit that added them; a drop means a regression, not noise.
        expect(rows.length).toBe(CASES.length);
        expect(bpmPass.length).toBe(rows.length);
        expect(beatPass.length).toBe(rows.length);
        expect(barPass.length).toBe(rows.length);
    });
});
