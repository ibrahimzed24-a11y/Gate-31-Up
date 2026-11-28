import type { TrackMeta } from './engine';
// Seamless blend helpers: bar-aligned starts, so the incoming track's bars and phrases land on the outgoing track's bar lines.
// Downbeats come from the measured beat grid (beat_in_bar 1) when it is confident. Otherwise from the constant grid anchored on the first beat.
export const LOW_KILL_DB = -40;
export interface Downbeats { times: number[]; measured: boolean }
export function downbeats(m: TrackMeta): Downbeats {
    const g = m.grid, times: number[] = [];
    if (g && g.overall_confidence >= 0.6 && g.beat_events.length >= 32) for (const b of g.beat_events) if (b.beat_in_bar === 1) times.push(b.time_seconds);
    if (times.length >= 4) return { times, measured: true };
    const bl = m.bpm > 0 ? 60 / m.bpm : 0; if (!(bl > 0)) return { times: [], measured: false };
    for (let t = m.firstBeat; t < m.duration; t += 4 * bl) times.push(t);
    return { times, measured: false };
}
/** the downbeat at or after t (tolerance: a point that is within tol seconds before a downbeat counts as on it) */
export function snapDownbeat(m: TrackMeta, t: number, tol: number): number | null {
    const d = downbeats(m).times; for (const x of d) if (x >= t - tol) return x; return null;
}
/** where the incoming deck starts: its first downbeat (the first phrase cue when the grid is trusted) */
export function incomingStart(m: TrackMeta): number { const d = downbeats(m).times; return d.length ? d[0] : m.firstBeat; }
