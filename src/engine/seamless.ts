import type { TrackMeta } from './engine';
import type { TransitionCurves } from './studio';
export type Kind = 'outro-intro' | 'main-main' | 'breakdown-drop' | 'cue-cut' | 'energy-swap' | 'mashup' | 'echo-out';
// Seamless blend helpers: bar-aligned starts, so the incoming track's bars and phrases land on the outgoing track's bar lines.
// Downbeats come from the measured beat grid (beat_in_bar 1) when it is confident. Otherwise from the constant grid anchored on the first beat.
export const LOW_KILL_DB = -40;
export interface Downbeats { times: number[]; measured: boolean; /** the bar line is trusted: measured with a clear downbeat, or set by the DJ (Bar +1 / Beat 1 here) */ sure: boolean }
export function downbeats(m: TrackMeta): Downbeats {
    const g = m.grid, times: number[] = [];
    if (g && g.overall_confidence >= 0.6 && g.beat_events.length >= 32) for (const b of g.beat_events) if (b.beat_in_bar === 1) times.push(b.time_seconds);
    const corrected = !!(g && g.user_corrections.length), sure = corrected || !!(g && g.meter.downbeat_confidence >= 0.25);
    if (times.length >= 4) return { times, measured: true, sure };
    const bl = m.bpm > 0 ? 60 / m.bpm : 0; if (!(bl > 0)) return { times: [], measured: false, sure: false };
    for (let t = m.firstBeat; t < m.duration; t += 4 * bl) times.push(t);
    return { times, measured: false, sure: corrected };
}
/** the downbeat at or after t (tolerance: a point that is within tol seconds before a downbeat counts as on it) */
export function snapDownbeat(m: TrackMeta, t: number, tol: number): number | null {
    const d = downbeats(m).times; for (const x of d) if (x >= t - tol) return x; return null;
}
/** where the incoming deck starts: its first downbeat (the first phrase cue when the grid is trusted) */
export function incomingStart(m: TrackMeta): number { const d = downbeats(m).times; return d.length ? d[0] : m.firstBeat; }

/** Curves and bass hand-off for a strategy. Rules (the seamless-mix concept, implemented, not advised):
 *  - volume crossfade is smooth (smoothstep, equal-power in the engine), shaped so it is exactly half-way at the bass swap beat;
 *  - mids and highs follow that crossfade, so hats, synths and vocals blend gradually;
 *  - the low band (kick + bass) does NOT blend: it hands off in one step on a bar line (bassSwapBeat), lifted by the crossfade compensation,
 *    so only one kick and one bassline are at full level at any moment and the bass level stays constant through the window. */
export function shapeFor(kind: Kind, lengthBeats: number, swapAt?: number): { curves: TransitionCurves; bassSwapBeat: number } {
    const L = Math.max(4, Math.round(lengthBeats));
    const swapBeat = swapAt !== undefined ? Math.max(4, Math.min(L - 4, Math.round(swapAt / 4) * 4)) : kind === 'breakdown-drop' ? Math.max(4, L - 4) : Math.round(L / 2 / 4) * 4;
    const k = Math.log(0.5) / Math.log(swapBeat / L); // t^k = 0.5 at the swap beat
    const x = Array.from({ length: L + 1 }, (_, i) => { const u = Math.pow(i / L, k); return { beat: i, v: u * u * (3 - 2 * u) }; });
    if (kind === 'main-main') return { curves: { xfade: x, eqLow: x.map((p) => ({ ...p })), eqMid: x.map((p) => ({ ...p })), eqHigh: x.map((p) => ({ ...p })), filter: [{ beat: 0, v: 0 }, { beat: L, v: 0 }] }, bassSwapBeat: swapBeat };
    // The other kinds each get their own drawn shape. These shapes are original, chosen by ear-less reasoning (not validated by listening).
    const ss = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
    const mk = (f: (u: number, i: number) => number) => Array.from({ length: L + 1 }, (_, i) => ({ beat: i, v: Math.round(Math.max(0, Math.min(1, f(i / L, i))) * 1000) / 1000 }));
    const step = (at: number, w: number) => mk((_u, i) => ss((i - (at - w)) / (2 * w)));
    const flat = mk(() => 0);
    let c: TransitionCurves, swapOut = swapBeat;
    if (kind === 'outro-intro') {
        // long and gentle: B creeps in, A is filtered away in the second half, the low end hands over once in the middle
        c = { xfade: mk((u) => ss(Math.pow(u, 1.35))), eqLow: step(swapBeat, 2), eqMid: mk((u) => ss(u)), eqHigh: mk((u) => ss(u / 0.6)), filter: mk((u) => 0.6 * Math.sin(Math.PI * u)) };
    } else if (kind === 'breakdown-drop') {
        // A builds with a rising filter, B is held back and lands in the last 4 beats
        const hold = Math.max(1, L - 4);
        c = { xfade: step(L - 2, 2), eqLow: step(L - 2, 1), eqMid: mk((u) => ss(Math.pow(u, 2.2))), eqHigh: mk((u) => ss(Math.pow(u, 2.2))), filter: mk((_u, i) => (i <= hold ? 0.8 * (i / hold) : 0)) };
    } else if (kind === 'echo-out') {
        // A's bands leave two beats before B arrives, and the echo send is open across that gap, so for those two beats the
        // only thing left of A is its repeats. Then B lands on the beat. (The send itself lives in the engine, not in curves.)
        const cut = Math.max(2, Math.round(L / 2) - 2), inAt = Math.max(cut + 1, Math.round(L / 2));
        c = { xfade: step(inAt, 1), eqLow: step(cut, 1), eqMid: step(cut, 1), eqHigh: step(cut, 1), filter: flat };
        // the low band leaves WITH the other two (at `cut`), not at the half-way bass swap: otherwise A's kick and bass are still at
        // full level through the gap the echo is supposed to fill, and they keep feeding the send for those two beats.
        swapOut = cut;
    } else if (kind === 'cue-cut') {
        // a near-instant cut in the middle, nothing else moves
        const m = L / 2; c = { xfade: step(m, 1), eqLow: step(m, 1), eqMid: step(m, 1), eqHigh: step(m, 1), filter: flat };
    } else if (kind === 'energy-swap') {
        // plain even handover, no filter
        const lin = mk((u) => u); c = { xfade: lin, eqLow: lin.map((q) => ({ ...q })), eqMid: lin.map((q) => ({ ...q })), eqHigh: lin.map((q) => ({ ...q })), filter: flat };
    } else {
        // mashup: B joins early and both play together, then A leaves; bass swaps once in the middle
        c = { xfade: mk((u) => 0.5 * ss(u * 2.2) + 0.5 * ss((u - 0.45) / 0.55)), eqLow: step(swapBeat, 1), eqMid: mk((u) => ss((u - 0.33) / 0.34)), eqHigh: mk((u) => ss((u - 0.5) / 0.5)), filter: flat };
    }
    return { curves: c, bassSwapBeat: swapOut };
}

