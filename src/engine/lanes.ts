// Gate 31 Mixer Automation Lane Model & Start Shapes (pure data, zero Web Audio nodes).
// A transition is mixer automation over the mixer's own controls. Positions are in MASTER BEATS
// from the start of the transition so they follow the beat grid and survive tempo changes.

export type LaneDeck = 'A' | 'B' | 'both';
export type LaneCurve = 'linear' | 'ease' | 'step' | 'exp';

export type LaneControl =
    | 'volume'
    | 'lowEQ'
    | 'midEQ'
    | 'highEQ'
    | 'filter'
    | 'loop'
    | 'loopIn'
    | 'fxSend'
    | 'fxParamK1'
    | 'fxParamK2';

export const LANE_CONTROLS: readonly LaneControl[] = [
    'volume',
    'lowEQ',
    'midEQ',
    'highEQ',
    'filter',
    'loop',
    'loopIn',
    'fxSend',
    'fxParamK1',
    'fxParamK2',
] as const;

export interface LanePoint {
    /** Master beats from the start of the transition */
    beat: number;
    /** Value in control-native units (see LANE_META) */
    value: number;
    /** Interpolation segment shape from previous point into this point */
    curve: LaneCurve;
}

export interface AutomationLane {
    id: string;
    deck: LaneDeck;
    control: LaneControl;
    /** FX slot index (0..2) for fxSend, fxParamK1, fxParamK2 */
    slot?: number;
    points: LanePoint[];
    on: boolean;
}

export interface LaneControlMeta {
    control: LaneControl;
    plainName: string;
    min: number;
    max: number;
    defaultValue: number;
    unit: string;
    step: number;
    format: (v: number) => string;
}

export const LOOP_LENGTHS = [0, 0.25, 0.5, 1, 2, 4] as const;

export function filterValueToHz(v: number): { mode: 'lp' | 'off' | 'hp'; hz: number } {
    const c = Math.max(-1, Math.min(1, v));
    if (Math.abs(c) < 0.005) return { mode: 'off', hz: 0 };
    if (c < 0) {
        // -1 -> 250 Hz, 0 -> 20000 Hz (log sweep)
        const f = -c;
        return { mode: 'lp', hz: 20000 * Math.pow(250 / 20000, f) };
    }
    // 0 -> 20 Hz, +1 -> 2000 Hz (log sweep)
    return { mode: 'hp', hz: 20 * Math.pow(2000 / 20, c) };
}

export const LANE_META: Record<LaneControl, LaneControlMeta> = {
    volume: {
        control: 'volume',
        plainName: 'Volume',
        min: 0,
        max: 1,
        defaultValue: 1,
        unit: '%',
        step: 0.01,
        format: (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`,
    },
    lowEQ: {
        control: 'lowEQ',
        plainName: 'Bass',
        min: -24,
        max: 6,
        defaultValue: 0,
        unit: 'dB',
        step: 0.5,
        format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`,
    },
    midEQ: {
        control: 'midEQ',
        plainName: 'Mid',
        min: -24,
        max: 6,
        defaultValue: 0,
        unit: 'dB',
        step: 0.5,
        format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`,
    },
    highEQ: {
        control: 'highEQ',
        plainName: 'High',
        min: -24,
        max: 6,
        defaultValue: 0,
        unit: 'dB',
        step: 0.5,
        format: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`,
    },
    filter: {
        control: 'filter',
        plainName: 'Filter',
        min: -1,
        max: 1,
        defaultValue: 0,
        unit: 'LP/HP',
        step: 0.02,
        format: (v) => {
            const f = filterValueToHz(v);
            if (f.mode === 'off') return 'Off';
            const hz = f.hz >= 1000 ? `${(f.hz / 1000).toFixed(1)} kHz` : `${Math.round(f.hz)} Hz`;
            return `${f.mode === 'lp' ? 'LP' : 'HP'} ${hz}`;
        },
    },
    loop: {
        control: 'loop',
        plainName: 'Loop',
        min: 0,
        max: 4,
        defaultValue: 0,
        unit: 'beats',
        step: 0.25,
        format: (v) => {
            if (v <= 0) return 'Off';
            if (v === 0.25) return '1/4 beat';
            if (v === 0.5) return '1/2 beat';
            return `${v} ${v === 1 ? 'beat' : 'beats'}`;
        },
    },
    loopIn: {
        control: 'loopIn',
        plainName: 'Loop Start',
        min: 0,
        max: 64,
        defaultValue: 0,
        unit: 'beat',
        step: 1,
        format: (v) => `Beat ${Math.round(v)}`,
    },
    fxSend: {
        control: 'fxSend',
        plainName: 'FX Send',
        min: 0,
        max: 1,
        defaultValue: 0,
        unit: '%',
        step: 0.01,
        format: (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`,
    },
    fxParamK1: {
        control: 'fxParamK1',
        plainName: 'FX Knob 1',
        min: 0,
        max: 1,
        defaultValue: 0.5,
        unit: '%',
        step: 0.01,
        format: (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`,
    },
    fxParamK2: {
        control: 'fxParamK2',
        plainName: 'FX Knob 2',
        min: 0,
        max: 1,
        defaultValue: 0.5,
        unit: '%',
        step: 0.01,
        format: (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`,
    },
};

export function laneLabel(lane: Pick<AutomationLane, 'deck' | 'control' | 'slot'>): string {
    const base = LANE_META[lane.control].plainName;
    const slotTag = lane.slot !== undefined && (lane.control === 'fxSend' || lane.control === 'fxParamK1' || lane.control === 'fxParamK2')
        ? ` ${lane.slot + 1}`
        : '';
    const deckTag = lane.deck === 'both' ? '' : ` ${lane.deck}`;
    return `${base}${slotTag}${deckTag}`;
}

export function snapBeat(beat: number, step = 1): number {
    if (!(step > 0)) return beat;
    return Math.round(beat / step) * step;
}

export function clampLaneValue(control: LaneControl, v: number): number {
    const m = LANE_META[control];
    return Math.max(m.min, Math.min(m.max, v));
}

export function interpSegment(a: LanePoint, b: LanePoint, u: number): number {
    const t = Math.max(0, Math.min(1, u));
    if (b.curve === 'step') return t < 1 ? a.value : b.value;
    if (b.curve === 'ease') {
        const s = t * t * (3 - 2 * t);
        return a.value + (b.value - a.value) * s;
    }
    if (b.curve === 'exp') {
        if (a.value > 0 && b.value > 0) return a.value * Math.pow(b.value / a.value, t);
        const s = t * t;
        return a.value + (b.value - a.value) * s;
    }
    return a.value + (b.value - a.value) * t;
}

/** Pure evaluation of an AutomationLane at any master beat position. */
export function evalLane(lane: Pick<AutomationLane, 'points' | 'control'>, beat: number): number {
    const pts = lane.points;
    if (!pts.length) return LANE_META[lane.control].defaultValue;
    const s = [...pts].sort((a, b) => a.beat - b.beat);
    if (beat <= s[0].beat) return s[0].value;
    if (beat >= s[s.length - 1].beat) return s[s.length - 1].value;
    for (let i = 0; i < s.length - 1; i++) {
        const a = s[i], b = s[i + 1];
        if (beat >= a.beat && beat <= b.beat) {
            if (b.beat <= a.beat) return b.value;
            return interpSegment(a, b, (beat - a.beat) / (b.beat - a.beat));
        }
    }
    return s[s.length - 1].value;
}

// ---------- 5 transition start shapes as pure data ----------
export type StartShapeKind = 'blend' | 'bassSwap' | 'filterBlend' | 'echoOut' | 'loopBuild';
export const START_SHAPE_LENGTHS = [256] as const;
export type StartShapeLength = (typeof START_SHAPE_LENGTHS)[number];

export const START_SHAPE_LABELS: Record<StartShapeKind, string> = {
    blend: 'Blend',
    bassSwap: 'Bass swap',
    filterBlend: 'Filter blend',
    echoOut: 'Echo out',
    loopBuild: 'Loop build',
};

let luid = 0;
export const newLaneId = (prefix = 'ln') => `${prefix}_${(++luid).toString(36)}`;

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Equal-power crossfade points on integer beats 0..L */
function eqPowerVolumeLanes(len: number): [LanePoint[], LanePoint[]] {
    const a: LanePoint[] = [];
    const b: LanePoint[] = [];
    for (let i = 0; i <= len; i++) {
        const u = i / len;
        a.push({ beat: i, value: 1, curve: 'linear' });
        b.push({ beat: i, value: 1, curve: 'linear' });
    }
    return [a, b];
}

/** Compensated single-bassline lowEQ lanes: keeps sub/bass (<150 Hz) level flat across volume fade, flipping at swapBeat. */
function bassSwapEqLanes(len: number, swapBeat: number, volA: LanePoint[], volB: LanePoint[]): [LanePoint[], LanePoint[]] {
    const S = Math.max(1, Math.min(len - 1, Math.round(swapBeat)));
    const comp = (g: number) => round2(Math.min(6, Math.max(0, -20 * Math.log10(Math.max(0.5, g)))));
    const a: LanePoint[] = [];
    const b: LanePoint[] = [];
    for (let i = 0; i < S; i++) {
        a.push({ beat: i, value: comp(volA[i]?.value ?? 1), curve: 'linear' });
        b.push({ beat: i, value: -40, curve: 'linear' });
    }
    // Step at S (10 ms clickless ramp executed by lowEQ module)
    a.push({ beat: S, value: -40, curve: 'step' });
    b.push({ beat: S, value: comp(volB[S]?.value ?? 0.707), curve: 'step' });
    for (let i = S + 1; i <= len; i++) {
        a.push({ beat: i, value: -40, curve: 'linear' });
        b.push({ beat: i, value: comp(volB[i]?.value ?? 1), curve: 'linear' });
    }
    return [a, b];
}

/**
 * Generate the 5 transition start shapes as pure AutomationLane[] data.
 * Lengths: 8, 16, or 32 beats (other positive lengths snap to integer beats). All positions snap to whole beats.
 */
/** No-dip rule (Ibrahim 8:10 PM): volume lanes of every shape stay flat 1; the leaving deck's mids and highs close through EQ in the second half. */
export function startShape(kind: StartShapeKind, lengthBeats: number = 16, swapBeat?: number): AutomationLane[] {
    const lanes = startShapeRaw(kind, lengthBeats, swapBeat);
    const L = Math.max(4, Math.round(lengthBeats)), half = Math.round(L / 2);
    const close = (c: 'midEQ' | 'highEQ', id: string): AutomationLane => ({ id: newLaneId(id), deck: 'A', control: c, on: true, points: [{ beat: 0, value: 0, curve: 'linear' }, { beat: half, value: 0, curve: 'linear' }, { beat: L, value: -40, curve: 'ease' }] });
    for (const c of ['midEQ', 'highEQ'] as const) if (!lanes.some((l) => l.deck === 'A' && l.control === c)) lanes.push(close(c, c === 'midEQ' ? 'midA' : 'hiA'));
    return lanes;
}
function startShapeRaw(kind: StartShapeKind, lengthBeats: number = 16, swapBeat?: number): AutomationLane[] {
    const L = Math.max(4, Math.round(lengthBeats));
    const S = Math.max(1, Math.min(L - 1, Math.round(swapBeat ?? L / 2)));

    if (kind === 'blend') {
        const [vA, vB] = eqPowerVolumeLanes(L);
        const [lA, lB] = bassSwapEqLanes(L, S, vA, vB);
        return [
            { id: newLaneId('volA'), deck: 'A', control: 'volume', points: vA, on: true },
            { id: newLaneId('volB'), deck: 'B', control: 'volume', points: vB, on: true },
            { id: newLaneId('lowA'), deck: 'A', control: 'lowEQ', points: lA, on: true },
            { id: newLaneId('lowB'), deck: 'B', control: 'lowEQ', points: lB, on: true },
        ];
    }

    if (kind === 'bassSwap') {
        // Volumes overlap broadly (equal-power) while lowEQ swaps in one clean step at S
        const [vA, vB] = eqPowerVolumeLanes(L);
        const [lA, lB] = bassSwapEqLanes(L, S, vA, vB);
        return [
            { id: newLaneId('volA'), deck: 'A', control: 'volume', points: vA, on: true },
            { id: newLaneId('volB'), deck: 'B', control: 'volume', points: vB, on: true },
            { id: newLaneId('lowA'), deck: 'A', control: 'lowEQ', points: lA, on: true },
            { id: newLaneId('lowB'), deck: 'B', control: 'lowEQ', points: lB, on: true },
        ];
    }

    if (kind === 'filterBlend') {
        const [vA, vB] = eqPowerVolumeLanes(L);
        const fA: LanePoint[] = [
            { beat: 0, value: 0, curve: 'linear' },
            { beat: S, value: -0.35, curve: 'ease' },
            { beat: L, value: -0.8, curve: 'ease' },
        ];
        const fB: LanePoint[] = [
            { beat: 0, value: 0.75, curve: 'linear' },
            { beat: S, value: 0.3, curve: 'ease' },
            { beat: L, value: 0, curve: 'ease' },
        ];
        return [
            { id: newLaneId('volA'), deck: 'A', control: 'volume', points: vA, on: true },
            { id: newLaneId('volB'), deck: 'B', control: 'volume', points: vB, on: true },
            { id: newLaneId('fltA'), deck: 'A', control: 'filter', points: fA, on: true },
            { id: newLaneId('fltB'), deck: 'B', control: 'filter', points: fB, on: true },
        ];
    }

    if (kind === 'echoOut') {
        // fxSend (delay slot 0) on A rises, A volume falls, B comes in on the downbeat S
        const sendPeak = Math.max(1, Math.min(L - 1, Math.round(L * 0.5)));
        const vA: LanePoint[] = [];
        const vB: LanePoint[] = [];
        for (let i = 0; i <= L; i++) {
            const u = i / L;
            vA.push({ beat: i, value: 1, curve: 'linear' });
            vB.push({ beat: i, value: 1, curve: 'linear' });
        }
        const [lA, lB] = bassSwapEqLanes(L, S, vA, vB);
        return [
            { id: newLaneId('volA'), deck: 'A', control: 'volume', points: vA, on: true },
            { id: newLaneId('volB'), deck: 'B', control: 'volume', points: vB, on: true },
            { id: newLaneId('lowA'), deck: 'A', control: 'lowEQ', points: lA, on: true },
            { id: newLaneId('lowB'), deck: 'B', control: 'lowEQ', points: lB, on: true },
            {
                id: newLaneId('sndA'),
                deck: 'A',
                control: 'fxSend',
                slot: 0,
                points: [
                    { beat: 0, value: 0, curve: 'linear' },
                    { beat: sendPeak, value: 0.75, curve: 'ease' },
                    { beat: L, value: 0, curve: 'linear' },
                ],
                on: true,
            },
            {
                id: newLaneId('fxK1'),
                deck: 'both',
                control: 'fxParamK1',
                slot: 0,
                points: [
                    { beat: 0, value: 0.5, curve: 'linear' },
                    { beat: L, value: 0.5, curve: 'linear' },
                ],
                on: true,
            },
            {
                id: newLaneId('fxK2'),
                deck: 'both',
                control: 'fxParamK2',
                slot: 0,
                points: [
                    { beat: 0, value: 0.45, curve: 'linear' },
                    { beat: L, value: 0.45, curve: 'linear' },
                ],
                on: true,
            },
        ];
    }

    // loopBuild: loop A on a short length, loopIn on a beat, highEQ rises, then the swap
    const loopStart = Math.max(0, Math.round(L * 0.25));
    const swap = S;
    const [vA, vB] = eqPowerVolumeLanes(L);
    const [lA, lB] = bassSwapEqLanes(L, swap, vA, vB);
    return [
        { id: newLaneId('volA'), deck: 'A', control: 'volume', points: vA, on: true },
        { id: newLaneId('volB'), deck: 'B', control: 'volume', points: vB, on: true },
        { id: newLaneId('lowA'), deck: 'A', control: 'lowEQ', points: lA, on: true },
        { id: newLaneId('lowB'), deck: 'B', control: 'lowEQ', points: lB, on: true },
        {
            id: newLaneId('liA'),
            deck: 'A',
            control: 'loopIn',
            points: [
                { beat: 0, value: loopStart, curve: 'step' },
                { beat: L, value: loopStart, curve: 'step' },
            ],
            on: true,
        },
        {
            id: newLaneId('lpA'),
            deck: 'A',
            control: 'loop',
            points: [
                { beat: 0, value: 0, curve: 'step' },
                { beat: loopStart, value: 1, curve: 'step' },
                { beat: swap, value: 0, curve: 'step' },
                { beat: L, value: 0, curve: 'step' },
            ],
            on: true,
        },
        {
            id: newLaneId('hiA'),
            deck: 'A',
            control: 'highEQ',
            points: [
                { beat: 0, value: 0, curve: 'linear' },
                { beat: swap, value: 4, curve: 'ease' },
                { beat: L, value: 0, curve: 'linear' },
            ],
            on: true,
        },
    ];
}
