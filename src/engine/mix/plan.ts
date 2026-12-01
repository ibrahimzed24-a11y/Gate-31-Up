import type { AnalysisObject } from '../core/analysisobject';
import { peelCurves, compensate, DEFAULT_CUT_ENDS, RAMP_BEATS, cutStarts } from './curves';
import { predictedLevel, worstDipDb } from './level';
import { planSync } from './sync';
import type { Band, BeatBands, MixPlan, MixRefusal } from './types';
export const MAX_BEAT_ERROR_MS = 10;
const ORDERS: Band[][] = [['high', 'mid', 'low'], ['mid', 'high', 'low'], ['high', 'low', 'mid'], ['mid', 'low', 'high'], ['low', 'high', 'mid'], ['low', 'mid', 'high']];
/** Choose the order A's bands leave in: the one with the smallest predicted level dip. Ties keep the first (highs, mids, bass last). Needs per-beat band energy of both windows. */
export function chooseOrder(A: BeatBands, B: BeatBands): { order: Band[]; dipDb: number } {
    let best = { order: ORDERS[0], dipDb: -Infinity };
    for (const o of ORDERS) { const d = worstDipDb(predictedLevel(peelCurves(o), A, B)); if (d > best.dipDb + 1e-9) best = { order: o, dipDb: d }; }
    return best;
}
/** Full 64-bar plan. Refuses (with the reason) rather than guess when a grid is missing, weak, variable or off the drums. */
export function planMix64(A: AnalysisObject, B: AnalysisObject, bands?: { A: BeatBands; B: BeatBands }): MixPlan | MixRefusal {
    const sync = planSync(A, B); if ('ok' in sync) return sync;
    if (sync.maxBeatErrorMs > MAX_BEAT_ERROR_MS) return { ok: false, reason: `measured beat error over the 64 bars is ${sync.maxBeatErrorMs.toFixed(1)} ms (limit ${MAX_BEAT_ERROR_MS} ms): the grids do not stay locked, not mixing` };
    const warnings: string[] = [];
    if (sync.foldedB !== 'none') warnings.push(`B tempo folded by ${sync.foldedB}-time to ${(sync.rateB).toFixed(3)}x`);
    if (Math.abs(sync.rateB - 1) > 0.08) warnings.push(`B is stretched ${((sync.rateB - 1) * 100).toFixed(1)}%: key-lock quality matters, check by ear`);
    let order: Band[] = ORDERS[0], dip: number | null = null;
    if (bands) { const c = chooseOrder(bands.A, bands.B); order = c.order; dip = worstDipDb(predictedLevel(compensate(peelCurves(order), bands.A, bands.B), bands.A, bands.B)); if (dip < -3) warnings.push(`predicted level dip ${dip.toFixed(1)} dB (model, not a render): check by ear`); }
    else warnings.push('no band energies given: leaving order is the default (highs, mids, bass last), level dip not predicted');
    return { ok: true, sync, curves: bands ? compensate(peelCurves(order), bands.A, bands.B) : peelCurves(order), order, cutStartBeats: cutStarts(), cutEndBeats: DEFAULT_CUT_ENDS, predictedWorstDipDb: dip, warnings };
}
export { RAMP_BEATS };
