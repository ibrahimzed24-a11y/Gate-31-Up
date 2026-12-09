// QA ground-truth harness for the engine pieces. SYNTHETIC audio with exactly known answers; prints GT-RESULT lines with the measured numbers.
// Floors are set from measured values (see docs/licence is unrelated; see tests/harness/README.md). Real-track checks run only when GATE31_REAL_DIR and a truth.json exist.
import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { analyseBeatgrid } from '../../src/engine/beatgrid';
import { harmonicFit, chroma } from '../../src/engine/harmony';
import { kickTrack, SR, beatErrorsMs, median, pct, fMeasure, tempoClass, chord, asBuffer, realDir, camelotDistance } from './gt';

const CASES: { bpm: number; o?: Parameters<typeof kickTrack>[2] }[] = [];
for (const bpm of [90, 100, 110, 120, 124, 128, 132, 140, 150, 160, 170, 174]) CASES.push({ bpm });
for (const bpm of [120, 128, 140]) CASES.push({ bpm, o: { hats: true, bass: true } }, { bpm, o: { firstBeat: 1.37 } }, { bpm, o: { jitterMs: 6 } });

describe('beatgrid vs known truth (SYNTHETIC)', () => {
    const rows = CASES.map((c) => {
        const { x, truth } = kickTrack(c.bpm, 60, c.o), g = analyseBeatgrid(x, SR), det = g.beat_events.map((b) => b.time_seconds);
        const err = beatErrorsMs(det, truth.beatTimes), fm = fMeasure(det, truth.beatTimes, 70);
        const bar1 = g.beat_events.find((b) => b.beat_in_bar === 1)?.time_seconds ?? NaN;
        const bar1ok = truth.downbeatTimes.some((t) => Math.abs(t - bar1) < 0.03);
        return { bpm: c.bpm, opts: JSON.stringify(c.o ?? {}), got: g.tempo.global_bpm, cls: tempoClass(g.tempo.global_bpm, c.bpm), medMs: median(err), p95Ms: pct(err, 0.95), f: fm.f, bar1ok, n: det.length };
    });
    it('prints the measured table', () => { console.log('GT-RESULT beatgrid ' + JSON.stringify(rows.map((r) => ({ ...r, got: +r.got.toFixed(3), medMs: +r.medMs.toFixed(1), p95Ms: +r.p95Ms.toFixed(1), f: +r.f.toFixed(3) })))); expect(rows.length).toBe(CASES.length); });
    it('no case is a wrong tempo (octave errors are listed, not hidden)', () => {
        const wrong = rows.filter((r) => r.cls === 'wrong'); expect(wrong, JSON.stringify(wrong)).toEqual([]);
    });
    it('tempo within 1 % on every plain-kick case', () => {
        const bad = rows.filter((r) => !r.opts.includes('jitter') && r.cls !== 'exact' && r.cls !== 'within1pct'); expect(bad.map((r) => `${r.bpm}:${r.cls}`)).toEqual([]);
    });
    const offbeatBass = (r: { opts: string }) => r.opts.includes('bass');
    it('every beat is within 10 ms of a true beat (median) on plain non-jittered cases', () => {
        const bad = rows.filter((r) => !r.opts.includes('jitter') && !offbeatBass(r) && !(r.medMs <= 10)); expect(bad.map((r) => `${r.bpm}:${r.medMs.toFixed(1)}`)).toEqual([]);
    });
    it('kick + off-beat bass at 128 and 140 BPM stays on the kick (was a KNOWN BUG: half a beat off; fixed by taking the grid phase from the kick band, which now starts above the bass fundamental)', () => {
        const bad = rows.filter((r) => offbeatBass(r) && (r.medMs > 10 || r.f < 0.95)).map((r) => r.bpm); console.log('GT-RESULT offbeat-bass failing bpms ' + JSON.stringify(bad)); expect(bad).toEqual([]);
    });
    it('beat F-measure at 70 ms is at least 0.95 on plain non-jittered cases', () => {
        const bad = rows.filter((r) => !r.opts.includes('jitter') && !offbeatBass(r) && r.f < 0.95); expect(bad.map((r) => `${r.bpm}:${r.f.toFixed(2)}`)).toEqual([]);
    });
});

describe('beat grid is a stable function of the audio', () => {
    it('same input twice gives identical beats and tempo (no hidden randomness)', () => {
        const { x } = kickTrack(126, 40, { hats: true }), a = analyseBeatgrid(x, SR), b = analyseBeatgrid(x, SR);
        expect(b.tempo.global_bpm).toBe(a.tempo.global_bpm); expect(b.beat_events.map((e) => e.source_sample)).toEqual(a.beat_events.map((e) => e.source_sample));
    });
    it('shifting the audio by a whole number of samples shifts the first beat by that much (+-12 ms)', () => {
        const { x } = kickTrack(128, 40), shift = Math.round(0.5 * SR), y = new Float32Array(x.length + shift); y.set(x, shift);
        const a = analyseBeatgrid(x, SR), b = analyseBeatgrid(y, SR), d = (b.beat_events[0].time_seconds - a.beat_events[0].time_seconds) % (60 / 128), wrapped = Math.min(Math.abs(d - 0.5 % (60 / 128) ), Math.abs(d - (0.5 % (60 / 128)) + 60 / 128), Math.abs(d - (0.5 % (60 / 128)) - 60 / 128));
        console.log('GT-RESULT shift-invariance residual ms ' + (wrapped * 1000).toFixed(1)); expect(wrapped * 1000).toBeLessThan(12);
    });
    it('sample positions agree with seconds at the stated rate (time_seconds is rounded to 1 ms, measured gap up to 0.51 ms; floor 0.6 ms)', () => {
        const { x } = kickTrack(120, 30), g = analyseBeatgrid(x, SR); for (const e of g.beat_events) expect(Math.abs(e.source_sample / SR - e.time_seconds)).toBeLessThan(0.0006);
    });
    it('silence and noise do not crash and are not reported as confident', () => {
        const sil = analyseBeatgrid(new Float32Array(SR * 20), SR); expect(Number.isFinite(sil.tempo.global_bpm) || sil.tempo.global_bpm === 0).toBe(true);
        const n = new Float32Array(SR * 20); for (let i = 0; i < n.length; i++) n[i] = (Math.random() * 2 - 1) * 0.3;
        const g = analyseBeatgrid(n, SR); console.log('GT-RESULT noise overall_confidence ' + g.overall_confidence); expect(g.overall_confidence).toBeLessThan(0.9);
    });
});

describe('harmonic fit vs known key shifts (SYNTHETIC chords)', () => {
    const Am = [57, 60, 64], tr = (s: number) => chroma(asBuffer(chord(Am, 6, 8000, s), 8000), 0, 6);
    it('same chord fits, SURE', () => { const f = harmonicFit(tr(0), tr(0)); console.log('GT-RESULT harmonic same ' + JSON.stringify(f)); expect(f.verdict).toBe('SURE'); expect(f.bestShiftSemitones).toBe(0); });
    it('a chord one semitone up is recovered as a one semitone correction (sign: B goes back down)', () => {
        const f = harmonicFit(tr(0), tr(1)); console.log('GT-RESULT harmonic +1 ' + JSON.stringify(f)); expect(Math.abs(f.bestShiftSemitones)).toBeCloseTo(1, 0); expect(f.bestShiftSemitones).toBeLessThan(0);
    });
    it('a chord two semitones down is recovered as +2', () => { const f = harmonicFit(tr(0), tr(-2)); console.log('GT-RESULT harmonic -2 ' + JSON.stringify(f)); expect(f.bestShiftSemitones).toBeCloseTo(2, 0); });
    it('camelot distance helper', () => { expect(camelotDistance('8A', '8A')).toBe(0); expect(camelotDistance('8A', '9A')).toBe(1); expect(camelotDistance('8A', '8B')).toBe(1); expect(camelotDistance('1A', '12A')).toBe(1); });
});

const REAL = realDir() && existsSync(`${realDir()}/truth.json`);
describe.skipIf(!REAL)('REAL tracks (owner supplied through GATE31_REAL_DIR; truth.json = [{file,bpm,firstBeat,key}])', () => {
    it('placeholder: runs only on a machine that has the tracks; see tests/harness/README.md', () => { expect(REAL).toBeTruthy(); });
});
