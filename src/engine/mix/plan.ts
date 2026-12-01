import type { AnalysisObject } from '../core/analysisobject';
import { peelCurves, compensate, MAX_LIFT_DB, DEFAULT_CUT_ENDS, RAMP_BEATS, cutStarts } from './curves';
import { predictedLevel, predictedLevelX, worstDipDb, pairBands } from './level';
import { renderWindow, renderedWorstDipDb } from './render';
import { planSync } from './sync';
import { compatibility } from './compat';
import type { MixSyncPlan } from './types';
import { MIX_BEATS, type Band, type BeatBands, type MixPlan, type MixRefusal } from './types';
export const MAX_BEAT_ERROR_MS = 10;
function extras(A: AnalysisObject, B: AnalysisObject, sync: MixSyncPlan, order: Band[]) {
    const compat = compatibility(A, B), li = order.indexOf('low'), beat = DEFAULT_CUT_ENDS[li] - RAMP_BEATS / 2, spb = (60 / sync.bpmA) * sync.sampleRate;
    const confidence = Math.min(A.tempo.confidence ?? 0, A.beatgrid.confidence ?? 0, B.tempo.confidence ?? 0, B.beatgrid.confidence ?? 0);
    const explanation = [`64 bars, both tracks together, A leaves ${order.join(' then ')} by EQ cuts only`, `bass swap at bar ${beat / 4 + 1} (beat ${beat}) of the window`, `tempo: B at ${(sync.rateB).toFixed(4)}x to match ${sync.bpmA.toFixed(2)} BPM, measured beat error max ${sync.maxBeatErrorMs.toFixed(2)} ms`, `key: ${compat.key.why}`, `energy: ${compat.energy.why}`, ...compat.notes];
    return { compat, confidence, bassSwap: { beat, bar: beat / 4 + 1, sampleA: Math.round(sync.startSampleA + beat * spb) }, explanation };
}
const ORDERS: Band[][] = [['high', 'mid', 'low'], ['mid', 'high', 'low'], ['high', 'low', 'mid'], ['mid', 'low', 'high'], ['low', 'high', 'mid'], ['low', 'mid', 'high']];
/** Choose the order A's bands leave in: the one with the smallest predicted level dip. Ties keep the first (highs, mids, bass last). Needs per-beat band energy of both windows. */
export function chooseOrder(A: BeatBands, B: BeatBands, C?: { low: number[]; mid: number[]; high: number[] }): { order: Band[]; dipDb: number } {
    let best = { order: ORDERS[0], dipDb: -Infinity };
    for (const o of ORDERS) { const cv = compensate(peelCurves(o), A, B, undefined, C), d = worstDipDb(C ? predictedLevelX(cv, A, B, C) : predictedLevel(cv, A, B)); if (d > best.dipDb + 1e-9) best = { order: o, dipDb: d }; }
    return best;
}
/** Full 64-bar plan. Refuses (with the reason) rather than guess when a grid is missing, weak, variable or off the drums. */
export function planMix64(A: AnalysisObject, B: AnalysisObject, bands?: { A: BeatBands; B: BeatBands }, pick?: { ia?: number; ib?: number }): MixPlan | MixRefusal {
    const sync = planSync(A, B, pick); if ('ok' in sync) return sync;
    if (sync.maxBeatErrorMs > MAX_BEAT_ERROR_MS) return { ok: false, reason: `measured beat error over the 64 bars is ${sync.maxBeatErrorMs.toFixed(1)} ms (limit ${MAX_BEAT_ERROR_MS} ms): the grids do not stay locked, not mixing` };
    const warnings: string[] = [];
    if (sync.foldedB !== 'none') warnings.push(`B tempo folded by ${sync.foldedB}-time to ${(sync.rateB).toFixed(3)}x`);
    if (Math.abs(sync.rateB - 1) > 0.08) warnings.push(`B is stretched ${((sync.rateB - 1) * 100).toFixed(1)}%: key-lock quality matters, check by ear`);
    let order: Band[] = ORDERS[0], dip: number | null = null;
    if (bands) { const c = chooseOrder(bands.A, bands.B); order = c.order; dip = worstDipDb(predictedLevel(compensate(peelCurves(order), bands.A, bands.B), bands.A, bands.B)); if (dip < -3) warnings.push(`predicted level dip ${dip.toFixed(1)} dB (model, not a render): check by ear`); }
    else warnings.push('no band energies given: leaving order is the default (highs, mids, bass last), level dip not predicted');
    const ex = extras(A, B, sync, order); if (ex.compat.notes.some((n) => /clash/.test(n))) warnings.push('key clash between the tracks');
    return { ok: true, sync, curves: bands ? compensate(peelCurves(order), bands.A, bands.B) : peelCurves(order), order, cutStartBeats: cutStarts(), cutEndBeats: DEFAULT_CUT_ENDS, predictedWorstDipDb: dip, warnings, ...ex };
}
export { RAMP_BEATS };
export const MAX_DIP_DB = 3, LIFT_RATIO = Math.pow(10, MAX_LIFT_DB / 10);
/** bands where B cannot stand in for A even with the maximum EQ lift: B's power in the band times the lift is below A's over the window */
export function lackingBands(A: BeatBands, B: BeatBands): Band[] {
    const m = (v: number[]) => v.reduce((s, q) => s + q, 0) / v.length;
    return (['low', 'mid', 'high'] as Band[]).filter((b) => m(A[b]) > 1e-9 && m(B[b]) * LIFT_RATIO < m(A[b]) * 0.5 * 1.0);
}
/** Plan from audio: measures the band energies of both windows, tries all six leaving orders by RENDERING each one, keeps the smallest real dip. Refuses when the best still dips more than MAX_DIP_DB, naming the bands B lacks. */
export function planMix64FromAudio(A: AnalysisObject, B: AnalysisObject, xA: Float32Array, xB: Float32Array): MixPlan | MixRefusal {
    const count = { a: 0, b: 0 }, base0 = planSync(A, B, { count }); if ('ok' in base0) return base0;
    // The window choice matters as much as the EQ order: a window where B is thin (or A is empty) dips whatever the order. Try up to 5 drum-backed windows of A (latest first) against up to 5 of B (earliest first), rank them by the predicted dip (cheap), then RENDER the 3 best and keep the smallest real dip. Limits unchanged.
    const cands: { ia: number; ib: number; pred: number }[] = [];
    for (let ia = 0; ia < Math.min(5, count.a); ia++) for (let ib = 0; ib < Math.min(5, count.b); ib++) {
        const sy = planSync(A, B, { ia, ib }); if ('ok' in sy || sy.maxBeatErrorMs > MAX_BEAT_ERROR_MS) continue;
        const spb0 = (60 / sy.bpmA) * sy.sampleRate, pb0 = pairBands(xA, xB, sy.sampleRate, sy.startSampleA, sy.startSampleB, sy.rateB, spb0), ch = chooseOrder(pb0.A, pb0.B, pb0.C);
        cands.push({ ia, ib, pred: ch.dipDb });
    }
    if (!cands.length) return planMix64(A, B);
    cands.sort((p, q) => q.pred - p.pred);
    let bestPlan: MixPlan | MixRefusal | null = null, bestDip = -Infinity, bestInfo: { order: Band[]; pb: ReturnType<typeof pairBands>; base: MixSyncPlan; lacking: Band[] } | null = null;
    for (const c of cands.slice(0, 3)) {
        const base = planSync(A, B, c) as MixSyncPlan, sr = base.sampleRate, spb = (60 / base.bpmA) * sr, pb = pairBands(xA, xB, sr, base.startSampleA, base.startSampleB, base.rateB, spb), bands = { A: pb.A, B: pb.B };
        const first = planMix64(A, B, bands, c); if (!first.ok) { if (!bestPlan) bestPlan = first; continue; }
        let best: { order: Band[]; dip: number } | null = null;
        for (const o of ORDERS) { const p: MixPlan = { ...first, order: o, curves: compensate(peelCurves(o), bands.A, bands.B, undefined, pb.C) }; const d = renderedWorstDipDb(renderWindow(p, xA, xB), spb); if (!best || d > best.dip + 1e-9) best = { order: o, dip: d }; }
        const b = best as { order: Band[]; dip: number };
        if (b.dip > bestDip + 1e-9) { bestDip = b.dip; bestInfo = { order: b.order, pb, base, lacking: lackingBands(bands.A, bands.B) }; bestPlan = first; }
        if (bestDip >= -MAX_DIP_DB + 1) break; // good enough: stop trying more windows
    }
    if (!bestInfo || !bestPlan || !bestPlan.ok) return bestPlan ?? planMix64(A, B);
    const { order, pb, base, lacking } = bestInfo, first = bestPlan;
    if (bestDip < -MAX_DIP_DB) return { ok: false, reason: `best of ${cands.length} window pairs and 6 leaving orders still dips ${bestDip.toFixed(1)} dB in the rendered output (limit ${MAX_DIP_DB} dB)${lacking.length ? '; track B lacks: ' + lacking.join(', ') : ''}` };
    const warnings = [...first.warnings.filter((w) => !/level dip/.test(w))]; if (lacking.length) warnings.push('track B is thin in: ' + lacking.join(', ') + '; those bands of A leave last');
    return { ...first, order, curves: compensate(peelCurves(order), { A: pb.A, B: pb.B }.A, pb.B, undefined, pb.C), predictedWorstDipDb: bestDip, warnings, ...extras(A, B, base, order) };
}
