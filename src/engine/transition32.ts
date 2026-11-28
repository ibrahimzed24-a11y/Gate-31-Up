import type { CurvePoint, DeckCurves, TransitionCurves, TransitionSpec } from './studio';
// R25 The 32-bar transition (Ibrahim, 12:05am, WhatsApp via the parent). Fixed length: 32 bars = 128 beats, never shorter.
//  Bars 1-16:  track 2 starts on its first beat, its LOW closed, its volume rises gradually; at bar 16 both play, track 1 at full, track 2 at full volume with its low still closed.
//  Bars 17-32: track 1's mids and highs close gradually, fully closed by the end of bar 32.
//  Last beat of bar 32: lows swap: track 1 low closes, track 2 low opens.
// Judgement calls (his words leave them open, marked): the volume ramp and the close-down use a smooth S-curve; "closed" = -40 dB (the app's existing low-kill level); the swap is a 1/16-beat ramp starting at the START of the last beat of bar 32 (beat 127 of 128).
// Golden rule is NOT relaxed here: the whole 128-beat window must sit inside drum-backed spans of both tracks (see plainOnDrums / thirtyTwoBarOnDrums in autoset.ts).
export const BARS_32 = 32, BEATS_32 = BARS_32 * 4, CLOSED_DB = -40, SWAP_BEAT_32 = BEATS_32 - 1, SWAP_RAMP_BEATS = 1 / 16;
const ss = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const per = (f: (b: number) => number): CurvePoint[] => Array.from({ length: BEATS_32 + 1 }, (_, b) => ({ beat: b, v: Math.round(f(b) * 1000) / 1000 }));
export function deckCurves32(): DeckCurves {
    const flat = (v: number) => per(() => v);
    const swapDown: CurvePoint[] = [{ beat: 0, v: 0 }, { beat: SWAP_BEAT_32, v: 0 }, { beat: SWAP_BEAT_32 + SWAP_RAMP_BEATS, v: CLOSED_DB }, { beat: BEATS_32, v: CLOSED_DB }];
    const swapUp: CurvePoint[] = [{ beat: 0, v: CLOSED_DB }, { beat: SWAP_BEAT_32, v: CLOSED_DB }, { beat: SWAP_BEAT_32 + SWAP_RAMP_BEATS, v: 0 }, { beat: BEATS_32, v: 0 }];
    const close = per((b) => (b <= 64 ? 0 : CLOSED_DB * ss((b - 64) / 64)));
    return { gainA: flat(1), gainB: per((b) => ss(b / 64)), eqA: { low: swapDown, mid: close, high: close.map((p) => ({ ...p })) }, eqB: { low: swapUp, mid: flat(0), high: flat(0) } };
}
/** curves for a 32-bar blend. The old coupled lanes are filled with a harmless even blend so any screen that still reads them shows something sensible. */
export function curves32(): TransitionCurves {
    const lin = per((b) => b / BEATS_32);
    return { xfade: lin, eqLow: lin.map((p) => ({ ...p })), eqMid: lin.map((p) => ({ ...p })), eqHigh: lin.map((p) => ({ ...p })), filter: per(() => 0), indep: deckCurves32() };
}
/** write the 32-bar rule into a transition: fixed length, own lanes, no effect blocks, no coupled bass swap, no phrase gate */
export function apply32(spec: TransitionSpec): TransitionSpec {
    return { ...spec, lengthBeats: BEATS_32, slideBeats: 0, plugins: [], curves: curves32(), bassSwapBeat: undefined, ...({ gateHighs: false } as object), name: spec.name, kindTitle: '32-bar blend' };
}
