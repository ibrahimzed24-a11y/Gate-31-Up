/**
 * Timing rule for starting the Studio set at a clicked position.
 * The set is built first (decode is cached, stretch and nodes take seconds on long tracks) and every
 * gain and effect curve is scheduled at absolute audio-clock times from the start time T.
 * If the build ends after T, the sources start late but the curves do not: the audio lags its own
 * automation by the build time and can come out silent or wrong (a seek inside a transition).
 * So a build that finished after T is thrown away and rebuilt with a start time further ahead,
 * sized from the measured build time.
 */
export function leadSeconds(lastBuildMs: number, tries: number, handoff: boolean): number {
    const est = lastBuildMs > 0 ? lastBuildMs * 1.2 / 1000 + 0.2 : handoff ? 0.5 : 0.1;
    // the measured build time is already the right size: do NOT double it on the second try (that made the audio start 2x the build time later,
    // seconds of silence while the status said Playing). Only a third and fourth try, after the build time itself grew, add margin.
    return Math.min(30, Math.max(handoff ? 0.3 : 0.1, est) * Math.max(1, tries - 1));
}
/** true when the build ended after its start time, so its curves are already behind the audio clock */
export function builtLate(now: number, startAt: number): boolean {
    return now > startAt - 0.01;
}
