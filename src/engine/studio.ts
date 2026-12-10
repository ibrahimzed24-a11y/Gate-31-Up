// Gate 31 Studio: non-destructive transition editor on a timeline.
// Own implementation. A transition is pure data (TransitionSpec); audio files are never changed.
// The same builder drives the realtime preview (AudioContext) and the offline export/measurement
// render (OfflineAudioContext), so what the user hears is exactly what gets exported.

import { LOW_KILL_DB, downbeats } from './seamless';
import { fitLevel32 } from './transition32';
import { harmonicTimeline } from './harmony';
import { measurePhase, NO_CORR, type PhaseCorr } from './phaseoffline';

/** the grid timeline plus the measured phase correction for this pair (Studio preview and export both call this) */
export function correctedTimeline(spec: TransitionSpec, A: StudioTrack, B: StudioTrack): StudioTimeline & { phase: PhaseCorr } {
    const plain = timeline(spec, A.meta, B.meta), phase = (globalThis as { __g31nophase?: boolean }).__g31nophase ? NO_CORR : measurePhase(A.buf, B.buf, plain);
    return { ...timeline(spec, A.meta, B.meta, phase), phase };
}
import type { TrackMeta } from './engine';
import { encodeWav, limiterCurve, truePeakDb } from './recorder';
import type { PluginInstance } from './plugins';
import { withVocalOut, gradualBassOn } from './vocalout';
import { applyEqRecipe } from './recipe';
import { phrasePoints } from './autocue';
import { soundBounds } from './sections';
import { loudnessDb, matchTrimDb } from './loudness';
import { buildPluginBus, Tap } from './pluginbus';
import { buildFxBus, defaultFx, type FxSlot } from './fx';
import { helperOn } from './helpers';
import { FLAT_Q } from '../knowledge/eqmoves';
import type { AutomationLane } from './lanes';
import { buildLaneBus, runLanesOnBus } from './laneBus';
export { migrateTransitionSpec, SPEC_VERSION } from './migrate';
export type { AutomationLane, LaneControl, LaneDeck, LanePoint, StartShapeKind } from './lanes';
export { startShape, evalLane, snapBeat, LANE_META, LANE_CONTROLS, START_SHAPE_LABELS, START_SHAPE_LENGTHS, laneLabel } from './lanes';
export type { FxSlot, FxType } from './fx';
export { FX_DEFS, MAX_FX_SLOTS, defaultFx } from './fx';

export interface CurvePoint { beat: number; v: number }
export interface TransitionCurves {
    /** B's share of the blend, 0..1 (A gets the equal-power complement) */
    xfade: CurvePoint[];
    /** band-swap amount 0..1: 0 = band fully on A, 1 = band fully on B (A -24 dB, B opens to 0 dB) */
    eqLow: CurvePoint[]; eqMid: CurvePoint[]; eqHigh: CurvePoint[];
    /** filter action 0..1: 0 = transparent; A sweeps low-pass down, B opens from high-pass up */
    filter: CurvePoint[];
    /** optional, used when present INSTEAD of the coupled xfade/eq lanes above: each deck on its own (R25, the 32-bar transition). gain = 0..1 linear, EQ = dB. */
    indep?: DeckCurves;
}
export interface DeckCurves {
    gainA: CurvePoint[]; gainB: CurvePoint[];
    eqA: { low: CurvePoint[]; mid: CurvePoint[]; high: CurvePoint[] }; eqB: { low: CurvePoint[]; mid: CurvePoint[]; high: CurvePoint[] };
}
export interface TransitionSpec {
    id: string; name: string;
    aTrackId: string; bTrackId: string;
    /** transition tempo; both tracks are beat-matched to it */
    masterBpm: number;
    /** beat index on A's grid where the blend starts */
    startBeatA: number;
    /** blend length in beats of the master tempo */
    lengthBeats: number;
    /** where B enters relative to the blend start, in master beats (0 = exactly at the start) */
    slideBeats: number;
    /** beat index on B's grid that lands on (start + slide) */
    bInBeat: number;
    curves: TransitionCurves;
    /** name of the transition type this was built from (Classic outro mix, Mashup...), shown on the timeline card */
    kindTitle?: string; kind?: string;
    /** mix-bus FX slots (max 3 active), rendered by the same engine path for preview and export */
    fx: FxSlot[];
    /** transition plugins (FX lane, positions in master beats from the transition start); optional so old sets and presets still load */
    plugins?: PluginInstance[];
    locked: boolean;
    /** bass hand-off: beat (from the blend start) where A's low band leaves and B's arrives, in one step, so only one kick and one bassline are at full level at any time. Absent = the low EQ lane decides. */
    bassSwapBeat?: number;
    /** Vocal Out for this transition: take the outgoing track's centred vocal out while the blend runs. 'auto' (default, also for old sets) = only when both tracks are estimated to have vocals. */
    vocalOut?: 'auto' | 'on' | 'off';
    /** how Vocal Out clears the space: 'remove' (centre cancel, default) or 'dip' (mids 1 to 4 kHz down a few dB, keeps drums and bass) */
    vocalMode?: 'remove' | 'dip';
    /** bass hand-off: 'auto' (default) = gradual over one bar when the outgoing track has a vocal over its bass in the blend, else one step; 'on' = always gradual; 'off' = always one step */
    gradualBass?: 'auto' | 'on' | 'off';
    /** default EQ recipe as the base layer (recipe.ts): lows hand off once, incoming highs open by the swap, outgoing mids ease back early. Off by default; old sets unchanged. */
    eqRecipe?: boolean;
    /** match the incoming track's level in the blend window to the outgoing one (static trim, -9 to +6 dB, loudness.ts). Off by default. */
    loudnessMatch?: boolean;
    /** 32-bar blends: which shape the independent lanes follow (peel = R29 default, r25 = filter/volume ramp) */
    shape32?: 'peel' | 'r25';
    /** Echo Out checks: echo high-passed (bass stays out of the tail) and engaged one beat early. Off by default. */
    echoChecks?: boolean;
    /** short outro rescue: when A's last sound ends before the blend does, repeat A's last 4 bars (loop extension) instead of leaving silence. Off by default. */
    loopExtend?: boolean;
    /** Schema version (2 = AutomationLane[] mixer automation; legacy v1 fields preserved for compatibility) */
    version?: number;
    /** Unified mixer automation lanes (master beats from transition start) */
    lanes?: AutomationLane[];
    /** which start shape the picker built the lanes from (for the highlighted button); missing on hand-edited or older transitions */
    pickKind?: string;
}
/** loop region (A source seconds) for a loop extension, or null when A's sound lasts through the blend. The region is the last 4 bars up to the last full bar before A's last sound. */
export function loopFor(spec: TransitionSpec, a: TrackMeta, tl: StudioTimeline): { srcStart: number; srcEnd: number } | null {
    const sb = soundBounds(a); if (!sb || !(a.bpm > 0)) return null;
    const bars = downbeats(a).times, bl = 4 * 60 / a.bpm; let e = -1; for (let i = 0; i < bars.length; i++) if (bars[i] <= sb.last + 0.05) e = i; if (e < 4) return null; // e = bar line at or just before the last sound
    const srcEnd = bars[e], srcStart = bars[e - 4] ?? srcEnd - 4 * bl, blendEndSrc = tl.tAstart + spec.lengthBeats * tl.beatLenMaster * tl.rateA;
    return blendEndSrc > srcEnd + 0.05 ? { srcStart, srcEnd } : null;
}
const chansOf = (b: AudioBuffer) => Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, c) => b.getChannelData(c));

export interface StudioTrack { buf: AudioBuffer; meta: TrackMeta; /** R28: whole semitones this track is played shifted (key-locked stretch engine) */ semis?: number }

let tuid = 0;
export const newTransId = () => 'tr' + Date.now().toString(36) + (++tuid).toString(36) + Math.random().toString(36).slice(2, 6);

/** piecewise-linear curve evaluation; values clamp to the first/last point outside the range */
export function evalCurve(pts: CurvePoint[], beat: number): number {
    if (!pts.length) return 0;
    const s = [...pts].sort((a, b) => a.beat - b.beat);
    if (beat <= s[0].beat) return s[0].v;
    if (beat >= s[s.length - 1].beat) return s[s.length - 1].v;
    for (let i = 0; i < s.length - 1; i++) {
        const a = s[i], b = s[i + 1];
        if (beat >= a.beat && beat <= b.beat) { const k = b.beat > a.beat ? (beat - a.beat) / (b.beat - a.beat) : 0; return a.v + (b.v - a.v) * k; }
    }
    return s[s.length - 1].v;
}

/** one breakpoint per integer beat 0..len, linear from `from` to `to` */
export function linearBeats(len: number, from: number, to: number): CurvePoint[] {
    const n = Math.max(1, Math.round(len));
    return Array.from({ length: n + 1 }, (_, i) => ({ beat: i, v: from + (to - from) * (i / n) }));
}
export const flatBeats = (len: number, v: number): CurvePoint[] => [{ beat: 0, v }, { beat: Math.max(1, Math.round(len)), v }];

/** default transition shape: equal-power crossfade, EQ bands follow the crossfade, no filter action */
export function defaultCurves(lengthBeats: number): TransitionCurves {
    const x = linearBeats(lengthBeats, 0, 1);
    return { xfade: x, eqLow: x.map((p) => ({ ...p })), eqMid: x.map((p) => ({ ...p })), eqHigh: x.map((p) => ({ ...p })), filter: flatBeats(lengthBeats, 0) };
}

export function defaultSpec(a: TrackMeta, b: TrackMeta): TransitionSpec {
    const bl = 60 / (a.bpm || 120);
    // default blend: 64 bars (256 beats), the last 256 beats of A (Ibrahim, Dec 1 voice notes: 64 bars only)
    const totalBeats = a.bpm ? Math.floor((a.duration - a.firstBeat) / bl) : 64;
    const startBeatA = Math.max(0, totalBeats - 256);
    return {
        id: newTransId(), name: 'Transition 1',
        aTrackId: a.id, bTrackId: b.id,
        masterBpm: a.bpm || 120,
        startBeatA, lengthBeats: 256, slideBeats: 0, bInBeat: 0,
        curves: defaultCurves(256), fx: defaultFx(), locked: false,
    };
}


// ---------- macro layer: panel knobs/faders scale each curve's depth around its midpoint ----------
// 0 = as drawn (12 o'clock), +100 = double the deviation, -100 = nearly flat. Real: applied to the
// curves before every render (play + export) and shown live on the timeline.
export type LaneKey = 'xfade' | 'eqLow' | 'eqMid' | 'eqHigh' | 'filter';
export type Macros = Record<LaneKey, number>;
export const macroF = (k: number) => Math.max(0.05, 1 + k / 100);
export const scaleLane = (pts: CurvePoint[], k: number): CurvePoint[] => {
    if (!k) return pts;
    const f = macroF(k);
    return pts.map((p) => ({ beat: p.beat, v: Math.round(Math.max(0, Math.min(1, 0.5 + (p.v - 0.5) * f)) * 1000) / 1000 }));
};
export const applyMacros = (spec: TransitionSpec, m: Macros): TransitionSpec => ({
    ...spec,
    curves: {
        xfade: scaleLane(spec.curves.xfade, m.xfade),
        filter: scaleLane(spec.curves.filter, m.filter),
        eqLow: scaleLane(spec.curves.eqLow, m.eqLow),
        eqMid: scaleLane(spec.curves.eqMid, m.eqMid),
        eqHigh: scaleLane(spec.curves.eqHigh, m.eqHigh),
        ...(spec.curves.indep ? { indep: spec.curves.indep } : {}),
    },
});

export interface StudioTimeline {
    rateA: number; rateB: number; beatLenMaster: number;
    /** A source seconds where the blend starts */
    tAstart: number;
    /** wall seconds (mix timeline) of blend start / end */
    wallStart: number; wallEnd: number;
    /** wall seconds where B starts sounding, and B source seconds it starts from */
    wallB0: number; tBin: number;
    /** wall seconds where A is stopped */
    wallAStop: number;
    /** total mix duration in wall seconds */
    duration: number;
}

/** map a transition spec onto wall-clock seconds. Beats of both tracks land on the master grid by construction. */
export function timeline(spec: TransitionSpec, a: TrackMeta, b: TrackMeta, corr?: PhaseCorr): StudioTimeline {
    const beatLenMaster = 60 / spec.masterBpm;
    const rateA = a.bpm > 0 ? spec.masterBpm / a.bpm : 1;
    const rateB = (b.bpm > 0 ? spec.masterBpm / b.bpm : 1) * (corr ? corr.rateMul : 1);
    const beatLenA = a.bpm > 0 ? 60 / a.bpm : beatLenMaster;
    const beatLenB = b.bpm > 0 ? 60 / b.bpm : beatLenMaster;
    const tAstart = Math.max(0, Math.min(a.firstBeat + spec.startBeatA * beatLenA, a.duration - 0.05));
    const wallStart = tAstart / rateA;
    const wallLen = spec.lengthBeats * beatLenMaster;
    const wallEnd = wallStart + wallLen;
    let wallB0 = wallStart + spec.slideBeats * beatLenMaster;
    let tBin = Math.max(0, Math.min(b.firstBeat + spec.bInBeat * beatLenB + (corr ? corr.dBin : 0), b.duration - 0.05));
    if (wallB0 < 0) { tBin = Math.min(b.duration - 0.05, tBin + (-wallB0) * rateB); wallB0 = 0; } // B cannot start before the mix does
    const wallAStop = Math.min(wallEnd, a.duration / rateA); // A is stopped at the end of the blend (or its own end)
    const bEnd = wallB0 + (b.duration - tBin) / rateB;
    return { rateA, rateB, beatLenMaster, tAstart, wallStart, wallEnd, wallB0, tBin, wallAStop, duration: Math.max(wallEnd, bEnd) };
}

// ---- curve -> audio parameter mapping (measured in tests/studio-render) ----
const EQ_MAX_CUT_DB = 24;
const FILTER_LP_TOP = 20000, FILTER_LP_BOTTOM = 400; // A sweeps 20k -> 400 Hz
const FILTER_HP_BOTTOM = 20, FILTER_HP_TOP = 630;    // B opens 630 -> 20 Hz as action rises

/** Ibrahim 8:10pm: the outgoing track's overall volume NEVER dips in a transition, and the incoming one does not fade up from below its own level. Elements leave through the EQ bands only.
 *  So the volume gains are constant 1 for both decks (the old equal-power cos/sin curves took A down to silence before B was fully in: the audible dip). x is kept for callers. */
export const xfadeGains = (_x: number) => ({ gA: 1, gB: 1 });
/** EQ swap law. Cubic, not linear: the cut on the leaving deck stays shallow until the swap is well under way, so the EQ cut and the equal-power fade no longer stack
 *  (linear gave a measured -12 dB power hole at the midpoint of a default blend; cubic gives -3.0 dB worst case, flat-spectrum model, see tests/blend-level.test.ts) */
const swapCut = (s: number) => { const c = Math.min(1, Math.max(0, s)), u = Math.min(1, Math.max(0, (c - 0.85) / 0.15)); return -EQ_MAX_CUT_DB * Math.pow(c, 3) - 16 * u * u; }; // cubic to -24 dB, then to -40 dB (closed) over the last 15%, so the leaving deck ends silent with no volume move
export const eqDb = (swap: number) => ({ dBA: swapCut(swap), dBB: swapCut(1 - swap) });
export const filterHzA = (f: number) => FILTER_LP_TOP * Math.pow(FILTER_LP_BOTTOM / FILTER_LP_TOP, Math.min(1, Math.max(0, f)));
export const filterHzB = (f: number) => FILTER_HP_BOTTOM * Math.pow(FILTER_HP_TOP / FILTER_HP_BOTTOM, Math.min(1, Math.max(0, f)));

/** schedule a beat-shaped automation lane: value before the blend, per-beat breakpoints, value after */
function scheduleLane(p: AudioParam, tl: StudioTimeline, spec: TransitionSpec, pts: CurvePoint[], map: (v: number) => number, opts: { pre: number; post: number; postRampBeats?: number; t0: number }) {
    const { wallStart, beatLenMaster } = tl, L = Math.max(1, Math.round(spec.lengthBeats)), t0 = opts.t0;
    p.setValueAtTime(map(opts.pre), 0);
    p.setValueAtTime(map(opts.pre), t0 + wallStart);
    for (let i = 0; i <= L; i++) p.linearRampToValueAtTime(map(evalCurve(pts, i)), t0 + wallStart + i * beatLenMaster);
    const tail = (opts.postRampBeats ?? 0.5) * beatLenMaster;
    p.linearRampToValueAtTime(map(opts.post), t0 + wallStart + L * beatLenMaster + tail);
}

export interface BuiltTrack {
    out: GainNode; gain: GainNode; eqL: BiquadFilterNode; eqM: BiquadFilterNode; eqH: BiquadFilterNode; filt: BiquadFilterNode; filtHp?: BiquadFilterNode;
    stop(): void;
}

const resampled = new WeakMap<AudioBuffer, Map<number, Promise<AudioBuffer>>>();
/** the stretch worklet reads raw samples at the context rate, so a buffer at another rate (44.1k audio in a 48k export) must be converted first or it plays fast and sharp */
export function bufferAtRate(ctx: BaseAudioContext, buf: AudioBuffer): Promise<AudioBuffer> {
    const sr = ctx.sampleRate;
    if (buf.sampleRate === sr) return Promise.resolve(buf);
    let m = resampled.get(buf); if (!m) { m = new Map(); resampled.set(buf, m); }
    let p = m.get(sr);
    if (!p) {
        const oc = new OfflineAudioContext(Math.max(1, buf.numberOfChannels), Math.max(1, Math.ceil(buf.length * sr / buf.sampleRate)), sr);
        const src = oc.createBufferSource(); src.buffer = buf; src.connect(oc.destination); src.start();
        p = oc.startRendering(); m.set(sr, p);
    }
    return p;
}

/** Pool of stretch worklets that already hold a track's audio (realtime context only). A worklet is busy while a built graph plays through it;
 *  the next rebuild takes a free one for the same track (no buffer copy) or loads a second one once. Capped, oldest idle one is dropped first. */
interface PoolEntry { node: unknown; buf: AudioBuffer; busy: boolean; used: number }
const stretchPool: PoolEntry[] = []; const STRETCH_POOL_MAX = 4; let poolTick = 0;
const isRealtime = (c: BaseAudioContext) => typeof AudioContext !== 'undefined' && c instanceof AudioContext;
function pooledStretch(ctx: BaseAudioContext, buf: AudioBuffer): PoolEntry | null {
    if (!isRealtime(ctx)) return null;
    const e = stretchPool.find((x) => x.buf === buf && !x.busy); if (!e) return null;
    e.busy = true; e.used = ++poolTick; return e;
}
function registerStretch(buf: AudioBuffer, node: unknown): PoolEntry {
    const e: PoolEntry = { node, buf, busy: true, used: ++poolTick }; stretchPool.push(e);
    while (stretchPool.length > STRETCH_POOL_MAX) {
        const idle = stretchPool.filter((x) => !x.busy).sort((a, b) => a.used - b.used)[0]; if (!idle) break;
        stretchPool.splice(stretchPool.indexOf(idle), 1);
        try { void (idle.node as { dropBuffers(): unknown }).dropBuffers(); } catch { /* */ }
    }
    return e;
}
export const stretchPoolSize = () => stretchPool.length;
/** Load a track into an idle stretch worklet ahead of the first click (realtime only): the resample and the copy of the whole decoded track are what made the first click 2-3 s slow.
 *  Returns true when a worklet now holds this buffer (already there counts). A playing set is never touched: the caller skips while audio runs. */
export async function prewarmStretch(ctx: BaseAudioContext, buf: AudioBuffer, stretchFn: ((c: BaseAudioContext, o?: AudioWorkletNodeOptions) => Promise<unknown>) | null): Promise<boolean> {
    if (!stretchFn || !isRealtime(ctx)) return false;
    if (stretchPool.some((x) => x.buf === buf)) return true;
    const st = await stretchFn(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }) as { addBuffers(b: Float32Array[], t?: ArrayBuffer[]): Promise<void> | void };
    const rb = await bufferAtRate(ctx, buf);
    const L = rb.getChannelData(0).slice(), R = (rb.numberOfChannels > 1 ? rb.getChannelData(1) : rb.getChannelData(0)).slice();
    await st.addBuffers([L, R], [L.buffer, R.buffer]);
    if (stretchPool.some((x) => x.buf === buf)) return true; // another path loaded it meanwhile
    registerStretch(buf, st).busy = false;
    return true;
}
/** ms from now until a stretch node should be stopped: the context time of its end (start + min(planned length, source left)) minus the context time now */
export const stopDelayMs = (now: number, startWall: number, stopWall: number, left: number): number => Math.max(0, startWall + Math.min(stopWall - startWall, left) - now) * 1000 + 100;

export async function buildTrack(ctx: BaseAudioContext, tr: StudioTrack, rate: number, startWall: number, startSrc: number, stopWall: number, dest: AudioNode, stretchFn: ((c: BaseAudioContext, o?: AudioWorkletNodeOptions) => Promise<unknown>) | null, loop?: { srcStart: number; srcEnd: number }, dualFilter = false): Promise<BuiltTrack> {
    const gain = ctx.createGain(); const out = ctx.createGain();
    const eqL = ctx.createBiquadFilter(); eqL.type = 'lowshelf'; eqL.frequency.value = 250;
    const eqM = ctx.createBiquadFilter(); eqM.type = 'peaking'; eqM.frequency.value = 1200; eqM.Q.value = 0.7;
    const eqH = ctx.createBiquadFilter(); eqH.type = 'highshelf'; eqH.frequency.value = 4000;
    const filt = ctx.createBiquadFilter(); filt.Q.value = dualFilter ? FLAT_Q : 1;
    let filtHp: BiquadFilterNode | undefined;
    if (dualFilter) {
        filt.type = 'lowpass'; filt.frequency.value = 20000;
        filtHp = ctx.createBiquadFilter(); filtHp.type = 'highpass'; filtHp.frequency.value = 20; filtHp.Q.value = FLAT_Q;
        eqL.connect(eqM); eqM.connect(eqH); eqH.connect(filt); filt.connect(filtHp); filtHp.connect(gain); gain.connect(out); out.connect(dest);
    } else {
        eqL.connect(eqM); eqM.connect(eqH); eqH.connect(filt); filt.connect(gain); gain.connect(out); out.connect(dest);
    }
    let stop: () => void = () => undefined;
    const useStretch = !!stretchFn && (Math.abs(rate - 1) > 0.002 || !!tr.semis);
    if (useStretch) {
        // HQ key-locked tempo match (Signalsmith Stretch, MIT), fully preloaded through addBuffers.
        type Stretch = { addBuffers(b: Float32Array[], t?: ArrayBuffer[]): Promise<void> | void; dropBuffers(): Promise<void> | void; schedule(o: Record<string, unknown>): void; stop(): void; connect(n: AudioNode): void; disconnect(): void };
        // Realtime context: reuse a stretch worklet that already holds this track (see stretchPool). Every rebuild used to copy the whole
        // decoded track (about 140 MB for 6 minutes of stereo) into a new worklet on the main thread, which is what starved the audio on long tracks.
        const pooled = pooledStretch(ctx, tr.buf);
        let st: Stretch; let entry: PoolEntry | null = null;
        if (pooled) { entry = pooled; st = pooled.node as Stretch; }
        else {
            st = await stretchFn!(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }) as Stretch;
            const rb = await bufferAtRate(ctx, tr.buf);
            const L = rb.getChannelData(0).slice(), R = (rb.numberOfChannels > 1 ? rb.getChannelData(1) : rb.getChannelData(0)).slice();
            await st.addBuffers([L, R], [L.buffer, R.buffer]);
            if (isRealtime(ctx)) entry = registerStretch(tr.buf, st);
        }
        st.connect(eqL);
        // Measured (offline render, 126->120 BPM click grid): with addBuffers preloaded, the worklet
        // anchors source position `input` AT `output` time - any pre-delay shows up as audio that far EARLY.
        // So schedule the anchor exactly at the intended wall time.
        // Loop extension: the worklet's own loop (input wraps from loopEnd back to loopStart, position stays continuous), set on the ONE segment.
        // Never call schedule() a second time here: each call drops every segment whose output time is still ahead of the worklet clock,
        // so a later segment erased the start of a track that begins in the future (a click-to-play lead) and the track stayed silent until the loop point.
        const lp = loop && loop.srcEnd > startSrc ? loop : null;
        st.schedule({ output: Math.max(0, startWall), active: true, input: Math.max(0, startSrc), rate, semitones: tr.semis || 0, tonalityHz: 14000, loopStart: lp ? lp.srcStart : 0, loopEnd: lp ? lp.srcEnd : 0 });
        const left = loop ? Infinity : (tr.buf.duration - startSrc) / rate;
        // The stop must fire when the context clock reaches startWall + the playing length, NOT that length after now: a track that starts minutes into the set
        // used to be stopped before (or soon after) it began, so later tracks of a long set were silent (found Nov 30). stopDelayMs is unit tested.
        const timer = setTimeout(() => { try { st.stop(); } catch { /* */ } }, stopDelayMs(ctx.currentTime, startWall, stopWall, left));
        stop = () => { clearTimeout(timer); try { st.stop(); } catch { /* */ } try { st.disconnect(); } catch { /* */ } if (entry) entry.busy = false; };
    } else {
        const s = ctx.createBufferSource(); s.buffer = tr.buf; s.playbackRate.value = rate;
        s.connect(eqL); s.start(startWall, Math.min(startSrc, tr.buf.duration - 0.001));
        const extra: AudioBufferSourceNode[] = [];
        if (loop && loop.srcEnd > startSrc) { // loop extension: repeat [srcStart, srcEnd] back to back until stopWall (sample-accurate starts, no gap)
            const seg = (loop.srcEnd - loop.srcStart) / rate; let t = startWall + (loop.srcEnd - startSrc) / rate; s.stop(t);
            for (let k = 0; t < stopWall && k < 64; k++, t += seg) { const r = ctx.createBufferSource(); r.buffer = tr.buf; r.playbackRate.value = rate; r.connect(eqL); r.start(t, loop.srcStart); r.stop(Math.min(t + seg, Math.max(t + 0.01, stopWall))); extra.push(r); }
        } else s.stop(Math.max(startWall + 0.01, stopWall));
        stop = () => { for (const n of [s, ...extra]) { try { n.stop(); } catch { /* */ } try { n.disconnect(); } catch { /* */ } } };
    }
    return { out, gain, eqL, eqM, eqH, filt, filtHp, stop };
}

export interface StudioHandle {
    duration: number; timeline: StudioTimeline; startedAt: number;
    stop(): void;
    /** wall seconds elapsed since the mix started (0 before start) */
    elapsed(now: number): number;
}

/**
 * Build and start the mix on any BaseAudioContext (realtime preview or offline export).
 * t0: context-time the mix timeline starts at. One code path = preview and export sound identical.
 */
export async function buildMix(ctx: BaseAudioContext, A: StudioTrack, B: StudioTrack, spec: TransitionSpec, dest: AudioNode, stretchFn: ((c: BaseAudioContext, o?: AudioWorkletNodeOptions) => Promise<unknown>) | null, t0Real = 0.05, seek = 0): Promise<StudioHandle> {
    // seek: begin `seek` seconds into the mix; the origin moves back, running tracks start now at the right source offset
    const t0 = t0Real - seek;
    spec = fitLevel32(applyEqRecipe(spec), A, B);
    const tl = correctedTimeline(spec, A, B);
    B = withPitchFit(A, B, tl);
    const useLanes = Array.isArray(spec.lanes) && spec.lanes.length > 0;
    const aStart = Math.max(t0, t0Real), aSrc = (aStart - t0) * tl.rateA;
    const lp = helperOn(spec.loopExtend, 'loopExtend') ? loopFor(spec, A.meta, tl) : null; // short outro: repeat A's last bars so the blend is not left with silence
    const bStart = Math.max(t0 + tl.wallB0, t0Real), bSrc = tl.tBin + (bStart - (t0 + tl.wallB0)) * tl.rateB;

    if (useLanes) {
        // Unified v2 mixer-automation path (Studio preview and offline WAV export run this exact graph)
        const laneTl = { wallStart: tl.wallStart, beatLenMaster: tl.beatLenMaster, lengthBeats: spec.lengthBeats, t0 };
        const mixSum = ctx.createGain();
        const a = await buildTrack(ctx, A, tl.rateA, aStart, aSrc, Math.max(t0Real + 0.02, t0 + (lp ? tl.wallEnd : tl.wallAStop)), mixSum, stretchFn, lp || undefined, true);
        const b = await buildTrack(ctx, B, tl.rateB, bStart, bSrc, Math.max(t0Real + 0.02, t0 + tl.duration + 0.1), mixSum, stretchFn, undefined, true);
        if (helperOn(spec.loudnessMatch, 'loudnessMatch')) {
            const winS = Math.min(16, spec.lengthBeats * tl.beatLenMaster), tr = matchTrimDb(loudnessDb(chansOf(A.buf), A.buf.sampleRate, tl.tAstart, tl.tAstart + winS * tl.rateA), loudnessDb(chansOf(B.buf), B.buf.sampleRate, tl.tBin, tl.tBin + winS * tl.rateB));
            b.out.gain.value *= Math.pow(10, tr / 20);
        }
        const laneBus = buildLaneBus(
            ctx,
            { preFader: a.filtHp!, gain: a.gain, eqL: a.eqL, eqM: a.eqM, eqH: a.eqH, filtLp: a.filt, filtHp: a.filtHp! },
            { preFader: b.filtHp!, gain: b.gain, eqL: b.eqL, eqM: b.eqM, eqH: b.eqH, filtLp: b.filt, filtHp: b.filtHp! },
            laneTl,
            dest,
            true,
        );
        mixSum.connect(laneBus.sum);
        runLanesOnBus(ctx, spec.lanes!, laneTl, laneBus.ports);
        return {
            duration: tl.duration, timeline: tl, startedAt: t0,
            stop: () => { a.stop(); b.stop(); laneBus.stop(); try { mixSum.disconnect(); } catch { /* */ } },
            elapsed: (now: number) => Math.max(0, Math.min(tl.duration, now - t0)),
        };
    }

    const fxBus = buildFxBus(ctx, spec, tl, t0, dest);
    const a = await buildTrack(ctx, A, tl.rateA, aStart, aSrc, Math.max(t0Real + 0.02, t0 + (lp ? tl.wallEnd : tl.wallAStop)), fxBus.input, stretchFn, lp || undefined);
    const b = await buildTrack(ctx, B, tl.rateB, bStart, bSrc, Math.max(t0Real + 0.02, t0 + tl.duration + 0.1), fxBus.input, stretchFn);
    automate(a, b, spec, tl, t0, A.meta);
    if (helperOn(spec.loudnessMatch, 'loudnessMatch')) { // incoming track gets a static trim so its blend window is as loud as the outgoing one
        const winS = Math.min(16, spec.lengthBeats * tl.beatLenMaster), tr = matchTrimDb(loudnessDb(chansOf(A.buf), A.buf.sampleRate, tl.tAstart, tl.tAstart + winS * tl.rateA), loudnessDb(chansOf(B.buf), B.buf.sampleRate, tl.tBin, tl.tBin + winS * tl.rateB));
        b.out.gain.value *= Math.pow(10, tr / 20);
    }
    const plug = buildPluginBus(ctx, withVocalOut(spec, A.meta, B.meta), t0 + tl.wallStart, tl.beatLenMaster, { a: new Tap(ctx, a.out, fxBus.input), b: new Tap(ctx, b.out, fxBus.input), aPre: a.filt, bPre: b.filt }, helperOn(spec.echoChecks, 'echoChecks'));
    return {
        duration: tl.duration, timeline: tl, startedAt: t0,
        stop: () => { a.stop(); b.stop(); fxBus.stop(); plug.stop(); },
        elapsed: (now: number) => Math.max(0, Math.min(tl.duration, now - t0)),
    };
}

/** Bass hand-off. The volume crossfade multiplies every band, so before the swap A's low band is lifted by 1/gainA and after it B's by 1/gainB (capped at +6 dB):
 *  the bass the listener hears stays at the level of one full track, with one kick and one bassline, and flips at the swap beat in about 12 ms. */
export const BASS_COMP_MAX_DB = 6;
export const bassCompDb = (g: number) => Math.min(BASS_COMP_MAX_DB, -20 * Math.log10(Math.max(1e-3, g)));
function scheduleBassSwap(pa: AudioParam, pb: AudioParam, tl: StudioTimeline, spec: TransitionSpec, t0: number, gradual = false) {
    const { wallStart, beatLenMaster } = tl, L = Math.max(1, Math.round(spec.lengthBeats)), S = Math.max(1, Math.min(L, spec.bassSwapBeat as number)), cut = LOW_KILL_DB, ramp = 0.012;
    const w = (beat: number) => t0 + wallStart + beat * beatLenMaster;
    pa.setValueAtTime(0, 0); pb.setValueAtTime(cut, 0);
    if (gradual) {
        // gradual hand-off: over two bars centred on the swap beat, A's lows ease down while B's ease up (two basslines overlap for that bar, but each is below full level)
        const g0 = Math.max(0, S - 4), g1 = Math.min(L, S + 4); // two bars wide
        for (let i = 0; i < g0; i++) pa.linearRampToValueAtTime(bassCompDb(xfadeGains(evalCurve(spec.curves.xfade, i)).gA), w(i));
        // equal-power in amplitude (a ramp in dB would leave a hole in the bass half-way): A runs cos, B runs sin, from the comp levels at g0 and g1
        const aA = Math.pow(10, bassCompDb(xfadeGains(evalCurve(spec.curves.xfade, g0)).gA) / 20), aB = Math.pow(10, bassCompDb(xfadeGains(evalCurve(spec.curves.xfade, g1)).gB) / 20), N = Math.max(4, (g1 - g0) * 4);
        const dbOf = (x: number) => Math.max(cut, 20 * Math.log10(Math.max(1e-6, x)));
        pa.linearRampToValueAtTime(dbOf(aA), w(g0)); pb.setValueAtTime(cut, w(g0));
        for (let k = 1; k <= N; k++) { const u = k / N, t = w(g0 + (g1 - g0) * u); pa.linearRampToValueAtTime(u >= 1 ? cut : dbOf(aA * Math.cos(u * Math.PI / 2)), t); pb.linearRampToValueAtTime(dbOf(aB * Math.sin(u * Math.PI / 2)), t); }
        pa.setValueAtTime(cut, w(g1) + 0.001);
        for (let i = g1 + 1; i <= L; i++) pb.linearRampToValueAtTime(bassCompDb(xfadeGains(evalCurve(spec.curves.xfade, i)).gB), w(i));
        pb.linearRampToValueAtTime(0, w(L) + 0.5 * beatLenMaster);
        return;
    }
    for (let i = 0; i < S; i++) pa.linearRampToValueAtTime(bassCompDb(xfadeGains(evalCurve(spec.curves.xfade, i)).gA), w(i));
    pa.linearRampToValueAtTime(bassCompDb(xfadeGains(evalCurve(spec.curves.xfade, S)).gA), w(S) - ramp); pa.linearRampToValueAtTime(cut, w(S));
    pb.setValueAtTime(cut, w(S) - ramp); pb.linearRampToValueAtTime(bassCompDb(xfadeGains(evalCurve(spec.curves.xfade, S)).gB), w(S));
    for (let i = S + 1; i <= L; i++) pb.linearRampToValueAtTime(bassCompDb(xfadeGains(evalCurve(spec.curves.xfade, i)).gB), w(i));
    pb.linearRampToValueAtTime(0, w(L) + 0.5 * beatLenMaster); pa.setValueAtTime(cut, w(S) + 0.001);
}

/** Master beats from the blend start to the end of the outgoing track's current phrase (next 8-bar boundary; a full 32 beats when the blend starts on a phrase boundary).
 *  Incoming highs wait for it (Ibrahim: nothing new from B before the end of the current phrase), even when the blend is longer than a phrase. */
export function phraseEndBeat(spec: Pick<TransitionSpec, 'startBeatA' | 'masterBpm'>, metaA?: TrackMeta): number {
    const fallback = 32;
    if (!metaA || !(metaA.bpm > 0)) return fallback;
    const t0 = metaA.firstBeat + spec.startBeatA * 60 / metaA.bpm, cues = phrasePoints(metaA);
    if (!cues) return fallback;
    const next = cues.find((c) => c.t > t0 + 0.25 * 60 / metaA.bpm); // a start on a cue counts as the start of its phrase, so the phrase ends at the following cue
    const sec = next ? next.t - t0 : (cues.length ? 32 * 60 / metaA.bpm : fallback * 60 / spec.masterBpm);
    return Math.max(1, sec * spec.masterBpm / 60);
}
/** the incoming-highs lane with the phrase gate applied: held closed until the gate, then it opens gradually over the rest of the blend (at least 8 beats, so it never steps) */
export function gateHighLane(curve: CurvePoint[], L: number, gate: number): CurvePoint[] {
    if (L <= 8) return curve;
    const g = Math.max(0, Math.min(gate, L - 8)), sm = (u: number) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };
    return Array.from({ length: Math.round(L) + 1 }, (_, i) => ({ beat: i, v: i <= g ? 0 : evalCurve(curve, i) * sm((i - g) / Math.max(8, L - g)) }));
}

export function automate(a: BuiltTrack, b: BuiltTrack, spec: TransitionSpec, tl: StudioTimeline, t0: number, metaA?: TrackMeta) {
    // A: outgoing. Filter lane drives a low-pass sweep down. B: incoming, high-pass opens up.
    a.filt.type = 'lowpass'; b.filt.type = 'highpass';
    if (spec.curves.indep) { // R25: every deck on its own lanes, no coupling, no bass-swap helper, no phrase gate
        const d = spec.curves.indep, id = (v: number) => v, last = (pts: CurvePoint[]) => pts[pts.length - 1]?.v ?? 0, first = (pts: CurvePoint[]) => pts[0]?.v ?? 0;
        const flat1: CurvePoint[] = [{ beat: 0, v: 1 }, { beat: Math.max(1, spec.lengthBeats), v: 1 }]; // no-dip rule: a deck's fader never moves in a transition, whatever curve the spec holds
        scheduleLane(a.gain.gain, tl, spec, flat1, id, { pre: 1, post: 1, postRampBeats: 0, t0 });
        scheduleLane(b.gain.gain, tl, spec, flat1, id, { pre: 1, post: 1, postRampBeats: 0, t0 });
        for (const [k, key] of [['low', 'eqL'], ['mid', 'eqM'], ['high', 'eqH']] as const) {
            scheduleLane(a[key].gain, tl, spec, d.eqA[k], id, { pre: first(d.eqA[k]), post: last(d.eqA[k]), t0 });
            scheduleLane(b[key].gain, tl, spec, d.eqB[k], id, { pre: first(d.eqB[k]), post: last(d.eqB[k]), t0 });
        }
        scheduleLane(a.filt.frequency, tl, spec, spec.curves.filter, filterHzA, { pre: 0, post: 0, t0 });
        scheduleLane(b.filt.frequency, tl, spec, spec.curves.filter, filterHzB, { pre: 0, post: 0, t0 });
        return;
    }
    scheduleLane(a.gain.gain, tl, spec, spec.curves.xfade, (x) => xfadeGains(x).gA, { pre: 0, post: 1, postRampBeats: 0, t0 });
    scheduleLane(b.gain.gain, tl, spec, spec.curves.xfade, (x) => xfadeGains(x).gB, { pre: 0, post: 1, postRampBeats: 0, t0 });
    // pre-state: A full, B silent (map()s above already do this with x=0 / x=1 complements)
    for (const [lane, key] of [['eqLow', 'eqL'], ['eqMid', 'eqM'], ['eqHigh', 'eqH']] as const) {
        if (lane === 'eqLow' && spec.bassSwapBeat !== undefined) { scheduleBassSwap(a.eqL.gain, b.eqL.gain, tl, spec, t0, gradualBassOn(spec, metaA)); continue; }
        scheduleLane(a[key].gain, tl, spec, spec.curves[lane], (v) => eqDb(v).dBA, { pre: 0, post: 1, t0 });
        const hiGate = lane === 'eqHigh' && (spec as { gateHighs?: boolean }).gateHighs !== false;
        scheduleLane(b[key].gain, tl, spec, hiGate ? gateHighLane(spec.curves[lane], spec.lengthBeats, phraseEndBeat(spec, metaA)) : spec.curves[lane], (v) => eqDb(v).dBB, { pre: 0, post: 1, t0 });
    }
    scheduleLane(a.filt.frequency, tl, spec, spec.curves.filter, filterHzA, { pre: 0, post: 1, t0 });
    scheduleLane(b.filt.frequency, tl, spec, spec.curves.filter, filterHzB, { pre: 0, post: 0, t0 });
}

/** render the whole mix offline and return it as a 24-bit WAV blob, with its true peak and the mix length it used (this is the export path) */
export async function renderMixWav(sampleRate: number, A: StudioTrack, B: StudioTrack, spec: TransitionSpec, stretchFn: ((c: BaseAudioContext, o?: AudioWorkletNodeOptions) => Promise<unknown>) | null): Promise<{ blob: Blob; seconds: number; buffer: AudioBuffer; truePeakDb: number; mixSeconds: number }> {
    const tl = correctedTimeline(spec, A, B);
    const padStart = 0.05, padEnd = 0.25;
    const seconds = padStart + tl.duration + padEnd;
    const OC: typeof OfflineAudioContext | undefined = typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext : undefined;
    if (!OC) throw new Error('OfflineAudioContext is not available in this browser');
    const ctx = new OC(2, Math.ceil(seconds * sampleRate), sampleRate);
    // safety limiter: nothing upstream of the encoder limits, so the master goes through a soft-knee
    // shaper that cannot exceed -1.3 dBFS. Below -4.1 dBFS the curve is the identity.
    const dest = ctx.createGain();
    const lim = ctx.createWaveShaper();
    lim.curve = limiterCurve(); lim.oversample = '4x';
    dest.connect(lim); lim.connect(ctx.destination);
    await buildMix(ctx, A, B, spec, dest, stretchFn, padStart);
    const buffer = await ctx.startRendering();
    const chs = [buffer.getChannelData(0), buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : buffer.getChannelData(0)];
    return { blob: encodeWav(chs, sampleRate, 24), seconds: buffer.duration, buffer, truePeakDb: truePeakDb(buffer), mixSeconds: tl.duration };
}

// ---- transition presets (the shape, not the tracks): saved on this device ----
export interface TransitionPreset { name: string; lengthBeats: number; slideBeats: number; curves: TransitionCurves; fx?: FxSlot[]; /** plugin blocks and bass hand-off beat, so a saved preset is a whole chain (older presets have neither and leave the transition's blocks alone) */ plugins?: PluginInstance[]; bassSwapBeat?: number }
const PRESET_KEY = 'gate31.studio.presets.v1';
export function loadPresets(): TransitionPreset[] {
    try { const v = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]'); return Array.isArray(v) ? v.filter((p) => p && typeof p.name === 'string' && p.curves) : []; } catch { return []; }
}
export function savePreset(p: TransitionPreset): TransitionPreset[] {
    const all = loadPresets().filter((x) => x.name !== p.name); all.push(p);
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(all)); } catch { /* blocked */ }
    return all;
}
export function deletePreset(name: string): TransitionPreset[] {
    const all = loadPresets().filter((x) => x.name !== name);
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(all)); } catch { /* blocked */ }
    return all;
}
export function applyPreset(spec: TransitionSpec, p: TransitionPreset): TransitionSpec {
    return { ...spec, lengthBeats: p.lengthBeats, slideBeats: p.slideBeats, curves: JSON.parse(JSON.stringify(p.curves)) as TransitionCurves, fx: p.fx ? JSON.parse(JSON.stringify(p.fx)) as FxSlot[] : spec.fx, ...(p.plugins ? { plugins: (JSON.parse(JSON.stringify(p.plugins)) as PluginInstance[]).map((q, i) => ({ ...q, id: q.id + 'c' + i + Date.now().toString(36) })), bassSwapBeat: p.bassSwapBeat } : {}) };
}


/** R28: windows of the blend on each track's source clock, n equal pieces */
export const harmonyWindows = (tl: { tAstart: number; tBin: number; rateA: number; rateB: number; wallB0: number; wallEnd: number }) => (k: number, n: number): [number, number, number, number] => {
    const span = tl.wallEnd - tl.wallB0; return [tl.tAstart + span * tl.rateA * k / n, tl.tAstart + span * tl.rateA * (k + 1) / n, tl.tBin + span * tl.rateB * k / n, tl.tBin + span * tl.rateB * (k + 1) / n];
};
/** R28: if the notes of B fit A clearly better with B moved by 1 or 2 semitones across the blend, B is played that much shifted. Anything unsure (CHECK without a clear shift) changes nothing. */
export function withPitchFit(A: StudioTrack, B: StudioTrack, tl: { tAstart: number; tBin: number; rateA: number; rateB: number; wallB0: number; wallEnd: number }): StudioTrack {
    if ((globalThis as { __g31nopitch?: boolean }).__g31nopitch || !(tl.wallEnd - tl.wallB0 > 8)) return B;
    const t = harmonicTimeline(A.buf, B.buf, harmonyWindows(tl), 8, A.semis || 0, 0);
    return t.shiftSemitones ? { ...B, semis: Math.max(-2, Math.min(2, t.shiftSemitones)) } : B;
}
