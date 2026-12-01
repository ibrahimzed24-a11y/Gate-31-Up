import { TransitionSpec, evalCurve, eqDb } from '../engine/studio';

/** Level (0..1, 1 = untouched) of one band of the outgoing track at a beat of the blend, from the EQ cut. Volume itself never moves. */
export function bandLevel(spec: TransitionSpec, lane: 'eqLow' | 'eqMid' | 'eqHigh', beat: number): number {
    const dB = eqDb(evalCurve(spec.curves[lane], beat)).dBA;
    return Math.min(1, Math.max(0, 1 + dB / 40));
}

/** which joins are shorter than the 64 bars he asked for (the outgoing track has no room left), so he can swap or reorder tracks */
export function shortJoinNote(joins: { lengthBeats: number }[]): string {
    const sh = joins.map((j, i) => ({ n: i + 1, bars: j.lengthBeats / 4 })).filter((x) => x.bars < 64);
    return sh.length ? 'Shorter than 64 bars: ' + sh.map((x) => `transition ${x.n} (${x.bars} bars)`).join(', ') + '. The outgoing track runs out first. Pick a longer track or another order to get the full 64.' : '';
}
