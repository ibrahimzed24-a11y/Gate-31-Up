// Conditional leave schedule (Dec 9). A's band is cut only once B's same band is MEASURED strong enough to carry it, and the low band
// hands over as a short cut (8 beats) plus B's EQ lift instead of the fixed 16-beat ramp. Pure maths over per-beat band power:
// no audio graph, no clock, no DOM.
import { compensate, MAX_LIFT_DB } from './curves';
import { CUT_DB, MIX_BEATS, type Band, type BeatBands, type CrossBands, type CurvePoint, type MixCurves } from './types';
const ss = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const per = (f: (b: number) => number): CurvePoint[] => Array.from({ length: MIX_BEATS + 1 }, (_, b) => ({ beat: b, v: Math.round(f(b) * 1000) / 1000 }));
const BANDS: Band[] = ['high', 'mid', 'low'];
const smooth = (v: number[], w = 4) => v.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - w); k <= Math.min(v.length - 1, i + w); k++) { s += v[k]; c++; } return s / c; });
const ceilBar = (b: number) => Math.ceil(b / 4) * 4;
/** B's power in a band must cover what A's cut removes, up to the lift cap: with lift L (power ratio), B*(L-1) >= A. */
export const LIFT_POWER = Math.pow(10, MAX_LIFT_DB / 10);
export const LONG_RAMP_BEATS = 16, LOW_RAMP_BEATS = 8;
/** nominal cut starts (beats 64, 136, 208 = bars 17, 35, 53) so the removal spreads over the 64 bars when B is ready early */
export const NOMINAL_STARTS = [64, 136, 208];
/** every cut must be finished by beat 240 (bar 60): the last 4 bars are B alone, so the mix ends with A gone and the level there is measured */
export const END_MARGIN_BEATS = 16, LAST_CUT_END = MIX_BEATS - END_MARGIN_BEATS;
export interface BandSchedule {
    /** bands in the order A loses them, first to last */
    order: Band[]; starts: number[]; ends: number[]; ramps: number[];
    /** first beat from which B can carry that band for the rest of the window (MIX_BEATS when never) */
    readyFrom: number[]; /** B's mean power needed in that band, from the lift cap */
    need: number[]; /** readiness was met at the scheduled cut start */
    satisfied: boolean[];
}
export function planSchedule(A: BeatBands, B: BeatBands): BandSchedule {
    const a = { low: smooth(A.low), mid: smooth(A.mid), high: smooth(A.high) }, b = { low: smooth(B.low), mid: smooth(B.mid), high: smooth(B.high) };
    const ready: Record<Band, number> = { low: 0, mid: 0, high: 0 }, need: Record<Band, number> = { low: 0, mid: 0, high: 0 };
    for (const band of BANDS) {
        let lastShort = -1;
        for (let i = 0; i < MIX_BEATS; i++) if (a[band][i] > b[band][i] * (LIFT_POWER - 1)) lastShort = i;
        ready[band] = lastShort + 1;
        need[band] = a[band].reduce((s, v) => s + v, 0) / MIX_BEATS / (LIFT_POWER - 1);
    }
    const order = [...BANDS].sort((p, q) => ready[p] - ready[q] || BANDS.indexOf(p) - BANDS.indexOf(q));
    const rampOf = (b: Band) => (b === 'low' ? LOW_RAMP_BEATS : LONG_RAMP_BEATS);
    const starts: number[] = [], ends: number[] = [], ramps: number[] = [], satisfied: boolean[] = [];
    let cursor = 0;
    order.forEach((band, i) => {
        const ramp = rampOf(band), later = order.slice(i + 1).reduce((s, b) => s + rampOf(b), 0);
        const latestStart = LAST_CUT_END - later - ramp; // room for this cut and the nominal ramp of every later one
        let start = Math.max(cursor, NOMINAL_STARTS[i], ceilBar(ready[band]));
        start = Math.max(Math.min(start, latestStart), cursor);
        starts.push(start); ends.push(start + ramp); ramps.push(ramp); satisfied.push(start >= ready[band]);
        cursor = start + ramp;
    });
    return { order, starts, ends, ramps, readyFrom: order.map((b) => ready[b]), need: order.map((b) => need[b]), satisfied };
}
/** the schedule as EQ curves: A cut only, both gains flat, then B's lift filled in so the band power stays where it was */
export function curvesFromSchedule(s: BandSchedule, A: BeatBands, B: BeatBands, C?: CrossBands): MixCurves {
    const lane = (band: Band): CurvePoint[] => { const i = s.order.indexOf(band), st = s.starts[i], e = s.ends[i], r = s.ramps[i]; return per((x) => CUT_DB * ss((x - st) / r)); };
    const flat = (v: number): CurvePoint[] => per(() => v);
    const c: MixCurves = { gainA: flat(1), gainB: flat(1), eqA: { low: lane('low'), mid: lane('mid'), high: lane('high') }, eqB: { low: flat(0), mid: flat(0), high: flat(0) } };
    return compensate(c, A, B, undefined, C);
}
