// Shared clickless, sample-accurate AudioParam automation helper for lane modules.
// Every breakpoint lands at exact master-beat time (t0 + wallStart + beat * beatLenMaster),
// and 'step' transitions use a micro-ramp (4 ms gain / 10 ms EQ) ending on the beat so there
// is no sample-to-sample click while the target value is exact on the beat.

import { interpSegment, type LanePoint } from '../lanes';
import type { DeckLanePort, LanePorts, LaneTimeline } from '../laneRegistry';
import type { LaneDeck } from '../lanes';

export function targetDecks(ports: LanePorts, deck: LaneDeck): DeckLanePort[] {
    if (deck === 'A') return [ports.a];
    if (deck === 'B') return [ports.b];
    return [ports.a, ports.b];
}

export interface ScheduleParamOpts {
    /** Micro-ramp seconds used for 'step' curves to prevent clicks (default 0.004 s) */
    stepRampSec?: number;
    /** Center the step ramp on the target beat (used by lowEQ bass swap so 50% crossover lands within +-2 ms of beat) */
    centerStep?: boolean;
    /** Use exponentialRampToValueAtTime when true (frequencies > 0) */
    exponential?: boolean;
    /** Map lane value into AudioParam native units */
    map?: (v: number) => number;
    /** Subdivisions per segment for nonlinear 'ease' / 'exp' curves (default 8) */
    substeps?: number;
}

export function scheduleParamFromPoints(
    param: AudioParam,
    points: readonly LanePoint[],
    tl: LaneTimeline,
    opts: ScheduleParamOpts = {},
): void {
    if (!points.length) return;
    const pts = [...points].sort((a, b) => a.beat - b.beat);
    const map = opts.map ?? ((v: number) => v);
    const stepRamp = opts.stepRampSec ?? 0.004;
    const exp = !!opts.exponential;
    const substeps = opts.substeps ?? 8;
    const timeOf = (beat: number) => Math.max(0, tl.t0 + tl.wallStart + beat * tl.beatLenMaster);

    const safe = (v: number) => {
        const m = map(v);
        return exp ? Math.max(1e-4, m) : m;
    };

    const tStart = timeOf(pts[0].beat);
    const v0 = safe(pts[0].value);
    param.setValueAtTime(v0, 0);
    if (tStart > 0) param.setValueAtTime(v0, tStart);

    for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const tPrev = timeOf(prev.beat);
        const tCurr = timeOf(curr.beat);
        const vPrev = safe(prev.value);
        const vCurr = safe(curr.value);

        if (tCurr <= tPrev + 1e-6) {
            param.setValueAtTime(vCurr, tCurr);
            continue;
        }

        if (curr.curve === 'step') {
            const half = opts.centerStep ? stepRamp * 0.5 : stepRamp;
            const rampStart = Math.max(tPrev, tCurr - half);
            const rampEnd = opts.centerStep ? tCurr + stepRamp * 0.5 : tCurr;
            if (rampStart > tPrev) param.setValueAtTime(vPrev, rampStart);
            if (exp) param.exponentialRampToValueAtTime(vCurr, rampEnd);
            else param.linearRampToValueAtTime(vCurr, rampEnd);
        } else if (curr.curve === 'linear') {
            if (exp) param.exponentialRampToValueAtTime(vCurr, tCurr);
            else param.linearRampToValueAtTime(vCurr, tCurr);
        } else {
            // 'ease' or 'exp': subdivide smoothly so Web Audio follows the curve closely
            const n = Math.max(2, substeps);
            for (let k = 1; k <= n; k++) {
                const u = k / n;
                const tk = tPrev + (tCurr - tPrev) * u;
                const vk = safe(interpSegment(prev, curr, u));
                if (exp) param.exponentialRampToValueAtTime(vk, tk);
                else param.linearRampToValueAtTime(vk, tk);
            }
        }
    }
}
