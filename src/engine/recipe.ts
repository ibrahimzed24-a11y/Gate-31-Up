import type { TransitionSpec, CurvePoint } from './studio';
import { helperOn } from './helpers';
// Default EQ recipe for a blend (research item 4): the base layer under every transition type. Pure curve maths, applied when spec.eqRecipe is true.
//  - lows: one hand-off on a bar line (bassSwapBeat), the incoming bass is cut until then
//  - highs: the incoming highs stay low at first and are open by the swap beat; the outgoing highs leave after that
//  - mids: the outgoing mids ease back early (from 10% to 60% of the blend), the incoming mids come in over the same span
// The lane value is the swap position (0 = A only, 1 = B only) and the EQ law is cubic: A cut = -24 * v^3, B cut = -24 * (1 - v)^3 dB.
const pts = (L: number, f: (b: number) => number): CurvePoint[] => Array.from({ length: L + 1 }, (_, b) => ({ beat: b, v: Math.round(Math.min(1, Math.max(0, f(b))) * 1000) / 1000 }));
export function recipeCurves(L: number, swapBeat: number): { eqLow: CurvePoint[]; eqMid: CurvePoint[]; eqHigh: CurvePoint[] } {
    const S = Math.max(1, Math.min(L, swapBeat));
    const sm = (u: number) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };
    return {
        eqLow: pts(L, (b) => sm((b - (S - 4)) / 8)), // two bars wide, centred on the swap beat (the Studio uses bassSwapBeat, the Arranger follows this lane): no sudden bass removal
        eqMid: pts(L, (b) => sm((b - 0.1 * L) / (0.5 * L))), // the outgoing mids start easing back at 10% and are gone by 60% of the blend; the incoming mids arrive over the same span
        eqHigh: pts(L, (b) => (b <= S ? 0.75 * sm(b / S) : 0.75 + 0.25 * sm((b - S) / Math.max(1, L - S)))), // B highs open by the swap beat; A highs leave after it
    };
}
export function applyEqRecipe<T extends Pick<TransitionSpec, 'lengthBeats' | 'curves' | 'bassSwapBeat'> & { eqRecipe?: boolean }>(spec: T): T {
    if (!helperOn(spec.eqRecipe, 'eqRecipe')) return spec;
    const L = Math.max(4, Math.round(spec.lengthBeats)), S = spec.bassSwapBeat ?? Math.max(4, Math.min(L - 4, Math.round(L / 2 / 4) * 4)), c = recipeCurves(L, S);
    return { ...spec, bassSwapBeat: S, curves: { ...spec.curves, ...c } };
}
