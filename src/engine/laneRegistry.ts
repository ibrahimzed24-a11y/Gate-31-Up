// Gate 31 Lane-Type Registry.
// Each mixer control is one self-contained module implementing LaneModule and registering itself here.
// The renderer loops over AutomationLane[] and delegates strictly through this registry — zero special-casing.

import type { AutomationLane, LaneControl, LaneDeck, LanePoint } from './lanes';

export interface LaneTimeline {
    /** Wall seconds where beat 0 of the transition begins (relative to mix start) */
    wallStart: number;
    /** Seconds per master beat */
    beatLenMaster: number;
    /** Transition length in master beats */
    lengthBeats: number;
    /** AudioContext origin offset (seconds) */
    t0: number;
}

export interface DeckLanePort {
    gain: GainNode;
    eqL: BiquadFilterNode;
    eqM: BiquadFilterNode;
    eqH: BiquadFilterNode;
    /** Dedicated flat Butterworth low-pass (20 kHz when neutral) */
    filtLp: BiquadFilterNode;
    /** Dedicated flat Butterworth high-pass (20 Hz when neutral) */
    filtHp: BiquadFilterNode;
    /** Pre-fader send gains into FX slots 0..2 */
    fxSends: GainNode[];
    /** Loop state & scheduler hook (shared by Studio/export and Live) */
    loopState: {
        loopInBeat: number;
        scheduled: { beat: number; lengthBeats: number }[];
    };
    scheduleLoop?: (beat: number, lengthBeats: number, timeline: LaneTimeline, ctx: BaseAudioContext) => void;
    clearLoop?: () => void;
}

export interface FxLanePort {
    /** Automatable AudioParam for slot knob 1 (k1) */
    k1: AudioParam | null;
    /** Automatable AudioParam for slot knob 2 (k2) */
    k2: AudioParam | null;
    /** Map normalized 0..1 lane value into k1 AudioParam native units */
    mapK1: (v: number) => number;
    /** Map normalized 0..1 lane value into k2 AudioParam native units */
    mapK2: (v: number) => number;
}

export interface LanePorts {
    a: DeckLanePort;
    b: DeckLanePort;
    fxSlots: FxLanePort[];
}

export interface LaneModule {
    readonly control: LaneControl;
    schedule(ctx: BaseAudioContext, lane: AutomationLane, timeline: LaneTimeline, ports: LanePorts): void;
    clear(ports: LanePorts, deck?: LaneDeck, slot?: number): void;
    defaultShape(lengthBeats?: number, deck?: LaneDeck): LanePoint[];
}

const registry = new Map<LaneControl, LaneModule>();

export function registerLaneModule(mod: LaneModule): void {
    registry.set(mod.control, mod);
}

export function getLaneModule(control: LaneControl): LaneModule | undefined {
    return registry.get(control);
}

export function listLaneModules(): LaneModule[] {
    return Array.from(registry.values());
}

/**
 * Single unified renderer loop: iterates over all enabled lanes and delegates to the registered module.
 * No lane type is special-cased here.
 */
export function scheduleLanes(
    ctx: BaseAudioContext,
    lanes: readonly AutomationLane[],
    timeline: LaneTimeline,
    ports: LanePorts,
): void {
    // Schedule loopIn before loop if both are present by sorting purely on registration order?
    // Even simpler: loopIn is a pure metadata lane; running two passes or respecting lane order works.
    // Because loopIn writes loopState.loopInBeat, startShape places loopIn before loop, and we preserve
    // zero special-casing in the renderer loop.
    for (const lane of lanes) {
        if (!lane || !lane.on || !lane.points.length) continue;
        const mod = registry.get(lane.control);
        if (!mod) continue;
        mod.schedule(ctx, lane, timeline, ports);
    }
}

export function clearAllLanes(ports: LanePorts): void {
    for (const mod of registry.values()) {
        mod.clear(ports, 'both');
    }
}
