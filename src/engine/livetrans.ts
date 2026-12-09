// Gate 31 Live: apply a transition (built-in or saved from Studio) between the two live decks.
// The lane maths is shared with Studio (same curves, same gain/EQ/filter mappings) so Live and Studio
// move the same parameters the same way. Pure functions are unit-tested; the runner drives the real decks.

import type { Deck, Engine, TrackMeta } from './engine';
import { LivePlugins } from './livepl';
import type { PluginFire } from './plugins';
import type { AutomationLane } from './lanes';
import { scheduleLanes, type LanePorts, type LaneTimeline } from './laneRegistry';
import './lanes/index';
import { vocalOutActive } from './vocalout';
import { PhaseTracker } from './phasetrack';
import { downbeats, snapDownbeat, incomingStart, shapeFor, LOW_KILL_DB, type Kind } from './seamless';
export type { Kind };
import { evalCurve, defaultCurves, linearBeats, flatBeats, xfadeGains, eqDb, filterHzA, filterHzB, type CurvePoint, type TransitionCurves, type TransitionPreset, defaultSpec, type TransitionSpec, loadPresets, savePreset } from './studio';

export interface LiveShape { name: string; lengthBeats: number; slideBeats: number; curves: TransitionCurves; lanes?: AutomationLane[]; builtin: boolean; fxIgnored: boolean; /** bar-aligned start; lows hand over at swapBeat in a 1/16-note step; mids/highs cross by EQ (constant power) with both channel faders open */ seamless?: { swapBeat: number } }

const step = (len: number, at: number): CurvePoint[] => { const n = Math.max(1, Math.round(len)), k = Math.round(n * at); return Array.from({ length: n + 1 }, (_, i) => ({ beat: i, v: i < k ? 0 : 1 })); };

/** built-in shapes, always available (no Studio needed) */
export function builtinShapes(): LiveShape[] {
    const mk = (name: string, len: number, c: Partial<TransitionCurves>): LiveShape => ({ name, lengthBeats: len, slideBeats: 0, curves: { ...defaultCurves(len), ...c }, builtin: true, fxIgnored: false });
    return [
        { ...mk('Seamless blend (16 beats)', 16, { eqLow: linearBeats(16, 0, 1), eqMid: linearBeats(16, 0, 1), eqHigh: linearBeats(16, 0, 1) }), seamless: { swapBeat: 8 } },
        mk('Smooth blend (16 beats)', 16, {}),
        mk('Quick blend (8 beats)', 8, {}),
        mk('Bass swap (16 beats)', 16, { eqLow: step(16, 0.5), eqMid: linearBeats(16, 0, 1), eqHigh: linearBeats(16, 0, 1) }),
        mk('Filter sweep (16 beats)', 16, { filter: linearBeats(16, 0, 0.8) }),
        mk('Hard cut on the beat (1 beat)', 1, { xfade: [{ beat: 0, v: 0 }, { beat: 1, v: 1 }], eqLow: flatBeats(1, 1), eqMid: flatBeats(1, 1), eqHigh: flatBeats(1, 1) }),
    ];
}
export function shapeFromPreset(p: TransitionPreset): LiveShape {
    return { name: p.name, lengthBeats: p.lengthBeats, slideBeats: p.slideBeats, curves: JSON.parse(JSON.stringify(p.curves)) as TransitionCurves, builtin: false, fxIgnored: !!p.fx?.some((s) => s && s.on) };
}

// ---------- where it starts ----------
export type StartChoice = { kind: 'bars'; bars: number } | { kind: 'cue'; slot: number } | { kind: 'time'; src: number };
export interface StartCtx { pos: number; rate: number; bpm: number; firstBeat: number; duration: number; cues: (number | null)[] }

/** source-seconds on the outgoing track where the blend begins, snapped to its beat grid. Returns null + reason when impossible. */
export function resolveStart(c: StartChoice, x: StartCtx): { src: number; error?: undefined } | { src?: undefined; error: string } {
    if (!(x.bpm > 0)) return { error: 'The playing track has no detected BPM, so a beat-aligned start is not possible.' };
    const bl = 60 / x.bpm; let src: number;
    if (c.kind === 'bars') { const next = Math.ceil((x.pos - x.firstBeat) / bl - 1e-9); src = x.firstBeat + (next + Math.max(0, Math.round(c.bars)) * 4) * bl; }
    else if (c.kind === 'cue') { const q = x.cues[c.slot]; if (q === null || q === undefined) return { error: `Hot cue ${c.slot + 1} is not set on the playing deck.` }; src = x.firstBeat + Math.round((q - x.firstBeat) / bl) * bl; }
    else src = x.firstBeat + Math.round((c.src - x.firstBeat) / bl) * bl;
    if (c.kind === 'bars') while (src < x.pos + 0.35 * x.rate) src += bl; // next beat too close: take the one after
    if (src < x.pos + 0.35 * x.rate) return { error: 'That start point has already passed (or is under 0.35 s away). Choose a later one.' };
    if (src > x.duration - 0.5) return { error: 'That start point is too close to the end of the track.' };
    return { src };
}

// ---------- lane events (pure; relative seconds from blend start) ----------
export interface Ev { t: number; v: number }
export interface LaneSet { xfadeA: Ev[]; xfadeB: Ev[]; eqA: Record<'low' | 'mid' | 'high', Ev[]>; eqB: Record<'low' | 'mid' | 'high', Ev[]>; filtA: Ev[]; filtB: Ev[]; blendSec: number }

const lane = (pts: CurvePoint[], len: number, bl: number, map: (v: number) => number, pre: number, post: number, tailBeats: number, sub = 1): Ev[] => {
    const L = Math.max(1, Math.round(len)), out: Ev[] = [{ t: 0, v: map(pre) }];
    for (let i = 0; i <= L * sub; i++) out.push({ t: (i / sub) * bl, v: map(evalCurve(pts, i / sub)) }); // sub > 1: extra points between beats
    out.push({ t: L * bl + tailBeats * bl, v: map(post) });
    return out;
};
/** beatSec = wall seconds per beat at the live tempo. Matches Studio's automate(): same maps, same pre/post values. */
export function buildLanes(s: LiveShape, beatSec: number): LaneSet {
    const L = s.lengthBeats, c = s.curves;
    const eq = (k: 'eqLow' | 'eqMid' | 'eqHigh', who: 'dBA' | 'dBB') => lane(c[k], L, beatSec, (v) => eqDb(v)[who], 0, 1, 0.5);
    if (s.seamless) {
        const bl = beatSec, sw = s.seamless.swapBeat * bl, ramp = bl / 16, end = L * bl + 0.5 * bl;
        return {
            xfadeA: [{ t: 0, v: 1 }, { t: (L - 2) * bl, v: 1 }, { t: L * bl, v: 0 }, { t: end, v: 0 }], xfadeB: [{ t: 0, v: 0 }, { t: bl, v: 1 }, { t: end, v: 1 }],
            eqA: { low: [{ t: 0, v: 0 }, { t: sw, v: 0 }, { t: sw + ramp, v: LOW_KILL_DB }, { t: end, v: LOW_KILL_DB }], mid: eq('eqMid', 'dBA'), high: eq('eqHigh', 'dBA') },
            eqB: { low: [{ t: 0, v: LOW_KILL_DB }, { t: sw, v: LOW_KILL_DB }, { t: sw + ramp, v: 0 }, { t: end, v: 0 }], mid: eq('eqMid', 'dBB'), high: eq('eqHigh', 'dBB') },
            filtA: lane(c.filter, L, beatSec, filterHzA, 0, 1, 0.5), filtB: lane(c.filter, L, beatSec, filterHzB, 0, 0, 0.5), blendSec: L * bl,
        };
    }
    return {
        xfadeA: lane(c.xfade, L, beatSec, (x) => xfadeGains(x).gA, 0, 1, 0, 4), xfadeB: lane(c.xfade, L, beatSec, (x) => xfadeGains(x).gB, 0, 1, 0, 4),
        eqA: { low: eq('eqLow', 'dBA'), mid: eq('eqMid', 'dBA'), high: eq('eqHigh', 'dBA') },
        eqB: { low: eq('eqLow', 'dBB'), mid: eq('eqMid', 'dBB'), high: eq('eqHigh', 'dBB') },
        filtA: lane(c.filter, L, beatSec, filterHzA, 0, 1, 0.5), filtB: lane(c.filter, L, beatSec, filterHzB, 0, 0, 0.5),
        blendSec: L * beatSec,
    };
}
/** value of an event list at relative time t (hold before first, linear between, hold after last): what the AudioParam does */
export function evalEvents(ev: Ev[], t: number): number {
    if (!ev.length) return 0; if (t <= ev[0].t) return ev[0].v; if (t >= ev[ev.length - 1].t) return ev[ev.length - 1].v;
    for (let i = 0; i < ev.length - 1; i++) { const a = ev[i], b = ev[i + 1]; if (t >= a.t && t <= b.t) return b.t > a.t ? a.v + (b.v - a.v) * ((t - a.t) / (b.t - a.t)) : b.v; }
    return ev[ev.length - 1].v;
}
/** minimal AudioParam surface (real AudioParam, or a recorder in tests) */
export interface ParamLike { cancelScheduledValues(t: number): unknown; setValueAtTime(v: number, t: number): unknown; linearRampToValueAtTime(v: number, t: number): unknown }
export function applyEvents(p: ParamLike, ev: Ev[], t0: number, offset = 0, mapV: (v: number) => number = (v) => v) {
    p.cancelScheduledValues(t0);
    p.setValueAtTime(mapV(ev[0].v) + offset, t0);
    for (let i = 1; i < ev.length; i++) p.linearRampToValueAtTime(mapV(ev[i].v) + offset, t0 + ev[i].t);
}

// ---------- state for the waveform drawing ----------
export interface DeckMix { gain: number; eqDb: Record<'low' | 'mid' | 'high', number>; filterHz: number | null }
export interface TransitionSnapshot { phase: 'armed' | 'running'; from: 0 | 1; secondsToStart: number; progress: number; decks: [DeckMix, DeckMix] }
/** What the audio graph is doing to a deck right now, read from the real nodes (works for ANY mixing source: hand, controller, Auto-DJ, Live transition).
 *  gain = crossfader x channel level x trim-free path; eqDb includes kill switches (-40). filterHz is null when the filter is out of the path. */
export function deckMix(d: Deck): DeckMix {
    return { gain: d.xfade.gain.value * d.vol.gain.value, eqDb: { low: d.low.gain.value, mid: d.mid.gain.value, high: d.high.gain.value }, filterHz: d.filt.type === 'allpass' ? null : d.filt.frequency.value };
}

/** A transition designed in Studio, as a Live shape: same curves, same length, same bass hand-off and automation lanes,
 *  so the transition he designed and previewed is the one that arms on the decks. */
export function liveShapeFromSpec(spec: { kindTitle?: string; lengthBeats: number; slideBeats?: number; curves: TransitionCurves; bassSwapBeat?: number; lanes?: AutomationLane[] }): LiveShape {
    const L = Math.max(1, Math.round(spec.lengthBeats));
    const size = L % 4 === 0 ? `${L / 4} bars` : `${L} beats`;
    return {
        name: `Studio: ${spec.kindTitle || size}`,
        lengthBeats: L,
        slideBeats: spec.slideBeats ?? 0,
        curves: spec.curves,
        lanes: spec.lanes,
        builtin: false,
        fxIgnored: false,
        seamless: spec.bassSwapBeat !== undefined ? { swapBeat: spec.bassSwapBeat } : undefined,
    };
}

/** The Studio spec that renders the same blend the Live runner would arm: the same curves, length and bass hand-off,
 *  with the candidate's start points expressed as beat indexes on each track (what the offline renderer works from). */
export function auditionSpec(a: TrackMeta, b: TrackMeta, shape: LiveShape, aSrc: number, bSrc: number): TransitionSpec {
    const base = defaultSpec(a, b);
    const bl = 60 / (a.bpm || base.masterBpm), bb = 60 / (b.bpm || base.masterBpm);
    return {
        ...base,
        name: `Audition: ${shape.name}`,
        masterBpm: a.bpm || base.masterBpm,
        lengthBeats: Math.max(4, Math.round(shape.lengthBeats)),
        slideBeats: shape.slideBeats,
        curves: shape.curves,
        startBeatA: Math.max(0, (aSrc - a.firstBeat) / bl),
        bInBeat: Math.max(0, (bSrc - b.firstBeat) / bb),
        bassSwapBeat: shape.seamless?.swapBeat,
    };
}

/** the words the position engine uses for each transition type, so the Live row names them the same way */
export const KIND_TITLES: Record<Kind, string> = {
    'main-main': 'Main to main swap', 'outro-intro': 'Classic outro mix', 'breakdown-drop': 'Breakdown into drop',
    'cue-cut': 'Cut at a cue', 'energy-swap': 'Energy swap', mashup: 'Mashup', 'echo-out': 'Echo out',
};
export type LivePlan = { kind: Kind; bars: number; shape?: LiveShape; label: string };
/** What the AUTO MIX row's choices mean together: "kind:<x>" forces the transition type, a shape name forces the shape,
 *  anything else ("auto") keeps what the position engine picked. A bars override of 0 means the pick's own length. */
export function livePlan(sel: string, pick: { kind: Kind; bars: number }, shapes: LiveShape[], barsOverride = 0): LivePlan {
    const bars = barsOverride > 0 ? Math.max(1, Math.round(barsOverride)) : pick.bars;
    if (sel.startsWith('kind:')) { const kind = sel.slice(5) as Kind; return { kind, bars, label: KIND_TITLES[kind] ?? kind }; }
    const sh = shapes.find((s) => s.name === sel);
    return { kind: pick.kind, bars, shape: sh, label: sh ? sh.name : KIND_TITLES[pick.kind] ?? pick.kind };
}

/** Save what the Live row would arm into the same preset store Studio uses, so a blend built in Live can be picked
 *  again from either side. The length, the curves and the bass hand-off beat all travel with it. */
export function saveLiveShape(sh: LiveShape, name: string): TransitionPreset {
    const p: TransitionPreset = {
        name, lengthBeats: sh.lengthBeats, slideBeats: sh.slideBeats,
        curves: JSON.parse(JSON.stringify(sh.curves)) as TransitionCurves,
        ...(sh.seamless ? { bassSwapBeat: sh.seamless.swapBeat } : {}),
    };
    savePreset(p); return p;
}
/** every transition saved on this device, ready to be listed next to the built-in shapes in Live */
export function livePresetShapes(): LiveShape[] { return loadPresets().map(shapeFromPreset); }

export type ArmAt = { aSrc: number; bSrc: number; bars: number; kind: Kind; bassSwapBeat?: number; shape?: LiveShape }
/** The shape an armed candidate will use: the caller's own shape when one is given (a Live preset, or a Studio spec),
 *  otherwise the kind's default drawn over the candidate's length. The candidate always supplies the start points. */
export function armShape(at: ArmAt): LiveShape {
    if (at.shape) return { ...at.shape, curves: at.shape.curves, builtin: false };
    const L = Math.max(4, Math.round(at.bars * 4)), sh = shapeFor(at.kind, L);
    return { name: `${KIND_TITLES[at.kind]}, ${at.bars} bars`, lengthBeats: L, slideBeats: 0, curves: sh.curves, builtin: false, fxIgnored: false, seamless: { swapBeat: at.bassSwapBeat ?? sh.bassSwapBeat } };
}

// ---------- runner ----------
export type RunState = { phase: 'idle' } | { phase: 'armed' | 'running'; from: 0 | 1; startAt: number; endAt: number; name: string };
type Band = 'low' | 'mid' | 'high';
const BANDS: Band[] = ['low', 'mid', 'high'];

export class LiveTransitionRunner {
    state: RunState = { phase: 'idle' };
    private timers: ReturnType<typeof setTimeout>[] = []; private iv: ReturnType<typeof setInterval> | null = null;
    onUpdate: (msg: string) => void = () => undefined;
    /** called with the crossfader position (0..1) the engine ends on, so the UI slider can follow */
    onFinish: (xf: number) => void = () => undefined;
    /** called ~20x/s with the crossfader position the blend is at (0 = A, 1 = B), so the on-screen slider moves with it; also used once when arming moves the crossfader */
    onProgress: (xf: number) => void = () => undefined;
    constructor(private e: Engine) {}
    private pl: LivePlugins | null = null;
    /** fire one transition plugin by hand on the playing deck (beat-quantised). Returns an error text, or the seconds until it ends. */
    firePlugin(f: PluginFire): { error: string } | { endsInSec: number; startsInSec: number } { const pl = (this.pl ||= new LivePlugins(this.e)); return pl.fire(f, this.plan ? this.plan.from : null); }
    /** Schedule owner-placed AutomationLane[] directly on the Live decks via the exact same laneRegistry scheduler used by Studio and WAV export. */
    scheduleOwnerLanes(lanes: readonly AutomationLane[], from: 0 | 1, startAt: number, lengthBeats: number, beatSec: number): void {
        const e = this.e; if (!e.ready || !lanes.length) return;
        const A = e.decks[from], B = e.decks[1 - from];
        const mkLivePort = (d: Deck) => ({
            gain: d.xfade,
            eqL: d.low,
            eqM: d.mid,
            eqH: d.high,
            filtLp: d.filt,
            filtHp: d.filt,
            fxSends: [],
            loopState: { loopInBeat: 0, scheduled: [] as { beat: number; lengthBeats: number }[] },
        });
        const ports: LanePorts = { a: mkLivePort(A), b: mkLivePort(B), fxSlots: [] };
        const tl: LaneTimeline = { wallStart: startAt, beatLenMaster: beatSec, lengthBeats, t0: 0 };
        scheduleLanes(e.ctx, lanes, tl, ports);
    }
    private tracker: PhaseTracker | null = null;
    /** diagnostics of the last blend's phase tracking */
    get trackLog() { return this.tracker ? this.tracker.log : []; }
    /** what the last armed transition decided about Vocal Out (for the indicator) */
    vocalOut: { active: boolean; reason: string } = { active: false, reason: 'unsure' };
    private plan: { lanes: LaneSet; startAt: number; from: 0 | 1 } | null = null;
    /** the incoming deck, once this runner has started it: cancel must stop it again, or an abort leaves two tracks playing */
    private startedB: Deck | null = null;
    /** For the waveform drawing: what the running transition is doing to each deck RIGHT NOW (planned values at the current audio time).
     *  null when nothing is armed. Index = deck (0 = A, 1 = B). Cheap: safe to call every animation frame. */
    snapshot(): TransitionSnapshot | null {
        const pl = this.plan; if (!pl || this.state.phase === 'idle') return null;
        const t = this.e.ctx.currentTime - pl.startAt, l = pl.lanes, out = pl.from === 0 ? [0, 1] : [1, 0]; // out[0] = outgoing deck
        const mk = (g: Ev[], eq: Record<Band, Ev[]>, f: Ev[], hz: boolean) => ({ gain: evalEvents(g, t), eqDb: { low: evalEvents(eq.low, t), mid: evalEvents(eq.mid, t), high: evalEvents(eq.high, t) }, filterHz: hz ? evalEvents(f, t) : null });
        const useF = l.filtA.some((p) => Math.abs(p.v - l.filtA[0].v) > 1);
        const d: [DeckMix, DeckMix] = [null as unknown as DeckMix, null as unknown as DeckMix];
        d[out[0]] = mk(l.xfadeA, l.eqA, l.filtA, useF); d[out[1]] = mk(l.xfadeB, l.eqB, l.filtB, useF);
        return { phase: this.state.phase, from: pl.from, secondsToStart: -t, progress: Math.min(1, Math.max(0, t / l.blendSec)), decks: d };
    }

    /** validate everything first; returns an error string (nothing armed) or '' when armed */
    /** `at` = a Position Engine candidate (candidatesFor): aSrc/bSrc are source seconds on A's and B's bar lines. When given, the shape is built from shapeFor(kind, bars * 4),
     *  A starts blending at aSrc, B starts from bSrc, and the bass hand-off sits at bassSwapBeat (default from shapeFor). `shape` and `startChoice` are then ignored. */
    arm(shape: LiveShape, startChoice: StartChoice, from: 0 | 1, at?: ArmAt, opts?: { vocalOut?: 'auto' | 'on' | 'off' }): string {
        if (at) shape = armShape(at);
        const e = this.e; if (!e.ready) return 'Start the audio engine first (load a track).';
        if (this.state.phase !== 'idle') return 'A transition is already armed. Cancel it first.';
        const A = e.decks[from], B = e.decks[1 - from] as Deck;
        if (!A.buffer || !A.meta || !B.buffer || !B.meta) return 'Load a track on both decks first.';
        if (!A.playing) return `Deck ${'AB'[from]} must be playing: it is the track you mix out of.`;
        if (B.playing) return `Deck ${'AB'[1 - from]} must be stopped and cued: the transition starts it for you.`;
        if (!A.meta.bpm || !B.meta.bpm) return 'Both tracks need a detected BPM.';
        // the blend starts from the outgoing side: move the crossfader there (visible on the slider, said in the status line) instead of refusing
        const needMove = Math.abs(e.xf - from) > 0.05, moved = needMove ? ` Crossfader moved to deck ${'AB'[from]}.` : '';
        // tempo: match the incoming track to the outgoing one (never touches the outgoing deck); respect a locked master BPM
        if (e.lockBpm === null) { const r = B.syncTempo(A); if (r) return r; }
        const beatSec = 60 / A.bpmNow;
        const st = at ? (at.aSrc < A.pos() + 0.35 * A.rate ? { error: 'The suggested start has already passed (or is under 0.35 s away). Pick another suggestion.' } : at.aSrc > A.buffer.duration - 0.5 ? { error: 'The suggested start is too close to the end of the track.' } : { src: at.aSrc }) : resolveStart(startChoice, { pos: A.pos(), rate: A.rate, bpm: A.meta.bpm, firstBeat: A.meta.firstBeat, duration: A.buffer.duration, cues: A.cues });
        if (st.error !== undefined) return st.error;
        let aSrc = st.src, bar = '';
        if (shape.seamless && !at) { const sd = snapDownbeat(A.meta, st.src, 0.5 * (60 / A.meta.bpm)); if (sd === null) return 'No bar line found on the playing track for a bar-aligned start.'; aSrc = sd; bar = downbeats(A.meta).measured ? '' : ' (bar lines taken from the first beat: the beat grid is not confident)'; if (aSrc < A.pos() + 0.35 * A.rate) { const n = snapDownbeat(A.meta, aSrc + 0.5 * (60 / A.meta.bpm), 0); if (n === null) return 'No later bar line on the playing track.'; aSrc = n; } }
        if (shape.seamless) { const un = ([[A, from], [B, 1 - from]] as const).filter(([d]) => !downbeats(d.meta!).sure).map(([, i]) => 'AB'[i]); if (un.length) bar += ` The bar line on deck ${un.join(' and ')} is a best guess: if the beats feel one beat off, press Bar +1 in the grid editor of that deck.`; }
        const ctx = e.ctx, now = ctx.currentTime, startAt = now + (aSrc - A.pos()) / A.rate, endAt = startAt + shape.lengthBeats * beatSec;
        const aEndAt = now + (A.buffer.duration - A.pos()) / A.rate;
        if (endAt + 0.5 > aEndAt) return 'The transition would not finish before the outgoing track ends. Choose an earlier start or a shorter transition.';
        const lanes = buildLanes(shape, beatSec);
        this.plan = { lanes, startAt, from };
        // incoming deck: where its first transition beat sits in B's source
        const bInSrc = at ? at.bSrc : shape.seamless ? incomingStart(B.meta) : B.meta.firstBeat, bStartAt = startAt + shape.slideBeats * beatSec;
        if (bStartAt < now + 0.3) return 'The incoming deck needs at least 0.3 s to get ready. Choose a later start.';
        this.state = { phase: 'armed', from, startAt, endAt, name: shape.name };
        if (at && at.kind === 'echo-out') {
            // the echo IS the transition here: the send opens when the blend starts and closes at its end, then the tail rings on
            this.timers.push(setTimeout(() => { this.e.echoOn(from, beatSec, { wet: 0.7 }); this.onUpdate('Echo out: the send is open, deck ' + 'AB'[from] + ' leaves through the delay.'); }, Math.max(0, (startAt - now) * 1000)));
            const cutAt = startAt + Math.max(0, shape.lengthBeats / 2 - 2) * beatSec; // close the send where the bands cut, so the tail rings into the gap
            this.timers.push(setTimeout(() => { this.e.echoOff(from); }, Math.max(0, (cutAt - now) * 1000)));
        }
        // Vocal Out: the outgoing track's centred vocal leaves while the blend runs (automatic when both tracks are estimated to have vocals; the spec/UI switch can force it)
        this.vocalOut = vocalOutActive({ vocalOut: opts?.vocalOut }, A.meta, B.meta);
        if (this.vocalOut.active) (this.pl ||= new LivePlugins(e)).schedule(from, 'vocalOut', startAt, shape.lengthBeats, beatSec);
        if (needMove) { e.setCrossfader(from); this.onProgress(from); } // only once every check has passed
        if (shape.lanes && shape.lanes.length > 0) {
            this.scheduleOwnerLanes(shape.lanes, from, startAt, shape.lengthBeats, beatSec);
            B.xfade.gain.setValueAtTime(0, now);
        } else {
            // B muted and EQ-cut BEFORE it starts moving (lane values at t=0 for B: xfade 0 or whatever the curve says)
            const mute = (d: Deck, g: Ev[], eq: Record<Band, Ev[]>, w: number) => { applyEvents(d.xfade.gain, g, w); for (const b of BANDS) if (!d.kill[b]) applyEvents(d[b].gain, eq[b], w, d.eq[b]); };
            mute(A, lanes.xfadeA, lanes.eqA, startAt); // A = the outgoing deck, whichever side it is on
            mute(B, lanes.xfadeB, lanes.eqB, startAt);
            // B holds its pre-blend state from now (not only from startAt) so it is silent while it spins up
            B.xfade.gain.setValueAtTime(lanes.xfadeB[0].v, now);
        }
        // filters: only when the shape uses them and the DJ is not already using the deck filter
        if (lanes.filtA.some((p) => Math.abs(p.v - lanes.filtA[0].v) > 1) && A.filt.type === 'allpass' && B.filt.type === 'allpass') {
            for (const [d, ev, ty] of [[A, lanes.filtA, 'lowpass'], [B, lanes.filtB, 'highpass']] as const) { (d as any).filtRoute(true); d.filt.type = ty; d.filt.Q.value = 1; applyEvents(d.filt.frequency, ev, startAt); }
            this.timers.push(setTimeout(() => { A.setFilter(0); B.setFilter(0); }, (endAt - now + 0.6) * 1000));
        }
        // start B ~150 ms ahead, then nudge its beat phase onto A's (measured, written to the status line)
        const lead = 0.15, fire = Math.max(0, (bStartAt - lead - now) * 1000);
        this.timers.push(setTimeout(() => {
            const t = ctx.currentTime, wait = bStartAt - t;
            B.seek(Math.max(0, bInSrc - wait * B.rate)); B.play(false); this.startedB = B;
            if (shape.seamless && !(window as unknown as { __g31notrack?: boolean }).__g31notrack) { this.tracker?.stop(); const tr = (this.tracker = new PhaseTracker(e, A, B, () => this.state.phase === 'idle')); (window as unknown as { __trk?: PhaseTracker }).__trk = tr; this.timers.push(setTimeout(() => { void tr.start(); }, 40 + beatSec * 1000 * 1.5)); }
            this.timers.push(setTimeout(() => {
                const before = B.phaseError(A); const r = B.syncPhase(A);
                this.onUpdate(r ? `Transition: ${r}` : `Transition: deck ${'AB'[1 - from]} started, beat offset ${(before * 1000).toFixed(0)} ms corrected.`);
            }, 40));
        }, fire));
        // running flag + end
        this.timers.push(setTimeout(() => { if (this.state.phase === 'armed') this.state = { ...this.state, phase: 'running' }; this.onUpdate(`Transition "${shape.name}" running.`); }, Math.max(0, (startAt - now) * 1000)));
        this.timers.push(setTimeout(() => this.finish(from, lanes), (endAt - now + 0.05) * 1000));
        this.onUpdate(`Transition "${shape.name}" armed: starts in ${(startAt - now).toFixed(1)} s, ${shape.lengthBeats} beats.${moved}${bar}`);
        // slider follows the real blend position (same curve the gains use)
        this.iv = setInterval(() => { const beats = (ctx.currentTime - startAt) / beatSec; if (beats < 0 || beats > shape.lengthBeats) return; const x = Math.min(1, Math.max(0, evalCurve(shape.curves.xfade, beats))); this.onProgress(from === 0 ? x : 1 - x); }, 50);
        return '';
    }
    private finish(from: 0 | 1, _l: LaneSet) {
        this.tracker?.stop();
        const e = this.e, A = e.decks[from], B = e.decks[1 - from];
        A.pause(); // outgoing track ends with its blend
        e.setCrossfader(from === 0 ? 1 : 0); // hand the visible crossfader to where the automation ended (gains already there)
        const t = e.ctx.currentTime;
        for (const d of [A, B]) for (const b of BANDS) { d[b].gain.cancelScheduledValues(t); d[b].gain.setValueAtTime(d.kill[b] ? -40 : d.eq[b], t); }
        const ea = this.e.echoState(from); if (ea && ea.send) this.e.echoOff(from); const eb = this.e.echoState(from === 0 ? 1 : 0); if (eb && eb.send) this.e.echoOff(from === 0 ? 1 : 0);
        this.startedB = null; this.state = { phase: 'idle' }; this.plan = null; this.clear(); this.onFinish(e.xf); this.onUpdate('Transition done. Deck ' + 'AB'[1 - from] + ' is playing.');
    }
    private clear() { for (const t of this.timers) clearTimeout(t); this.timers = []; if (this.iv) clearInterval(this.iv); this.iv = null; }
    /** abort: cancels automation and puts the crossfader gains back to the fader position */
    cancel() {
        this.tracker?.stop();
        if (this.state.phase === 'idle') return; const e = this.e, t = e.ctx.currentTime;
        this.clear(); if (this.vocalOut.active) { this.pl?.killAll(); this.vocalOut = { active: false, reason: 'unsure' }; }
        for (const d of e.decks) { d.xfade.gain.cancelScheduledValues(t); for (const b of BANDS) { d[b].gain.cancelScheduledValues(t); d[b].gain.setValueAtTime(d.kill[b] ? -40 : d.eq[b], t); } d.setFilter(0); }
        const sb = this.startedB; this.startedB = null; if (sb && sb.playing) sb.pause(); // the outgoing deck keeps playing; the incoming one the runner started is stopped
        for (const d of [0, 1] as const) { const st = this.e.echoState(d); if (st && st.send) this.e.echoOff(d); } // an aborted echo-out must not leave the send open
        e.setCrossfader(e.xf); this.state = { phase: 'idle' }; this.plan = null; this.onFinish(e.xf); this.onUpdate('Transition cancelled.');
    }
}
