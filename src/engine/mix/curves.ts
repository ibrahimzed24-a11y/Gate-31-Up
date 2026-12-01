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
/** true when no gain lane moves and B's EQ never moves: the only thing that changes is A's EQ */
export function onlyEqCutsOnA(c: MixCurves): boolean {
    const flat = (p: CurvePoint[]) => p.every((q) => q.v === p[0].v);
    return flat(c.gainA) && flat(c.gainB) && flat(c.eqB.low) && flat(c.eqB.mid) && flat(c.eqB.high) && (['low', 'mid', 'high'] as Band[]).every((b) => c.eqA[b].every((q, i, a) => i === 0 || q.v <= a[i - 1].v + 1e-9));
}
