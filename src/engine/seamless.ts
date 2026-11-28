import type { TrackMeta } from './engine';
import type { TransitionCurves } from './studio';
export type Kind = 'outro-intro' | 'main-main' | 'breakdown-drop' | 'cue-cut' | 'energy-swap' | 'mashup';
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
    return { curves: { xfade: x, eqLow: x.map((p) => ({ ...p })), eqMid: x.map((p) => ({ ...p })), eqHigh: x.map((p) => ({ ...p })), filter: [{ beat: 0, v: 0 }, { beat: L, v: 0 }] }, bassSwapBeat: swapBeat };
}

