// Play-path hand-over between the plain player and the stretch engine.
//
// The stretch engine's output is silent for its first ~45 ms and only reaches full level ~105 ms after the moment it was
// scheduled to start (measured on a steady tone, tests/browser/play-handover.py). So the stretch is scheduled to start
// HANDOVER_LEAD before the moment its first audible sample would otherwise land, and the plain player covers that ramp at
// full level; the hand-over is a short crossfade once the stretch is at full level. Overlapping the two paths across the
// ramp instead does not work: they carry the same material and cancel (measured down to -8.9 dB).
export const STRETCH_RAMP = 0.105;
export const HANDOVER_LEAD = 0.09;
export const HANDOVER_XFADE = 0.004;
export interface HandoverPlan {
    /** context time the stretch engine is scheduled to start emitting */
    outAt: number;
    /** source position the stretch engine must start from so it stays aligned with the plain player */
    input: number;
    /** context time the plain player starts fading out and the stretch path starts fading in */
    handOver: number;
    /** context time the crossfade ends (the plain player is silent from here) */
    fadeEnd: number;
}
/**
 * Plan the hand-over. `plainLead` is how long the plain player would have to run for its audio to reach the stretch
 * engine's first sample (STRETCH_INPUT_LATENCY / rate). The stretch content stays aligned with the plain player, so
 * moving `outAt` earlier only moves the ramp, never the audio.
 */
export function handoverPlan(now: number, plainLead: number, rate: number, anchorPos: number, duration: number): HandoverPlan {
    const outAt = Math.max(now + 0.005, now + plainLead - HANDOVER_LEAD), lead = outAt - now;
    const handOver = outAt + STRETCH_RAMP + 0.005;
    return { outAt, input: Math.min(anchorPos + lead * rate, duration - 0.001), handOver, fadeEnd: handOver + HANDOVER_XFADE };
}
