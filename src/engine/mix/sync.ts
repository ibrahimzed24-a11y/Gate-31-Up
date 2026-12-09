import type { AnalysisObject } from '../core/analysisobject';
import { BEATS_PER_BAR, MIX_BEATS, type MixSyncPlan, type MixRefusal } from './types';
export const MIN_CONFIDENCE = 0.5;
/** fold a tempo ratio into 0.75..1.5 by half/double-time so B is never stretched far */
export function foldRatio(bpmA: number, bpmB: number): { rate: number; fold: 'none' | 'half' | 'double' } {
    let r = bpmA / bpmB, fold: 'none' | 'half' | 'double' = 'none';
    while (r > 1.5) { r /= 2; fold = 'half'; }
    while (r < 0.75) { r *= 2; fold = 'double'; }
    return { rate: r, fold };
}
/** longest drumless gap (in beats) that is bridged: 16 beats = 4 bars, about 7.6 s at 127 BPM. A DJ can cover that with a click on tempo, and the grid is one straight line (variable tempo is already refused), so the beat comes back on the same phase. Longer breaks still split the span. */
export const MAX_BRIDGE_GAP_BEATS = 16;
export function bridgeSpans(spans: { from: number; to: number }[], bpm: number): { from: number; to: number }[] {
    const maxGap = MAX_BRIDGE_GAP_BEATS * 60 / bpm, out: { from: number; to: number }[] = [];
    for (const s of [...spans].sort((a, b) => a.from - b.from)) { const l = out[out.length - 1]; if (l && s.from - l.to <= maxGap) l.to = Math.max(l.to, s.to); else out.push({ ...s }); }
    return out;
}
const inSpans = (spans: { from: number; to: number }[], a: number, b: number) => spans.some((s) => s.from <= a && s.to >= b);
interface G { beats: number[]; downs: number[]; bpm: number; sr: number; conf: number; spans: { from: number; to: number }[] | null; dur: number }
function grab(o: AnalysisObject, name: string): G | MixRefusal {
    if (!o.tempo.value) return { ok: false, reason: `${name}: no tempo (${o.tempo.reason ?? 'unknown'})` };
    if (!o.beatgrid.value) { const why = o.beatgrid.reason ?? 'unknown'; return { ok: false, reason: /^no beat grid/i.test(why) ? `${name}: ${why}` : `${name}: no beat grid (${why})` }; }
    const conf = Math.min(o.tempo.confidence ?? 0, o.beatgrid.confidence ?? 0);
    if (conf < MIN_CONFIDENCE) return { ok: false, reason: `${name}: grid confidence ${conf.toFixed(2)} is below ${MIN_CONFIDENCE}; not mixing on a guess` };
    if (o.tempo.value.variable) return { ok: false, reason: `${name}: variable tempo, fixed 64-bar mix not attempted` };
    if (o.beatgrid.value.beatsPerBar !== 4) return { ok: false, reason: `${name}: meter is ${o.beatgrid.value.beatsPerBar}/4, only 4/4 is supported` };
    return { beats: o.beatgrid.value.beatsSamples, downs: o.beatgrid.value.downbeatSamples, bpm: o.tempo.value.bpm, sr: o.sampleRate, conf, spans: o.mixRegions.value?.drumSpansSec ? bridgeSpans(o.mixRegions.value.drumSpansSec, o.tempo.value.bpm) : null, dur: o.durationSec };
}
/** index in beats[] of a downbeat sample, or -1 */
const beatIdx = (g: G, s: number) => g.beats.indexOf(s);
/**
 * Plan the 64-bar overlap from two analysis objects. A leaves, B arrives. A's window must end by A's last beat; B's window starts on B's downbeat.
 * Beat error is MEASURED from the two grids: for every one of the 256 beats, A's beat time against B's beat time mapped through the tempo ratio.
 */
export function planSync(A: AnalysisObject, B: AnalysisObject, opt: { ia?: number; ib?: number; count?: { a: number; b: number } } = {}): MixSyncPlan | MixRefusal {
    const a = grab(A, 'track A'), b = grab(B, 'track B'); if ('ok' in a) return a; if ('ok' in b) return b;
    const { rate, fold } = foldRatio(a.bpm, b.bpm);
    const beatsNeeded = MIX_BEATS + 1;
    // A: latest downbeat on a 4-bar line (counted from A's first downbeat) with the whole window on its grid, preferring windows inside drum spans
    const aCand: number[] = []; for (let i = 0; i < a.downs.length; i += 4) { const k = beatIdx(a, a.downs[i]); if (k >= 0 && k + beatsNeeded <= a.beats.length) aCand.push(k); }
    if (!aCand.length) return { ok: false, reason: 'track A has no downbeat with 64 bars of measured grid after it' };
    const onDrums = (g: G, k: number) => g.spans ? inSpans(g.spans, g.beats[k] / g.sr, g.beats[k + MIX_BEATS] / g.sr) : null;
    const aList = [...aCand].reverse().filter((k) => onDrums(a, k) === true); if (opt.count) opt.count.a = aList.length;
    const pickA = aList[opt.ia ?? 0] ?? (a.spans ? null : aCand[aCand.length - 1 - (opt.ia ?? 0)] ?? null);
    if (pickA == null) return { ok: false, reason: 'no 64-bar window in track A sits inside its drum-backed spans (golden rule)' };
    const bCand: number[] = []; for (let i = 0; i < b.downs.length; i += 4) { const k = beatIdx(b, b.downs[i]); if (k >= 0 && k + beatsNeeded <= b.beats.length) bCand.push(k); }
    const bList = bCand.filter((k) => onDrums(b, k) === true); if (opt.count) opt.count.b = bList.length;
    const pickB = bList[opt.ib ?? 0] ?? (b.spans ? null : bCand[opt.ib ?? 0] ?? null);
    if (pickB == null) return { ok: false, reason: 'no 64-bar window in track B sits inside its drum-backed spans (golden rule)' };
    // measured error: B's beats are played `rate` times faster, so B beat j lands at tB0 + (tB_j - tB0)/rate in A's clock
    const tA0 = a.beats[pickA] / a.sr, tB0 = b.beats[pickB] / b.sr; let mx = 0, sum = 0;
    for (let j = 0; j < MIX_BEATS; j++) {
        const ta = a.beats[pickA + j] / a.sr - tA0, tb = (b.beats[pickB + j] / b.sr - tB0) / rate;
        const e = Math.abs(ta - tb) * 1000; mx = Math.max(mx, e); sum += e;
    }
    return { rateB: rate, bpmA: a.bpm, bpmB: b.bpm, foldedB: fold, startSampleA: a.beats[pickA], startSampleB: b.beats[pickB], sampleRate: a.sr, startBarA: Math.round(pickA / BEATS_PER_BAR), startBarB: Math.round(pickB / BEATS_PER_BAR), maxBeatErrorMs: mx, meanBeatErrorMs: sum / MIX_BEATS, windowOnDrumsA: onDrums(a, pickA), windowOnDrumsB: onDrums(b, pickB) };
}
