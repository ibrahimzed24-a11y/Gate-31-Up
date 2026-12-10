import type { AnalysisObject } from '../core/analysisobject';
import { peelCurves, compensate, MAX_LIFT_DB, DEFAULT_CUT_ENDS, RAMP_BEATS, cutStarts } from './curves';
import { predictedLevel, predictedLevelX, worstDipDb, pairBands, beatBands, sliceBands } from './level';
import { renderWindow, renderedWorstDipDb } from './render';
import { planSync } from './sync';
import { planSchedule, curvesFromSchedule, type BandSchedule } from './schedule';
import { compatibility } from './compat';
import type { MixSyncPlan } from './types';
import { MIX_BEATS, type Band, type BeatBands, type MixPlan, type MixRefusal } from './types';
export const MAX_BEAT_ERROR_MS = 10;
function extras(A: AnalysisObject, B: AnalysisObject, sync: MixSyncPlan, order: Band[], bassBeat?: number) {
    const compat = compatibility(A, B), li = order.indexOf('low'), beat = bassBeat ?? DEFAULT_CUT_ENDS[li] - RAMP_BEATS / 2, spb = (60 / sync.bpmA) * sync.sampleRate;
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
    // Both the window and the leave schedule decide the dip. Rank window pairs with the cheap model and the conditional schedule,
    // RENDER the best few, and only if that still dips search further into B (a track whose band is missing in its first 64 bars).
    // Limits unchanged (10 ms beat error, 3 dB dip).
    // Ranking is cheap: each track's per-beat band power is measured ONCE for the whole track and sliced per window. The tempo-resampling
    // shift is ignored for ranking only; the finalists are rendered exactly with pairBands.
    const sr = base0.sampleRate, spbA = (60 / base0.bpmA) * sr, spbB = (60 / base0.bpmB) * sr;
    const cacheA = beatBands(xA, sr, spbA), cacheB = beatBands(xB, sr, spbB);
    const rank = (iaMax: number, ib0: number, ib1: number) => {
        const out: { ia: number; ib: number; pred: number }[] = [];
        for (let ia = 0; ia <= Math.min(iaMax, count.a - 1); ia++) for (let ib = ib0; ib <= Math.min(ib1, count.b - 1); ib++) {
            const sy = planSync(A, B, { ia, ib }); if ('ok' in sy || sy.maxBeatErrorMs > MAX_BEAT_ERROR_MS) continue;
            const bA = sliceBands(cacheA, Math.round(sy.startSampleA / spbA)), bB = sliceBands(cacheB, Math.round(sy.startSampleB / spbB));
            const cv = curvesFromSchedule(planSchedule(bA, bB), bA, bB);
            // tie-break: prefer the LATEST window of A (the transition belongs near the end of A) and the earliest of B,
            // so a window is only moved back when it is clearly better (0.02 dB per 4-bar step of A, 0.005 per step of B)
            out.push({ ia, ib, pred: worstDipDb(predictedLevel(cv, bA, bB)) - 0.02 * ia - 0.005 * ib });
        }
        return out.sort((p, q) => q.pred - p.pred);
    };
    type Best = { plan: MixPlan; dip: number; A: BeatBands; B: BeatBands; base: MixSyncPlan; sc: BandSchedule };
    const render = (cands: { ia: number; ib: number }[], top: number): Best | null => {
        let best: Best | null = null;
        for (const c of cands.slice(0, top)) {
            const base = planSync(A, B, c) as MixSyncPlan, sr = base.sampleRate, spb = (60 / base.bpmA) * sr;
            const pb = pairBands(xA, xB, sr, base.startSampleA, base.startSampleB, base.rateB, spb), bands = { A: pb.A, B: pb.B };
            const head = planMix64(A, B, bands, c); if (!head.ok) continue;
            const sc = planSchedule(pb.A, pb.B), curves = curvesFromSchedule(sc, pb.A, pb.B, pb.C), plan: MixPlan = { ...head, order: sc.order, curves };
            const dip = renderedWorstDipDb(renderWindow(plan, xA, xB), spb);
            if (!best || dip > best.dip + 1e-9) best = { plan, dip, A: pb.A, B: pb.B, base, sc };
            if (dip >= -MAX_DIP_DB + 1) break;
        }
        return best;
    };
    const first = rank(9, 0, 4);
    if (!first.length) return planMix64(A, B);
    let best = render(first, 3), searched = first.length, widened = false;
    if ((!best || best.dip < -MAX_DIP_DB) && count.b > 5) {
        const more = rank(24, 5, 24), b2 = more.length ? render(more, 3) : null;
        searched += more.length; widened = true;
        if (b2 && (!best || b2.dip > best.dip + 1e-9)) best = b2;
    }
    if (!best) return planMix64(A, B);
    const { plan, dip, A: bA, B: bB, base, sc } = best;
    const lacking = lackingBands(bA, bB), unmet = sc.order.filter((_b, i) => !sc.satisfied[i]);
    if (dip < -MAX_DIP_DB) return { ok: false, reason: `best of ${searched} window pairs${widened ? ' (including later windows of track B)' : ''} still dips ${dip.toFixed(1)} dB in the rendered output (limit ${MAX_DIP_DB} dB)${unmet.length ? '; B never measured strong enough in: ' + unmet.join(', ') : ''}${lacking.length ? '; track B lacks: ' + lacking.join(', ') : ''}` };
    const warnings = [...plan.warnings.filter((w) => !/level dip/.test(w))];
    const latest = planSync(A, B, { ia: 0 });
    if (!('ok' in latest) && latest.startBarA - base.startBarA > 8) warnings.push(`A's window starts at bar ${base.startBarA}, ${latest.startBarA - base.startBarA} bars before its last possible window: moved back to avoid a quiet or thin stretch of A`);
    if (widened) warnings.push(`B's first windows dipped: the mix starts B at bar ${base.startBarB}`);
    if (lacking.length) warnings.push('track B is thin in: ' + lacking.join(', ') + '; those bands of A leave last');
    if (unmet.length) warnings.push('B was not measured strong enough in ' + unmet.join(', ') + ' when that band left');
    const li = sc.order.indexOf('low'), bassBeat = (sc.starts[li] + sc.ends[li]) / 2;
    return { ...plan, order: sc.order, cutStartBeats: sc.starts, cutEndBeats: sc.ends, predictedWorstDipDb: dip, warnings, ...extras(A, B, base, sc.order, bassBeat) };
}
