import type { BeatGrid } from './beatgrid';

/** Bar 1 is the one thing the analyzer cannot settle on a real track: on all six of his tracks the downbeat confidence is 0.02-0.10,
 *  because the intro has no drum pattern to count bars from. The app must not guess silently, and it must not make him hunt for the fix:
 *  when the confidence is low it says so and points at the one-tap "Bar +1" button in the beatgrid editor (editGrid('bar'), saved with the track).
 *  Returns null when the analyzer is sure (0.3 and up) or when there is no grid yet. */
export const BAR_SURE = 0.3;
export function barOneHint(g: BeatGrid | undefined | null): string | null {
    if (!g || !g.beat_events || !g.beat_events.length) return null;
    const c = Math.max(0, Math.min(1, g.meter?.downbeat_confidence || 0));
    if (c >= BAR_SURE) return null;
    return `Beat 1 is ambiguous (${Math.round(c * 100)}% sure): if the bars start on the wrong beat, tap Bar +1.`;
}
