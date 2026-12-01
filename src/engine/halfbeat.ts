import type { TransitionSpec } from './studio';

/** One-tap fix for a join the app could not verify. On real pairs where the two measuring bands lock half a beat apart, no measurement can
 *  pick a side without guessing, so the app says NOT VERIFIED and hands the correction to him instead: which beat of B lands on the blend start
 *  moves by half a beat, either way (bInBeat +-0.5), and the report re-measures so he can see it lock. Offered only where the app says not verified:
 *  a verified join gets the measured correction and never this. */
export const HALF_BEAT = 0.5;
export function shiftHalfBeat(spec: TransitionSpec, dir: 1 | -1): TransitionSpec {
    return { ...spec, bInBeat: (spec.bInBeat || 0) + dir * HALF_BEAT };
}
/** the label on the button, so the words match what the button does */
export const halfBeatLabel = (dir: 1 | -1) => (dir === 1 ? 'B +½ beat' : 'B −½ beat');
