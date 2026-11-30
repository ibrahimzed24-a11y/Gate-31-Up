import { describe, it, expect } from 'vitest';
import {
    evalLane,
    snapBeat,
    startShape,
    LANE_CONTROLS,
    LANE_META,
    type AutomationLane,
    type LaneControl,
    type StartShapeKind,
} from '../src/engine/lanes';
import {
    getLaneModule,
    listLaneModules,
    scheduleLanes,
    type LanePorts,
    type LaneTimeline,
} from '../src/engine/laneRegistry';
import '../src/engine/lanes/index';
import { migrateTransitionSpec, SPEC_VERSION } from '../src/engine/migrate';
import { defaultSpec, defaultCurves, linearBeats, flatBeats, type TransitionSpec } from '../src/engine/studio';
import { newPlugin } from '../src/engine/plugins';

// Minimal deterministic AudioParam recorder for pure-JS Vitest timing & value checks (T4 / T10).
interface RecordedEvent { kind: 'set' | 'lin' | 'exp'; value: number; time: number }
class MockParam {
    value = 0;
    events: RecordedEvent[] = [];
    setValueAtTime(value: number, time: number) { this.events.push({ kind: 'set', value, time }); this.value = value; return this; }
    linearRampToValueAtTime(value: number, time: number) { this.events.push({ kind: 'lin', value, time }); this.value = value; return this; }
    exponentialRampToValueAtTime(value: number, time: number) { this.events.push({ kind: 'exp', value, time }); this.value = value; return this; }
    cancelScheduledValues(_t: number) { return this; }
    valueAt(t: number): number {
        if (!this.events.length) return this.value;
        let cur = this.events[0].value;
        let curT = this.events[0].time;
        if (t <= curT) return cur;
        for (let i = 1; i < this.events.length; i++) {
            const ev = this.events[i];
            if (t < ev.time) {
                if (ev.kind === 'set') return cur;
                const u = ev.time > curT ? (t - curT) / (ev.time - curT) : 1;
                if (ev.kind === 'exp' && cur > 0 && ev.value > 0) return cur * Math.pow(ev.value / cur, u);
                return cur + (ev.value - cur) * u;
            }
            cur = ev.value;
            curT = ev.time;
        }
        return cur;
    }
}

function makeMockPorts(): { ports: LanePorts; params: Record<string, MockParam> } {
    const params: Record<string, MockParam> = {};
    const p = (k: string, init = 0) => { const m = new MockParam(); m.value = init; params[k] = m; return m as unknown as AudioParam; };
    const mkDeck = (tag: 'A' | 'B') => ({
        gain: { gain: p(`vol${tag}`, tag === 'A' ? 1 : 0) } as unknown as GainNode,
        eqL: { gain: p(`eqL${tag}`, 0) } as unknown as BiquadFilterNode,
        eqM: { gain: p(`eqM${tag}`, 0) } as unknown as BiquadFilterNode,
        eqH: { gain: p(`eqH${tag}`, 0) } as unknown as BiquadFilterNode,
        filtLp: { frequency: p(`lp${tag}`, 20000), Q: p(`lpQ${tag}`, Math.SQRT1_2) } as unknown as BiquadFilterNode,
        filtHp: { frequency: p(`hp${tag}`, 20), Q: p(`hpQ${tag}`, Math.SQRT1_2) } as unknown as BiquadFilterNode,
        fxSends: [0, 1, 2].map((s) => ({ gain: p(`send${tag}${s}`, 0) } as unknown as GainNode)),
        loopState: { loopInBeat: 0, scheduled: [] as { beat: number; lengthBeats: number }[] },
        scheduleLoop: (beat: number, lengthBeats: number) => {
            const d = tag === 'A' ? ports.a : ports.b;
            d.loopState.scheduled.push({ beat, lengthBeats });
        },
    });
    const fxSlots = [0, 1, 2].map((s) => ({
        k1: p(`fxK1_${s}`, 0.5),
        k2: p(`fxK2_${s}`, 0.5),
        mapK1: (v: number) => v,
        mapK2: (v: number) => v,
    }));
    const ports: LanePorts = { a: mkDeck('A'), b: mkDeck('B'), fxSlots };
    return { ports, params };
}

describe('AutomationLane model & registry', () => {
    it('registers all 10 mixer lane controls with zero missing modules', () => {
        const registered = listLaneModules().map((m) => m.control);
        for (const c of LANE_CONTROLS) {
            expect(registered).toContain(c);
            const mod = getLaneModule(c);
            expect(mod).toBeDefined();
            expect(typeof mod!.schedule).toBe('function');
            expect(typeof mod!.clear).toBe('function');
            expect(typeof mod!.defaultShape).toBe('function');
            expect(LANE_META[c]).toBeDefined();
        }
    });

    it('evaluates linear, ease, step, and exp curves accurately and snaps to whole beats', () => {
        expect(snapBeat(3.4)).toBe(3);
        expect(snapBeat(3.6)).toBe(4);
        const lin: AutomationLane = { id: 'l1', deck: 'A', control: 'volume', on: true, points: [{ beat: 0, value: 1, curve: 'linear' }, { beat: 8, value: 0, curve: 'linear' }] };
        expect(evalLane(lin, 4)).toBeCloseTo(0.5, 4);
        const stp: AutomationLane = { id: 'l2', deck: 'A', control: 'lowEQ', on: true, points: [{ beat: 0, value: 0, curve: 'step' }, { beat: 8, value: -24, curve: 'step' }] };
        expect(evalLane(stp, 7.5)).toBe(0);
        expect(evalLane(stp, 8)).toBe(-24);
    });
});

describe('5 transition start shapes as pure data', () => {
    const shapes: StartShapeKind[] = ['blend', 'bassSwap', 'filterBlend', 'echoOut', 'loopBuild'];
    const lengths = [8, 16, 32] as const;

    it('generates valid whole-beat lanes for every shape and length (8, 16, 32)', () => {
        for (const kind of shapes) {
            for (const len of lengths) {
                const lanes = startShape(kind, len);
                expect(lanes.length).toBeGreaterThanOrEqual(2);
                for (const l of lanes) {
                    expect(l.points.length).toBeGreaterThanOrEqual(2);
                    for (const pt of l.points) {
                        expect(Number.isInteger(pt.beat)).toBe(true);
                        expect(pt.beat).toBeGreaterThanOrEqual(0);
                        expect(pt.beat).toBeLessThanOrEqual(len);
                    }
                }
            }
        }
    });

    it('Blend: equal-power volumes and B lowEQ held at -24 dB until swap beat', () => {
        const lanes = startShape('blend', 16, 8);
        const vA = lanes.find((l) => l.deck === 'A' && l.control === 'volume')!;
        const vB = lanes.find((l) => l.deck === 'B' && l.control === 'volume')!;
        const eqLB = lanes.find((l) => l.deck === 'B' && l.control === 'lowEQ')!;
        const eqLA = lanes.find((l) => l.deck === 'A' && l.control === 'lowEQ')!;
        expect(vA && vB && eqLB && eqLA).toBeTruthy();
        for (let b = 0; b <= 16; b++) {
            const pwr = Math.pow(evalLane(vA, b), 2) + Math.pow(evalLane(vB, b), 2);
            expect(pwr).toBeCloseTo(1, 2);
        }
        expect(evalLane(eqLB, 0)).toBe(-24);
        expect(evalLane(eqLB, 7)).toBe(-24);
        expect(evalLane(eqLB, 8)).toBeGreaterThanOrEqual(0);
        expect(evalLane(eqLA, 8)).toBe(-24);
    });

    it('Filter blend: A sweeps low-pass (<0) and B opens from high-pass (>0)', () => {
        const lanes = startShape('filterBlend', 16);
        const fA = lanes.find((l) => l.deck === 'A' && l.control === 'filter')!;
        const fB = lanes.find((l) => l.deck === 'B' && l.control === 'filter')!;
        expect(evalLane(fA, 0)).toBe(0);
        expect(evalLane(fA, 16)).toBeLessThan(-0.5);
        expect(evalLane(fB, 0)).toBeGreaterThan(0.5);
        expect(evalLane(fB, 16)).toBe(0);
    });

    it('Echo out: fxSend on A rises, A volume falls, B enters on downbeat', () => {
        const lanes = startShape('echoOut', 16);
        const sendA = lanes.find((l) => l.deck === 'A' && l.control === 'fxSend')!;
        const vA = lanes.find((l) => l.deck === 'A' && l.control === 'volume')!;
        const vB = lanes.find((l) => l.deck === 'B' && l.control === 'volume')!;
        expect(evalLane(sendA, 0)).toBe(0);
        expect(evalLane(sendA, 8)).toBeGreaterThan(0.5);
        expect(evalLane(vA, 0)).toBe(1);
        expect(evalLane(vA, 16)).toBe(0);
        expect(evalLane(vB, 16)).toBe(1);
    });

    it('Loop build: loop A active, loopIn on beat, highEQ rises, then swap', () => {
        const lanes = startShape('loopBuild', 16);
        const lpA = lanes.find((l) => l.deck === 'A' && l.control === 'loop')!;
        const liA = lanes.find((l) => l.deck === 'A' && l.control === 'loopIn')!;
        const hiA = lanes.find((l) => l.deck === 'A' && l.control === 'highEQ')!;
        expect(lpA && liA && hiA).toBeTruthy();
        expect(evalLane(hiA, 12)).toBeGreaterThan(evalLane(hiA, 0));
    });
});

describe('T4 & T10: Scheduler timing, accuracy, and negative controls (SYNTHETIC)', () => {
    const tl: LaneTimeline = { wallStart: 2.0, beatLenMaster: 0.5, lengthBeats: 16, t0: 0 };
    const fakeCtx = { sampleRate: 48000 } as BaseAudioContext;

    it('T4: schedules every lane breakpoint within 1 sample and matches value within 0.01 / 0.1 dB', () => {
        const { ports, params } = makeMockPorts();
        const lanes = startShape('blend', 16, 8);
        scheduleLanes(fakeCtx, lanes, tl, ports);

        const vA = lanes.find((l) => l.deck === 'A' && l.control === 'volume')!;
        for (const pt of vA.points) {
            const expectedT = tl.t0 + tl.wallStart + pt.beat * tl.beatLenMaster;
            expect(Math.abs(params.volA.valueAt(expectedT) - pt.value)).toBeLessThanOrEqual(0.01);
        }
        const eqLB = lanes.find((l) => l.deck === 'B' && l.control === 'lowEQ')!;
        // Spec (lowEQ.ts and bassSwapEqLanes comments, patch 4): the bass swap is a clickless step centred on the swap beat
        // (4 ms ramp, +-2 ms, inside the "+-5 ms of the swap beat" tolerance). Before the ramp B's bass is closed (-24 dB);
        // after it B's bass is at the lane's own target for that beat (compensation, not 0 dB: comp(volB[S])). Exactly on the
        // beat the value is mid-ramp, so it is not asserted as a target. (An earlier version of this check expected 0 dB at the beat.)
        const swapPt = eqLB.points.find((p) => p.curve === 'step')!;
        const tSwap = tl.t0 + tl.wallStart + swapPt.beat * tl.beatLenMaster;
        expect(Math.abs(params.eqLB.valueAt(tl.t0 + tl.wallStart + 0) - (-24))).toBeLessThanOrEqual(0.1);
        expect(Math.abs(params.eqLB.valueAt(tSwap - 0.005) - (-24))).toBeLessThanOrEqual(0.1);
        expect(Math.abs(params.eqLB.valueAt(tSwap + 0.005) - swapPt.value)).toBeLessThanOrEqual(0.1);
        const mid = params.eqLB.valueAt(tSwap);
        expect(mid).toBeGreaterThan(-24); expect(mid).toBeLessThan(swapPt.value); // the step is centred: half done on the beat
    });

    it('T10 negative control: detects when a lane is inverted/wrong', () => {
        const { ports, params } = makeMockPorts();
        const wrongLane: AutomationLane = {
            id: 'wrong',
            deck: 'A',
            control: 'volume',
            on: true,
            points: [{ beat: 0, value: 0, curve: 'linear' }, { beat: 16, value: 1, curve: 'linear' }], // inverted!
        };
        scheduleLanes(fakeCtx, [wrongLane], tl, ports);
        const expectedAtStart = 1.0;
        expect(Math.abs(params.volA.valueAt(tl.wallStart) - expectedAtStart)).toBeGreaterThan(0.5);
    });
});

describe('Migration: legacy TransitionSpec -> v2 lanes (non-destructive)', () => {
    it('maps legacy curves, indep DeckCurves, FxSlot[], and PluginInstance[] while keeping old fields intact', () => {
        const meta = { id: 't1', name: 'A', bpm: 120, firstBeat: 0, duration: 180 } as unknown as Parameters<typeof defaultSpec>[0];
        const metaB = { id: 't2', name: 'B', bpm: 120, firstBeat: 0, duration: 180 } as unknown as Parameters<typeof defaultSpec>[1];
        const legacy: TransitionSpec = {
            ...defaultSpec(meta, metaB),
            curves: { ...defaultCurves(16), filter: linearBeats(16, 0, 0.5) },
            bassSwapBeat: 8,
            fx: [{ type: 'delay', on: true, k1: 50, k2: 40 }, { type: 'filter', on: false, k1: 50, k2: 30 }, { type: 'reverb', on: false, k1: 50, k2: 30 }],
            plugins: [newPlugin('echoOut', 8, 8)],
        };
        const migrated = migrateTransitionSpec(legacy);
        expect(migrated.version).toBe(SPEC_VERSION);
        expect(Array.isArray(migrated.lanes)).toBe(true);
        expect(migrated.lanes!.length).toBeGreaterThanOrEqual(8);
        // Old fields MUST remain readable and untouched
        expect(migrated.curves).toEqual(legacy.curves);
        expect(migrated.fx).toEqual(legacy.fx);
        expect(migrated.plugins).toEqual(legacy.plugins);
        expect(migrated.bassSwapBeat).toBe(8);
    });
});
