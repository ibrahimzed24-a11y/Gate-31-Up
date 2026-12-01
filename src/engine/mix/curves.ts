import { BEATS_PER_BAR, CUT_DB, MIX_BEATS, type Band, type BandLanes, type CurvePoint, type MixCurves } from './types';
const ss = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const per = (f: (b: number) => number): CurvePoint[] => Array.from({ length: MIX_BEATS + 1 }, (_, b) => ({ beat: b, v: Math.round(f(b) * 1000) / 1000 }));
/** Default timing, all on bar lines and 16-beat phrases: both tracks play together; A's three bands are cut one after another, each over RAMP beats. */
export const DEFAULT_CUT_ENDS = [112, 176, 240], RAMP_BEATS = 16;
export function cutStarts(ends: number[] = DEFAULT_CUT_ENDS, ramp = RAMP_BEATS): number[] { return ends.map((e) => e - ramp); }
export function validateTiming(ends: number[], ramp: number): string | null {
    if (ends.length !== 3) return 'three cuts are needed (one per band)';
    if (!(ramp >= BEATS_PER_BAR)) return 'a cut ramp must be at least one bar';
    for (let i = 0; i < 3; i++) {
        if (ends[i] % BEATS_PER_BAR !== 0 || ramp % BEATS_PER_BAR !== 0) return 'cuts must start and end on bar lines';
        if (ends[i] - ramp < 0 || ends[i] > MIX_BEATS) return 'cut outside the 64 bars';
        if (i && ends[i] - ramp < ends[i - 1]) return 'cuts overlap: one band leaves at a time';
    }
    return null;
}
/** A's bands leave in `order`, first to last, each by an EQ cut only. B's EQ and both gains stay flat at 1 / 0 dB. */
export function peelCurves(order: Band[], ends: number[] = DEFAULT_CUT_ENDS, ramp = RAMP_BEATS): MixCurves {
    const err = validateTiming(ends, ramp); if (err) throw new Error(err);
    if (new Set(order).size !== 3) throw new Error('order must list low, mid, high once each');
    const lane = (band: Band): CurvePoint[] => { const i = order.indexOf(band), e = ends[i], s = e - ramp; return per((b) => CUT_DB * ss((b - s) / ramp)); };
    const flatDb = (): BandLanes => ({ low: per(() => 0), mid: per(() => 0), high: per(() => 0) });
    return { gainA: per(() => 1), gainB: per(() => 1), eqA: { low: lane('low'), mid: lane('mid'), high: lane('high') }, eqB: flatDb() };
}
/** true when both gain lanes are flat, B's EQ never goes below 0 dB (a lift only), and A's EQ only goes down: no volume move, A leaves only through EQ cuts */
export function onlyEqCutsOnA(c: MixCurves): boolean {
    const flat = (p: CurvePoint[]) => p.every((q) => q.v === p[0].v);
    return flat(c.gainA) && flat(c.gainB) && (['low', 'mid', 'high'] as Band[]).every((b) => c.eqB[b].every((q) => q.v >= 0)) && (['low', 'mid', 'high'] as Band[]).every((b) => c.eqA[b].every((q, i, a) => i === 0 || q.v <= a[i - 1].v + 1e-9));
}

export const MAX_LIFT_DB = 6;
const smooth = (v: number[], w: number) => v.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - w); k <= Math.min(v.length - 1, i + w); k++) { s += v[k]; c++; } return s / c; });
/** Keep the level constant without touching a volume: as A's band leaves, B's same band is lifted by EQ so the band's predicted power stays what it was with both in.
 *  Lift is never below 0 dB and capped at MAX_LIFT_DB (B cannot supply what it does not contain). Energies are smoothed over +-8 beats so kicks do not pump the lane. */
export function compensate(c: MixCurves, A: { low: number[]; mid: number[]; high: number[] }, B: { low: number[]; mid: number[]; high: number[] }, maxLiftDb = MAX_LIFT_DB, C?: { low: number[]; mid: number[]; high: number[] }): MixCurves {
    const eqB: BandLanes = { low: [], mid: [], high: [] };
    for (const band of ['low', 'mid', 'high'] as Band[]) {
        const a = smooth(A[band], 8), b = smooth(B[band], 8), x = C ? smooth(C[band], 8) : null;
        eqB[band] = Array.from({ length: MIX_BEATS + 1 }, (_, i) => {
            const k = Math.min(i, MIX_BEATS - 1), gA = Math.pow(10, c.eqA[band][i].v / 10), cr = x ? x[k] : 0, target = a[k] + b[k] + 2 * cr, need = b[k] > 1e-12 ? (target - a[k] * gA - 2 * cr * Math.sqrt(gA)) / b[k] : 1;
            return { beat: i, v: Math.round(Math.max(0, Math.min(maxLiftDb, 10 * Math.log10(Math.max(need, 1)))) * 1000) / 1000 };
        });
    }
    return { ...c, eqB };
}
