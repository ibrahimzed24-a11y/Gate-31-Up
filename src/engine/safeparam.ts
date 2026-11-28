/** A seek far into a set schedules the automation that sits before the seek point at a time below zero, and the browser throws on that (the click then did nothing). Times below zero are moved to zero: everything before the seek point collapses to the start, in order, so the value at the seek point is the same. */
let done = false;
export function clampParamTimes(): void {
    if (done || typeof AudioParam === 'undefined') return; done = true;
    const P = AudioParam.prototype as unknown as Record<string, (...a: number[]) => unknown>;
    for (const name of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime'] as const) {
        const orig = P[name]; if (!orig) continue;
        P[name] = function (this: AudioParam, a: number, t: number, ...rest: number[]) { return orig.call(this, a, t < 0 ? 0 : t, ...rest); };
    }
}
