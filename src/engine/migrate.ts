// Non-destructive migration from legacy TransitionSpec (v1: curves, indep, fx, plugins, bassSwapBeat)
// to v2 AutomationLane[] while keeping ALL legacy fields intact and readable. Never deletes user data.

import type { TransitionSpec, CurvePoint } from './studio';
import { evalCurve, xfadeGains, eqDb, bassCompDb } from './studio';
import { newLaneId, type AutomationLane, type LanePoint } from './lanes';

export const SPEC_VERSION = 2;

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const round2 = (v: number) => Math.round(v * 100) / 100;

function sampleCurve(pts: CurvePoint[], len: number, map: (v: number) => number): LanePoint[] {
    const L = Math.max(1, Math.round(len));
    return Array.from({ length: L + 1 }, (_, i) => ({
        beat: i,
        value: round3(map(evalCurve(pts, i))),
        curve: 'linear',
    }));
}

/**
 * Migrate any legacy TransitionSpec (without `version: 2` / `lanes`) into a v2 spec with `lanes`.
 * Preserves `curves`, `fx`, `plugins`, `bassSwapBeat`, and all other fields verbatim.
 */
export function migrateTransitionSpec(spec: TransitionSpec): TransitionSpec {
    if (spec.version === SPEC_VERSION && Array.isArray(spec.lanes) && spec.lanes.length > 0) {
        return spec;
    }

    const L = Math.max(1, Math.round(spec.lengthBeats || 16));
    const lanes: AutomationLane[] = [];

    if (spec.curves?.indep) {
        const d = spec.curves.indep;
        lanes.push(
            { id: newLaneId('mig_volA'), deck: 'A', control: 'volume', points: sampleCurve(d.gainA, L, (v) => v), on: true },
            { id: newLaneId('mig_volB'), deck: 'B', control: 'volume', points: sampleCurve(d.gainB, L, (v) => v), on: true },
            { id: newLaneId('mig_lowA'), deck: 'A', control: 'lowEQ', points: sampleCurve(d.eqA.low, L, (v) => Math.max(-24, Math.min(6, v))), on: true },
            { id: newLaneId('mig_lowB'), deck: 'B', control: 'lowEQ', points: sampleCurve(d.eqB.low, L, (v) => Math.max(-24, Math.min(6, v))), on: true },
            { id: newLaneId('mig_midA'), deck: 'A', control: 'midEQ', points: sampleCurve(d.eqA.mid, L, (v) => Math.max(-24, Math.min(6, v))), on: true },
            { id: newLaneId('mig_midB'), deck: 'B', control: 'midEQ', points: sampleCurve(d.eqB.mid, L, (v) => Math.max(-24, Math.min(6, v))), on: true },
            { id: newLaneId('mig_hiA'), deck: 'A', control: 'highEQ', points: sampleCurve(d.eqA.high, L, (v) => Math.max(-24, Math.min(6, v))), on: true },
            { id: newLaneId('mig_hiB'), deck: 'B', control: 'highEQ', points: sampleCurve(d.eqB.high, L, (v) => Math.max(-24, Math.min(6, v))), on: true },
        );
    } else if (spec.curves) {
        const c = spec.curves;
        lanes.push(
            { id: newLaneId('mig_volA'), deck: 'A', control: 'volume', points: sampleCurve(c.xfade, L, (x) => xfadeGains(x).gA), on: true },
            { id: newLaneId('mig_volB'), deck: 'B', control: 'volume', points: sampleCurve(c.xfade, L, (x) => xfadeGains(x).gB), on: true },
        );

        if (spec.bassSwapBeat !== undefined) {
            const S = Math.max(1, Math.min(L, Math.round(spec.bassSwapBeat)));
            const lowA: LanePoint[] = [];
            const lowB: LanePoint[] = [];
            for (let i = 0; i < S; i++) {
                const gA = xfadeGains(evalCurve(c.xfade, i)).gA;
                lowA.push({ beat: i, value: round2(bassCompDb(gA)), curve: 'linear' });
                lowB.push({ beat: i, value: -24, curve: 'linear' });
            }
            const gBS = xfadeGains(evalCurve(c.xfade, S)).gB;
            lowA.push({ beat: S, value: -24, curve: 'step' });
            lowB.push({ beat: S, value: round2(bassCompDb(gBS)), curve: 'step' });
            for (let i = S + 1; i <= L; i++) {
                const gB = xfadeGains(evalCurve(c.xfade, i)).gB;
                lowA.push({ beat: i, value: -24, curve: 'linear' });
                lowB.push({ beat: i, value: round2(bassCompDb(gB)), curve: 'linear' });
            }
            lanes.push(
                { id: newLaneId('mig_lowA'), deck: 'A', control: 'lowEQ', points: lowA, on: true },
                { id: newLaneId('mig_lowB'), deck: 'B', control: 'lowEQ', points: lowB, on: true },
            );
        } else {
            lanes.push(
                { id: newLaneId('mig_lowA'), deck: 'A', control: 'lowEQ', points: sampleCurve(c.eqLow, L, (v) => eqDb(v).dBA), on: true },
                { id: newLaneId('mig_lowB'), deck: 'B', control: 'lowEQ', points: sampleCurve(c.eqLow, L, (v) => eqDb(v).dBB), on: true },
            );
        }

        lanes.push(
            { id: newLaneId('mig_midA'), deck: 'A', control: 'midEQ', points: sampleCurve(c.eqMid, L, (v) => eqDb(v).dBA), on: true },
            { id: newLaneId('mig_midB'), deck: 'B', control: 'midEQ', points: sampleCurve(c.eqMid, L, (v) => eqDb(v).dBB), on: true },
            { id: newLaneId('mig_hiA'), deck: 'A', control: 'highEQ', points: sampleCurve(c.eqHigh, L, (v) => eqDb(v).dBA), on: true },
            { id: newLaneId('mig_hiB'), deck: 'B', control: 'highEQ', points: sampleCurve(c.eqHigh, L, (v) => eqDb(v).dBB), on: true },
        );

        const hasFilter = c.filter.some((p) => Math.abs(p.v) > 0.005);
        if (hasFilter) {
            // Map legacy filter 0..1 into bipolar filter lanes (-v LP on A, +v HP on B)
            lanes.push(
                { id: newLaneId('mig_fltA'), deck: 'A', control: 'filter', points: sampleCurve(c.filter, L, (v) => -Math.max(0, Math.min(1, v))), on: true },
                { id: newLaneId('mig_fltB'), deck: 'B', control: 'filter', points: sampleCurve(c.filter, L, (v) => Math.max(0, Math.min(1, v))), on: true },
            );
        }
    }

    // Map legacy FxSlot[] into fxSend / fxParamK1 / fxParamK2 lanes
    if (Array.isArray(spec.fx)) {
        spec.fx.forEach((slot, idx) => {
            if (!slot || !slot.on || idx > 2) return;
            lanes.push(
                {
                    id: newLaneId(`mig_fxS${idx}`),
                    deck: 'both',
                    control: 'fxSend',
                    slot: idx,
                    points: [
                        { beat: 0, value: 0, curve: 'linear' },
                        { beat: Math.min(1, L), value: 0.35, curve: 'linear' },
                        { beat: L, value: 0.35, curve: 'linear' },
                    ],
                    on: true,
                },
                {
                    id: newLaneId(`mig_fxK1_${idx}`),
                    deck: 'both',
                    control: 'fxParamK1',
                    slot: idx,
                    points: [{ beat: 0, value: round3(slot.k1 / 100), curve: 'linear' }, { beat: L, value: round3(slot.k1 / 100), curve: 'linear' }],
                    on: true,
                },
                {
                    id: newLaneId(`mig_fxK2_${idx}`),
                    deck: 'both',
                    control: 'fxParamK2',
                    slot: idx,
                    points: [{ beat: 0, value: round3(slot.k2 / 100), curve: 'linear' }, { beat: L, value: round3(slot.k2 / 100), curve: 'linear' }],
                    on: true,
                },
            );
        });
    }

    // Map legacy PluginInstance[] into equivalent mixer automation lanes
    if (Array.isArray(spec.plugins)) {
        for (const p of spec.plugins) {
            if (!p || !p.on) continue;
            const deck = p.target === 'B' ? 'B' : 'A';
            const b0 = Math.max(0, Math.min(L, Math.round(p.startBeat)));
            const b1 = Math.max(b0 + 1, Math.min(L, Math.round(p.startBeat + p.lengthBeats)));
            const amt = Math.max(0, Math.min(1, p.amount / 100));
            const main = Math.max(0, Math.min(1, p.main / 100));
            const curve = p.curve === 'ease' ? 'ease' : p.curve === 'step' ? 'step' : 'linear';

            if (p.plugin === 'filterSweep') {
                const endVal = p.mode === 'hp' ? round3(0.35 + 0.65 * amt * main) : round3(-(0.35 + 0.65 * amt * (1 - main * 0.5)));
                lanes.push({
                    id: newLaneId('mig_plFlt'),
                    deck,
                    control: 'filter',
                    points: [{ beat: b0, value: 0, curve: 'linear' }, { beat: b1, value: endVal, curve }],
                    on: true,
                });
            } else if (p.plugin === 'echoOut' || p.plugin === 'delayThrow') {
                lanes.push({
                    id: newLaneId('mig_plEcho'),
                    deck,
                    control: 'fxSend',
                    slot: 0,
                    points: [{ beat: b0, value: 0, curve: 'linear' }, { beat: Math.min(b1, b0 + 1), value: round3(0.5 + 0.4 * amt), curve }, { beat: b1, value: 0, curve: 'linear' }],
                    on: true,
                });
            } else if (p.plugin === 'reverbWash' || p.plugin === 'freezeReverb') {
                lanes.push({
                    id: newLaneId('mig_plRev'),
                    deck,
                    control: 'fxSend',
                    slot: 1,
                    points: [{ beat: b0, value: 0, curve: 'linear' }, { beat: b1, value: round3(0.4 + 0.5 * amt), curve }],
                    on: true,
                });
            } else if (p.plugin === 'beatRepeat') {
                const slice = main < 0.34 ? 0.5 : main < 0.67 ? 0.25 : 0.125;
                lanes.push(
                    { id: newLaneId('mig_plLi'), deck, control: 'loopIn', points: [{ beat: 0, value: b0, curve: 'step' }, { beat: L, value: b0, curve: 'step' }], on: true },
                    { id: newLaneId('mig_plLp'), deck, control: 'loop', points: [{ beat: 0, value: 0, curve: 'step' }, { beat: b0, value: Math.max(0.25, slice), curve: 'step' }, { beat: b1, value: 0, curve: 'step' }], on: true },
                );
            } else if (p.plugin === 'vocalDip') {
                lanes.push({
                    id: newLaneId('mig_plMid'),
                    deck,
                    control: 'midEQ',
                    points: [{ beat: b0, value: 0, curve: 'linear' }, { beat: Math.min(b1, b0 + 2), value: round2(-(2 + 6 * main) * amt), curve }, { beat: b1, value: 0, curve: 'linear' }],
                    on: true,
                });
            }
        }
    }

    return {
        ...spec,
        version: SPEC_VERSION,
        lanes,
    };
}
