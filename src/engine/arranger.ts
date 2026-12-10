// Gate 31 Arranger: chain an ordered track list into one continuous set.
// Each join is a full Studio TransitionSpec (curves + FX slots), edited in the same Studio editor.
// The set renders through one code path for preview and export (buildSet), like the Studio's buildMix.
//
// Tempo model (v1, documented limitation): one set master BPM — joins[0].masterBpm — applied to every
// join's timeline, so each track plays at a single consistent rate across its in-join and out-join.
// Per-join tempo maps are a later feature.
//
// FX model: one master FX bus for the whole set (gate -> pumper -> filter serial, delay/reverb/riser
// parallel). Every effect path is built once; each join's ON slots schedule their automation inside
// that join's absolute blend window. Outside every window the bus is transparent.

import { fitLevel32 } from './transition32';
import { measurePhase } from './phaseoffline';
import type { TrackMeta } from './engine';
import { FLAT_Q } from '../knowledge/eqmoves';
import { helperOn, getHelpers } from './helpers';
import { buildPluginBus, Tap } from './pluginbus';
import { withVocalOut } from './vocalout';
import { applyEqRecipe } from './recipe';
import { loudnessDb, matchTrimDb } from './loudness';
import {
    TransitionSpec, StudioTrack, StudioTimeline, StudioHandle, BuiltTrack, buildTrack,
    timeline, loopFor, evalCurve, xfadeGains, eqDb, filterHzA, filterHzB, FxSlot, MAX_FX_SLOTS, withPitchFit,
} from './studio';
import { encodeWav, limiterCurve, truePeakDb } from './recorder';

export interface SetPlan {
    masterBpm: number;
    tls: StudioTimeline[];   // one per join
    starts: number[];        // T[i]: seconds into the set when track i starts playing
    joinStart: number[];     // absolute blend start per join (seconds into the set)
    joinEnd: number[];       // absolute blend end per join
    trackStop: number[];     // when each track stops playing (seconds into the set)
    duration: number;        // total set length in seconds
}

/** chain the joins: track i+1 enters when join i says (wallB0), blend windows land on each track's own grid */
export function planSet(joins: TransitionSpec[], metas: TrackMeta[], bufs?: (AudioBuffer | undefined)[]): SetPlan {
    if (!joins.length || metas.length !== joins.length + 1) throw new Error('a set needs N tracks and N-1 transitions');
    const masterBpm = joins[0].masterBpm;
    // With the audio at hand, every join gets the same measured phase fix the Studio preview uses (start shift <= 40 ms, tempo trim <= 0.3%): B's hits are lined up with A's across the blend.
    const tls = joins.map((j, i) => {
        const sp = { ...j, masterBpm }, plain = timeline(sp, metas[i], metas[i + 1]), A = bufs?.[i], B = bufs?.[i + 1];
        if (!A || !B || (globalThis as { __g31nophase?: boolean }).__g31nophase) return plain;
        return timeline(sp, metas[i], metas[i + 1], measurePhase(A, B, plain));
    });
    const starts = [0];
    for (let i = 0; i < tls.length; i++) starts.push(starts[i] + tls[i].wallB0);
    const joinStart = tls.map((t, i) => starts[i] + t.wallStart);
    const joinEnd = tls.map((t, i) => starts[i] + t.wallEnd);
    const trackStop = tls.map((t, i) => starts[i] + t.wallAStop);
    joins.forEach((j, i) => { if (helperOn(j.loopExtend, 'loopExtend') && loopFor(j, metas[i], tls[i])) trackStop[i] = starts[i] + tls[i].wallEnd; }); // loop extension keeps the outgoing track playing to the end of the blend
    const last = metas.length - 1;
    const lastTl = tls[last - 1];
    trackStop.push(starts[last] + (metas[last].duration - lastTl.tBin) / lastTl.rateB);
    const duration = Math.max(...trackStop);
    return { masterBpm, tls, starts, joinStart, joinEnd, trackStop, duration };
}

// ---- per-track, full-lifetime automation ------------------------------------
// One node chain per track, plus an extra high-pass node inserted after the Studio chain's low-pass:
// the LP handles the exit sweep (A-side of the out-join), the HP handles the entrance sweep (B-side
// of the in-join), so middle tracks keep both sweeps. B-post == A-pre for gain/EQ (full gain, flat
// EQ), so holds between windows are seamless by construction.

type ParamLane = 'gain' | 'eqL' | 'eqM' | 'eqH';

/** per-beat events inside one join's window for one lane, mapped exactly like the Studio's automate() */
function laneEvents(role: 'A' | 'B', lane: ParamLane, spec: TransitionSpec, tl: StudioTimeline, windowStart: number): { t: number; v: number }[] {
    const out: { t: number; v: number }[] = [];
    const beat = tl.beatLenMaster, L = Math.max(1, Math.round(spec.lengthBeats));
    const ind = spec.curves.indep;
    if (ind) { // R25: independent deck lanes (gain 0..1, EQ in dB)
        const e = role === 'A' ? ind.eqA : ind.eqB, pts2 = lane === 'gain' ? (role === 'A' ? ind.gainA : ind.gainB) : lane === 'eqL' ? e.low : lane === 'eqM' ? e.mid : e.high;
        for (let b = 0; b <= L; b++) out.push({ t: windowStart + b * beat, v: evalCurve(pts2, b) });
        out.push({ t: windowStart + L * beat + (lane === 'gain' ? 0 : beat * 0.5), v: pts2.length ? pts2[pts2.length - 1].v : 0 });
        return out;
    }
    const pts = lane === 'gain' ? spec.curves.xfade : lane === 'eqL' ? spec.curves.eqLow : lane === 'eqM' ? spec.curves.eqMid : spec.curves.eqHigh;
    const map = (b: number): number => {
        const x = evalCurve(pts, b);
        if (lane === 'gain') return role === 'A' ? xfadeGains(x).gA : xfadeGains(x).gB;
        const d = eqDb(x);
        return role === 'A' ? d.dBA : d.dBB;
    };
    for (let b = 0; b <= L; b++) out.push({ t: windowStart + b * beat, v: map(b) });
    // post-state (matches the Studio: gain settles at the window end, EQ glides half a beat)
    const post = lane === 'gain' ? (role === 'A' ? 0 : 1) : (role === 'A' ? eqDb(1).dBA : eqDb(1).dBB);
    out.push({ t: windowStart + L * beat + (lane === 'gain' ? 0 : beat * 0.5), v: post });
    return out;
}

export function applyEvents(p: AudioParam, ev: { t: number; v: number }[]) {
    // ev[0] is the starting state (written at t = 0). After a seek the join events lie BEFORE t = 0 (t0 = now - seek); sorted by time they came first and the
    // starting state (silent for every track but the opener) was applied last, so every later track played 36 to 50 dB down (found Nov 30 by QA). The starting state goes first.
    if (ev.length > 1) { const lo = Math.min(...ev.slice(1).map((e) => e.t)); if (lo < ev[0].t) ev[0] = { t: lo - 1e-3, v: ev[0].v }; }
    ev.sort((a, b) => a.t - b.t);
    const dedup = ev.filter((e, k) => k === 0 || e.t > ev[k - 1].t + 1e-6);
    if (!dedup.length) return;
    p.setValueAtTime(dedup[0].v, Math.max(0, dedup[0].t));
    for (let k = 1; k < dedup.length; k++) p.linearRampToValueAtTime(dedup[k].v, Math.max(0.0001, dedup[k].t));
}

function automateSetTrack(nodes: BuiltTrack, hp: BiquadFilterNode, i: number, joins: TransitionSpec[], plan: SetPlan, t0: number) {
    const nJ = joins.length;
    // gain + EQ lanes: piecewise across the track's lifetime
    for (const lane of ['gain', 'eqL', 'eqM', 'eqH'] as ParamLane[]) {
        const p: AudioParam = lane === 'gain' ? nodes.gain.gain : lane === 'eqL' ? nodes.eqL.gain : lane === 'eqM' ? nodes.eqM.gain : nodes.eqH.gain;
        const ev: { t: number; v: number }[] = [];
        ev.push({ t: 0, v: lane === 'gain' ? (i === 0 ? 1 : 0) : 0 }); // full/flat for the opener, silent/flat otherwise
        if (i > 0) ev.push(...laneEvents('B', lane, joins[i - 1], plan.tls[i - 1], t0 + plan.joinStart[i - 1]));
        if (i < nJ) ev.push(...laneEvents('A', lane, joins[i], plan.tls[i], t0 + plan.joinStart[i]));
        applyEvents(p, ev);
    }
    // exit sweep: LP on the Studio chain's filter node
    nodes.filt.type = 'lowpass';
    {
        const ev = [{ t: 0, v: filterHzA(0) }];
        if (i < nJ) {
            const tl = plan.tls[i], spec = joins[i], beat = tl.beatLenMaster, L = Math.max(1, Math.round(spec.lengthBeats));
            const w0 = t0 + plan.joinStart[i];
            for (let b = 0; b <= L; b++) ev.push({ t: w0 + b * beat, v: filterHzA(evalCurve(spec.curves.filter, b)) });
            ev.push({ t: w0 + L * beat + beat * 0.5, v: filterHzA(1) });
        }
        applyEvents(nodes.filt.frequency, ev);
    }
    // entrance sweep: the inserted HP node
  {
        const ev = [{ t: 0, v: filterHzB(0) }];
        if (i > 0) {
            const tl = plan.tls[i - 1], spec = joins[i - 1], beat = tl.beatLenMaster, L = Math.max(1, Math.round(spec.lengthBeats));
            const w0 = t0 + plan.joinStart[i - 1];
            for (let b = 0; b <= L; b++) ev.push({ t: w0 + b * beat, v: filterHzB(evalCurve(spec.curves.filter, b)) });
            ev.push({ t: w0 + L * beat + beat * 0.5, v: filterHzB(0) });
        }
        applyEvents(hp.frequency, ev);
    }
}

// ---- set FX bus: all effect paths built once, each join's slots scheduled in its own window ----

/** a seek past a join puts its window before now: AudioParam times must not be negative (found Nov 30: seeking deep into a set threw and left the set silent) */
export const Z = (t: number) => Math.max(0, t);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const knob = (v: number) => clamp01(v / 100);

function makeSetIR(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const n = Math.max(1, Math.ceil(seconds * ctx.sampleRate));
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        let s = 987654 + c * 131;
        for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = ((s / 0x7fffffff) * 2 - 1) * Math.pow(1 - i / n, 2.4); }
    }
    return buf;
}

export interface SetFxBusHandle { input: GainNode; stop(): void }

export function buildSetFxBus(
    ctx: BaseAudioContext, joins: TransitionSpec[], plan: SetPlan, t0: number, dest: AudioNode,
): SetFxBusHandle {
    const input = ctx.createGain();
    const gateG = ctx.createGain(); gateG.gain.value = 1;
    const pumpG = ctx.createGain(); pumpG.gain.value = 1;
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 19000; flt.Q.value = 0.7;
    input.connect(gateG); gateG.connect(pumpG); pumpG.connect(flt); flt.connect(dest);
    const stops: Array<() => void> = [];

    // parallel paths, wet = 0 outside every window
    const maxDelay = Math.max(2, ...joins.map((j, i) => plan.tls[i].beatLenMaster * 2));
    const dly = ctx.createDelay(maxDelay);
    const dFb = ctx.createGain(); dFb.gain.value = 0;
    const dWet = ctx.createGain(); dWet.gain.value = 0;
    flt.connect(dly); dly.connect(dFb); dFb.connect(dly); dly.connect(dWet); dWet.connect(dest);
    const revSizes = joins.map((j) => (j.fx || []).find((s) => s && s.on && s.type === 'reverb')).filter(Boolean) as FxSlot[];
    const conv = ctx.createConvolver();
    conv.buffer = makeSetIR(ctx, revSizes.length ? Math.max(...revSizes.map((s) => 0.3 + knob(s.k1) * 2.2)) : 0.4);
    const rWet = ctx.createGain(); rWet.gain.value = 0;
    flt.connect(conv); conv.connect(rWet); rWet.connect(dest);

    joins.forEach((j, ji) => {
        const tl = plan.tls[ji];
        const W0 = t0 + plan.joinStart[ji], W1 = t0 + plan.joinEnd[ji], beat = tl.beatLenMaster;
        const slots = (j.fx || []).filter((s) => s && s.on).slice(0, MAX_FX_SLOTS);
        const get = (t: FxSlot['type']) => slots.find((s) => s.type === t);

        const gate = get('gate');
        if (gate) {
            const depth = knob(gate.k1), sub = gate.k2 < 50 ? beat / 2 : beat / 4;
            gateG.gain.setValueAtTime(1, Z(W0));
            for (let t = W0; t < W1 - 0.001; t += sub) {
                gateG.gain.setValueAtTime(1 - depth, Z(t));
                gateG.gain.linearRampToValueAtTime(1, Z(t + sub * 0.55));
            }
            gateG.gain.setValueAtTime(1, Z(W1));
        }
        const pump = get('pumper');
        if (pump) {
            const depth = knob(pump.k1) * 0.9, every = pump.k2 < 33 ? beat * 2 : pump.k2 < 66 ? beat : beat / 2;
            pumpG.gain.setValueAtTime(1, Z(W0));
            for (let t = W0; t < W1 - 0.001; t += every) {
                pumpG.gain.setValueAtTime(1 - depth, Z(t));
                pumpG.gain.linearRampToValueAtTime(1, Z(t + every * 0.85));
            }
            pumpG.gain.setValueAtTime(1, Z(W1));
        }
        const fl = get('filter');
        if (fl) {
            flt.Q.setValueAtTime(0.7 + knob(fl.k2) * 11, Z(W0));
            const bottom = Math.max(60, 19000 * Math.pow(250 / 19000, knob(fl.k1)));
            flt.frequency.setValueAtTime(19000, Z(W0));
            flt.frequency.exponentialRampToValueAtTime(bottom, Z(W1));
            flt.frequency.exponentialRampToValueAtTime(19000, Z(W1 + beat * 0.5));
            flt.Q.setValueAtTime(0.7, Z(W1 + beat * 0.5));
        }
        const dl = get('delay');
        if (dl) {
            const time = dl.k1 < 33 ? beat / 2 : dl.k1 < 66 ? beat : beat * 1.5;
            dly.delayTime.setValueAtTime(time, Z(W0));
            dFb.gain.setValueAtTime(Math.min(0.45, knob(dl.k2) * 0.5), Z(W0));
            dWet.gain.setValueAtTime(0, Z(W0));
            dWet.gain.linearRampToValueAtTime(0.35, Z(W0 + beat));
            dWet.gain.setValueAtTime(0.35, Z(W1));
            dWet.gain.linearRampToValueAtTime(0, Z(W1 + beat * 2));
            dFb.gain.linearRampToValueAtTime(0, Z(W1 + beat * 2 + 0.05));
        }
        const rv = get('reverb');
        if (rv) {
            const amt = 0.08 + knob(rv.k2) * 0.4;
            rWet.gain.setValueAtTime(0, Z(W0));
            rWet.gain.linearRampToValueAtTime(amt, Z(W0 + beat));
            rWet.gain.setValueAtTime(amt, Z(W1));
            rWet.gain.linearRampToValueAtTime(0, Z(W1 + beat));
        }
        const ris = get('riser');
        if (ris) {
            const len = (W1 - W0) + 0.3;
            const nb = ctx.createBuffer(2, Math.max(1, Math.ceil(len * ctx.sampleRate)), ctx.sampleRate);
            for (let c = 0; c < 2; c++) {
                const d = nb.getChannelData(c);
                let s = 24680 + c * 97 + ji * 7;
                for (let q = 0; q < d.length; q++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[q] = (s / 0x7fffffff) * 2 - 1; }
            }
            const src = ctx.createBufferSource(); src.buffer = nb;
            const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
            bp.frequency.setValueAtTime(500, Z(W0));
            bp.frequency.exponentialRampToValueAtTime(600 + knob(ris.k2) * 7000, Z(W1));
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, Z(W0));
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, knob(ris.k1) * 0.4), Z(W1));
            g.gain.linearRampToValueAtTime(0, Z(W1 + 0.08));
            src.connect(bp); bp.connect(g); g.connect(dest);
            src.start(Z(W0)); src.stop(Z(W1 + 0.15));
            stops.push(() => { try { src.stop(); } catch { /* already stopped */ } });
        }
    });

    return { input, stop: () => stops.forEach((s) => s()) };
}

// ---- the set itself ----------------------------------------------------------

/**
 * Build and start the whole set on any BaseAudioContext (realtime preview or offline export).
 * tracks.length = joins.length + 1. t0: context-time the set starts at.
 */
export async function buildSet(
    ctx: BaseAudioContext, tracks: StudioTrack[], joins: TransitionSpec[], dest: AudioNode,
    stretchFn: ((c: BaseAudioContext, o?: AudioWorkletNodeOptions) => Promise<unknown>) | null, t0Real = 0.05, seek = 0,
): Promise<StudioHandle & { dbg?: unknown }> {
    // seek: start playing `seek` seconds into the set. The timeline origin moves back by seek;
    // each track that is already running starts now, at the matching source offset.
    const t0 = t0Real - seek;
    joins = joins.map((j, i) => fitLevel32(applyEqRecipe(j), tracks[i], tracks[i + 1]));
    const plan = planSet(joins, tracks.map((t) => t.meta), tracks.map((t) => t.buf));
    tracks = tracks.slice(); for (let i = 0; i < joins.length; i++) tracks[i + 1] = withPitchFit(tracks[i], tracks[i + 1], plan.tls[i]); // R28, in set order: a shifted track is compared as it will sound
    const fxBus = buildSetFxBus(ctx, joins, plan, t0, dest);
    const nJ = joins.length;
    const nodes: BuiltTrack[] = [];
    const hps: BiquadFilterNode[] = [];
    for (let i = 0; i < tracks.length; i++) {
        const srcOff = i > 0 ? plan.tls[i - 1].tBin : 0;
        const rate = i < nJ ? plan.tls[i].rateA : plan.tls[i - 1].rateB;
        let startWall = t0 + plan.starts[i];
        const stopWall = Math.max(t0Real + 0.02, t0 + plan.trackStop[i] + (i === tracks.length - 1 ? 0.1 : 0));
        let src = srcOff;
        if (startWall < t0Real) { src += (t0Real - startWall) * rate; startWall = t0Real; }
        const lp = i < nJ && helperOn(joins[i].loopExtend, 'loopExtend') ? loopFor(joins[i], tracks[i].meta, plan.tls[i]) : null;
        const nd = await buildTrack(ctx, tracks[i], rate, startWall, src, stopWall, fxBus.input, stretchFn, lp || undefined);
        // insert the entrance HP between the Studio chain's LP and the track gain
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = filterHzB(0); hp.Q.value = FLAT_Q;
        nd.filt.disconnect(); nd.filt.connect(hp); hp.connect(nd.gain);
        nodes.push(nd); hps.push(hp);
    }
    // loudness match per join (spec.loudnessMatch): track i+1 gets a static trim so its blend window is as loud as track i's, carried along the chain (limits -9..+6 dB per join)
    { let carry = 0; for (let i = 0; i < nJ; i++) { if (!helperOn(joins[i].loudnessMatch, 'loudnessMatch')) { carry = 0; continue; } const tl = plan.tls[i], w = Math.min(16, joins[i].lengthBeats * tl.beatLenMaster), A = tracks[i].buf, B = tracks[i + 1].buf, ch = (x: AudioBuffer) => Array.from({ length: Math.min(2, x.numberOfChannels) }, (_, c) => x.getChannelData(c));
        const la = loudnessDb(ch(A), A.sampleRate, tl.tAstart, tl.tAstart + w * tl.rateA), lb = loudnessDb(ch(B), B.sampleRate, tl.tBin, tl.tBin + w * tl.rateB); carry = matchTrimDb(la === null ? null : la + carry, lb);
        nodes[i + 1].out.gain.value *= Math.pow(10, carry / 20); } }
    nodes.forEach((nd, i) => automateSetTrack(nd, hps[i], i, joins, plan, t0));
    // transition plugins: each track keeps one tap on its output, so a track that is B in one join and A in the next chains both
    // Vocal Out / Vocal Dip per join (same rule as the Studio's buildMix): automatic block on the outgoing track, over the overlap when the vocal maps are known
    const jp = joins.map((j, i) => withVocalOut(j, tracks[i]?.meta, tracks[i + 1]?.meta));
    const taps = nodes.some((_, i) => i < nJ && jp[i]?.length) ? nodes.map((nd) => new Tap(ctx, nd.out, fxBus.input)) : [];
    const plugs = taps.length ? joins.map((j, i) => buildPluginBus(ctx, jp[i], t0 + plan.joinStart[i], plan.tls[i].beatLenMaster, { a: taps[i], b: taps[i + 1], aPre: nodes[i].filt }, helperOn(j.echoChecks, 'echoChecks'))) : [];
    return {
        duration: plan.duration, timeline: plan.tls[0], startedAt: t0, dbg: { nodes, hps },
        stop: () => { nodes.forEach((nd) => nd.stop()); fxBus.stop(); plugs.forEach((h) => h.stop()); },
        elapsed: (now: number) => Math.max(0, Math.min(plan.duration, now - t0)),
    };
}

/** render the whole set offline as one 24-bit WAV (the full-set export path) */
export async function renderSetWav(
    sampleRate: number, tracks: StudioTrack[], joins: TransitionSpec[],
    stretchFn: ((c: BaseAudioContext, o?: AudioWorkletNodeOptions) => Promise<unknown>) | null,
    onProgress?: (frac: number) => void,
): Promise<{ blob: Blob; seconds: number; buffer: AudioBuffer; truePeakDb: number }> {
    const plan = planSet(joins, tracks.map((t) => t.meta), tracks.map((t) => t.buf));
    const padStart = 0.05, padEnd = 0.75; // tail covers delay/reverb rings
    const seconds = padStart + plan.duration + padEnd;
    const OC: typeof OfflineAudioContext | undefined = typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext : undefined;
    if (!OC) throw new Error('OfflineAudioContext is not available in this browser');
    const ctx = new OC(2, Math.ceil(seconds * sampleRate), sampleRate);
    // safety limiter: nothing upstream of the encoder limits, so the master goes through a soft-knee
    // shaper that cannot exceed -1.3 dBFS. Below -4.1 dBFS the curve is the identity.
    const dest = ctx.createGain();
    const lim = ctx.createWaveShaper();
    lim.curve = limiterCurve(); lim.oversample = '4x';
    dest.connect(lim); lim.connect(ctx.destination);
    await buildSet(ctx, tracks, joins, dest, stretchFn, padStart);
    // progress: park the render at checkpoints, report, resume. Suspend/resume does not alter the output.
    if (onProgress && ctx.suspend) {
        const step = 2; // seconds of rendered audio per checkpoint
        for (let t = step; t < seconds; t += step) {
            const at = t;
            void ctx.suspend(at).then(() => { onProgress(Math.min(1, at / seconds)); void ctx.resume(); });
        }
    }
    const buffer = await ctx.startRendering();
    onProgress?.(1);
    const chs = [buffer.getChannelData(0), buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : buffer.getChannelData(0)];
    return { blob: encodeWav(chs, sampleRate, 24), seconds: buffer.duration, buffer, truePeakDb: truePeakDb(buffer) };
}

const fmtClock = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
/** The tail a file carries past the end of the music, named rather than added silently. */
const tailText = (fileSeconds: number, musicSeconds: number): string => {
    const tail = Math.max(0, fileSeconds - musicSeconds);
    return tail >= 0.05 ? `, plus ${tail.toFixed(2)} s of tail for effects` : '';
};

/** What the set export reports. The number is the set's own length, the same one the timeline shows, and the tail the
 *  file carries for delay and reverb rings is named rather than added silently (that tail is padStart + padEnd in
 *  renderSetWav). Without this the timeline said 2:55 and the export said 2:56 for the same set. */
export function exportLine(setSeconds: number, fileSeconds: number, tracks: number): string {
    return `Set exported (${fmtClock(setSeconds)} of set, ${tracks} tracks, WAV 24-bit 48 kHz${tailText(fileSeconds, setSeconds)}).`;
}

/** The single-mix export's line, the same shape as exportLine: the mix's own length, the tail named, then the peak.
 *  mixSeconds comes back from renderMixWav, so the number is the one that was rendered, not a second guess at it. */
export function mixLine(mixSeconds: number, fileSeconds: number): string {
    return `Mix exported (${fmtClock(mixSeconds)} of mix, WAV 24-bit 48 kHz${tailText(fileSeconds, mixSeconds)}).`;
}

/** The peak check on every export, in one line. A file above -1 dBTP has no room left for the converter or codec
 *  that plays it next, so the export says so instead of leaving it for the ear to find. */
export const TP_CEILING_DB = -1;
export function exportPeakLine(truePeakDb: number, ceilingDb: number = TP_CEILING_DB): string {
    if (!Number.isFinite(truePeakDb)) return 'True peak could not be measured.';
    const v = truePeakDb.toFixed(1);
    return truePeakDb > ceilingDb
        ? `True peak ${v} dBTP, above the ${ceilingDb} dBTP ceiling: this file can clip on playback or when it is converted.`
        : `True peak ${v} dBTP, under the ${ceilingDb} dBTP ceiling.`;
}

// ---- set persistence (this device) -------------------------------------------

export interface ArrangerSet { name: string; trackIds: string[]; joins: TransitionSpec[] }
const SET_KEY = 'gate31.arranger.set.v1';

export function loadSet(): ArrangerSet | null {
    try {
        const v = JSON.parse(localStorage.getItem(SET_KEY) || 'null');
        return v && Array.isArray(v.trackIds) && Array.isArray(v.joins) && v.trackIds.length === v.joins.length + 1 ? v : null;
    } catch { return null; }
}
export function saveSet(s: ArrangerSet): void {
    try { localStorage.setItem(SET_KEY, JSON.stringify(s)); } catch { /* blocked */ }
}
export function clearSet(): void {
    try { localStorage.removeItem(SET_KEY); } catch { /* blocked */ }
}
