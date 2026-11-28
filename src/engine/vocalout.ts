import type { PluginInstance } from './plugins';
import { getHelpers } from './helpers';
// Vocal Out helper: how much of a window the centre cancel would take out, and whether it is a good idea for this track. Pure maths on the samples, no audio nodes.
// The effect itself is the 'vocalOut' plugin in pluginbus.ts: out = in - depth * bandpass((L + R) / 2).
export interface VocalOutEstimate {
    /** how much quieter the 250 Hz - 4.8 kHz band gets, in dB (positive number). Big = a lot of centred content. It cannot tell a vocal from a centred snare or lead. */
    reductionDb: number;
    /** the mid-range is almost mono: cancelling would hollow out the whole track, not just the vocal */
    monoLike: boolean;
    /** almost nothing centred in the mid-range: the effect would do very little */
    littleCentre: boolean;
}
export function vocalOutEstimate(chs: Float32Array[], sr: number, from = 0, to = Infinity): VocalOutEstimate | null {
    if (chs.length < 2) return { reductionDb: Infinity, monoLike: true, littleCentre: false };
    const a = Math.max(0, Math.floor(from * sr)), b = Math.min(chs[0].length, Math.floor(to * sr)); if (b - a < sr) return null;
    const hp = (f: number) => Math.exp(-2 * Math.PI * f / sr), aL = hp(250), aH = hp(4800);
    let l1 = 0, l2 = 0, e0 = 0, e1 = 0, eS = 0;
    for (let i = a; i < b; i++) {
        const L = chs[0][i], R = chs[1][i], M = (L + R) / 2, S = (L - R) / 2;
        l1 += (1 - aL) * (M - l1); l2 += (1 - aH) * (M - l2); const bp = l2 - l1; // one-pole band around the voice
        e0 += L * L + R * R; const l = L - bp, r = R - bp; e1 += l * l + r * r; eS += S * S;
    }
    const red = 10 * Math.log10((e0 + 1e-12) / (e1 + 1e-12)), sideShare = eS / (e0 / 2 + 1e-12);
    return { reductionDb: +red.toFixed(1), monoLike: sideShare < 0.02, littleCentre: red < 0.5 };
}

// ---- Vocal map (per track) and the per-transition switch ----
export type VocalRegion = [number, number];
/** present: true = a pitched centred voice-range line was found (estimate); null = unsure. It is never false: this test cannot prove a track has no vocal.
 *  regions: where it was found, in seconds (merged windows, at least 6 s). null = unknown (nothing found). */
export interface VocalInfo { present: boolean | null; confidence: number; regions?: VocalRegion[] | null }
export type VocalOutMode = 'auto' | 'on' | 'off';
export type VocalMode = 'remove' | 'dip';
export type VocalOutReason = 'both vocals' | 'forced on' | 'forced off' | 'unsure' | 'no vocals' | 'no overlap';

/** Scan the whole track in 4 s windows every 2 s. A window counts as voiced when a pitched, centred line (250 Hz - 4 kHz, NSDF > 0.7) fills at least half of its loud frames.
 *  An ESTIMATE from signal shape only (no model). It cannot tell a voice from a centred lead synth, and it misses voices whose pitch moves a lot. */
export function vocalPresence(chs: Float32Array[], sr: number): VocalInfo {
    const L = chs[0], R = chs.length > 1 ? chs[1] : chs[0], n = L.length, dur = n / sr; if (dur < 30) return { present: null, confidence: 0, regions: null };
    const D = Math.max(1, Math.round(sr / 11025)), sr2 = sr / D, FR = 256, lag0 = Math.floor(sr2 / 500), lag1 = Math.ceil(sr2 / 147);
    const hp = Math.exp(-2 * Math.PI * 250 / sr), lp = Math.exp(-2 * Math.PI * 4000 / sr);
    const WS = 4, HOP = 2; const wins: { t: number; voiced: boolean }[] = [];
    // one pass: decimated centred band, then windows over it
    const c = new Float32Array(Math.floor(n / D)); { let h1 = 0, h2 = 0, p1 = 0, p2 = 0, acc = 0, k = 0, o = 0; for (let i = 0; i < n && o < c.length; i++) { const M = (L[i] + R[i]) / 2; h1 += (1 - hp) * (M - h1); const x1 = M - h1; h2 += (1 - hp) * (x1 - h2); const x2 = x1 - h2; p1 += (1 - lp) * (x2 - p1); p2 += (1 - lp) * (p1 - p2); acc += p2; if (++k === D) { c[o++] = acc / D; acc = 0; k = 0; } } }
    const fr = Math.floor(c.length / FR), en = new Float32Array(fr), voiced = new Uint8Array(fr);
    for (let f = 0; f < fr; f++) { let e = 0; for (let i = 0; i < FR; i++) e += c[f * FR + i] ** 2; en[f] = e; }
    const sorted = Array.from(en).sort((x, y) => x - y), med = sorted[fr >> 1], thr = Math.max(med * 0.5, 1e-9);
    for (let f = 0; f < fr; f++) {
        if (en[f] < thr) continue; let best = 0;
        for (let lag = lag0; lag <= lag1; lag++) { let xy = 0, xx = 0; for (let i = 0; i + lag < FR; i++) { const u = c[f * FR + i], v = c[f * FR + i + lag]; xy += u * v; xx += u * u + v * v; } const r = xx > 0 ? 2 * xy / xx : 0; if (r > best) best = r; }
        voiced[f] = best > PITCH_THR ? 2 : 1; // 2 = voiced, 1 = loud but not pitched, 0 = quiet
    }
    // syllabic modulation: the envelope of the band (one value per frame) band-passed at 3 to 8 Hz, relative to its mean. Singing and speech move at this rate; a held pad or lead does not.
    const fps0 = sr2 / FR, a8 = Math.exp(-2 * Math.PI * 8 / fps0), a3 = Math.exp(-2 * Math.PI * 3 / fps0), bp = new Float32Array(fr), envA = new Float32Array(fr); { let l8 = 0, l3 = 0; for (let f = 0; f < fr; f++) { const e = Math.sqrt(en[f]); envA[f] = e; l8 += (1 - a8) * (e - l8); l3 += (1 - a3) * (e - l3); bp[f] = l8 - l3; } }
    const fps = sr2 / FR; let valid = 0, vocal = 0;
    for (let t = 0; t + WS <= dur; t += HOP) {
        const a = Math.floor(t * fps), b = Math.min(fr, Math.floor((t + WS) * fps)); let loud = 0, vc = 0;
        for (let f = a; f < b; f++) { if (voiced[f]) { loud++; if (voiced[f] === 2) vc++; } }
        if (loud < 10) { wins.push({ t, voiced: false }); continue; } valid++; let me = 0, mr = 0; for (let f = a; f < b; f++) { me += envA[f]; mr += bp[f] * bp[f]; } const depth = me > 0 ? Math.sqrt(mr / Math.max(1, b - a)) / (me / Math.max(1, b - a)) : 0; const v = vc / loud >= 0.5 && depth >= MOD_THR; if (v) vocal++; wins.push({ t, voiced: v });
    }
    // merge voiced windows (one unvoiced window in between is bridged), drop regions under 6 s
    const regions: VocalRegion[] = []; let cur: VocalRegion | null = null, gap = 0;
    for (const w of wins) { if (w.voiced) { if (cur) { cur[1] = w.t + WS; } else cur = [w.t, w.t + WS]; gap = 0; } else if (cur && ++gap > 1) { regions.push(cur); cur = null; gap = 0; } }
    if (cur) regions.push(cur);
    const kept = regions.filter((r) => r[1] - r[0] >= 6).map((r) => [+r[0].toFixed(1), +r[1].toFixed(1)] as VocalRegion);
    if (valid < 4 || !kept.length) return { present: null, confidence: valid < 4 ? 0 : 0.2, regions: null };
    const share = vocal / valid; if (share < 0.5) return { present: null, confidence: 0.2, regions: null }; // a map is only given for tracks the test sees as voiced most of the time
    return { present: true, confidence: +Math.min(0.6, 0.2 + share * 0.4).toFixed(2), regions: kept };
}
const PITCH_THR = 0.6, MOD_THR = 0.11; // PITCH_THR: pitch correlation that counts as voiced; MOD_THR: least 3-8 Hz envelope depth. Both set from 3 real tracks with sung vocals plus synthetic negatives (see the vocal presence test): NOT validated on vocal-free real music.
export const inRegions = (regs: VocalRegion[] | null | undefined, t: number) => !!regs && regs.some((r) => t >= r[0] && t <= r[1]);

/** Where A and B both sing during this blend, in beats from the blend start (A's grid for A, B's grid for B). null when either map is unknown or they never overlap. */
export interface TrackGrid { bpm: number; firstBeat: number; vocal?: VocalInfo }
export function vocalOverlap(spec: { startBeatA: number; lengthBeats: number; slideBeats: number; bInBeat: number }, a?: TrackGrid, b?: TrackGrid): [number, number] | null {
    const ra = a?.vocal?.regions, rb = b?.vocal?.regions; if (!a || !b || !ra || !rb || !(a.bpm > 0) || !(b.bpm > 0)) return null;
    const bla = 60 / a.bpm, blb = 60 / b.bpm, tA0 = a.firstBeat + spec.startBeatA * bla, tB0 = b.firstBeat + spec.bInBeat * blb;
    let s = -1, e = -1;
    for (let x = 0; x <= spec.lengthBeats; x += 0.5) {
        const both = inRegions(ra, tA0 + x * bla) && x >= spec.slideBeats && inRegions(rb, tB0 + (x - spec.slideBeats) * blb);
        if (both) { if (s < 0) s = x; e = x; }
    }
    return s < 0 ? null : [s, Math.min(spec.lengthBeats, e + 0.5)];
}

/** Is Vocal Out (or the mid dip) on for this transition? 'auto' = only when both tracks are estimated to sing at the same time during the blend. An unsure map leaves the audio alone. */
export function vocalOutActive(spec: { vocalOut?: VocalOutMode; startBeatA?: number; lengthBeats?: number; slideBeats?: number; bInBeat?: number }, a?: TrackGrid, b?: TrackGrid): { active: boolean; reason: VocalOutReason; overlap: [number, number] | null } {
    const m = spec.vocalOut || getHelpers().vocalOut;
    const ov = spec.lengthBeats !== undefined ? vocalOverlap(spec as { startBeatA: number; lengthBeats: number; slideBeats: number; bInBeat: number }, a, b) : null;
    if (m === 'off') return { active: false, reason: 'forced off', overlap: ov };
    if (m === 'on') return { active: true, reason: 'forced on', overlap: ov };
    const pa = a?.vocal?.present ?? null, pb = b?.vocal?.present ?? null;
    if (pa === false || pb === false) return { active: false, reason: 'no vocals', overlap: null };
    if (pa === true && pb === true) {
        if (ov) return { active: true, reason: 'both vocals', overlap: ov };
        if (a?.vocal?.regions && b?.vocal?.regions && spec.lengthBeats !== undefined) return { active: false, reason: 'no overlap', overlap: null };
        return { active: true, reason: 'both vocals', overlap: null };
    }
    return { active: false, reason: 'unsure', overlap: null };
}

/** the plugin list a transition really plays: the spec's own blocks plus the automatic Vocal Out (or the mid dip) on the outgoing deck, only over the overlap when it is known, else for the whole blend.
 *  Skipped when the DJ already has a Vocal Out block on in the lane. */
export function withVocalOut(spec: { vocalOut?: VocalOutMode; vocalMode?: VocalMode; startBeatA: number; lengthBeats: number; slideBeats: number; bInBeat: number; plugins?: PluginInstance[] }, a?: TrackGrid, b?: TrackGrid): PluginInstance[] | undefined {
    const own = spec.plugins; if (own?.some((p) => (p.plugin === 'vocalOut' || p.plugin === 'vocalDip') && p.on)) return own;
    const v = vocalOutActive(spec, a, b); if (!v.active) return own;
    const dip = spec.vocalMode === 'dip', ov = v.reason === 'both vocals' ? v.overlap : null;
    const start = ov ? ov[0] : 0, len = ov ? Math.max(2, ov[1] - ov[0]) : spec.lengthBeats;
    return [...(own || []), { id: 'auto-vocalOut', plugin: dip ? 'vocalDip' : 'vocalOut', on: true, startBeat: start, lengthBeats: len, amount: 100, main: 50, sync: 'beat', curve: 'lin', target: 'A', trigger: 'auto' }];
}

/** Bass hand-off style. 'auto' and 'on': gradual, two bars wide (Ibrahim: no sudden removal). 'off': the old one-step hand-off. */
export function gradualBassOn(spec: { gradualBass?: 'auto' | 'on' | 'off'; startBeatA: number; lengthBeats: number }, _a?: TrackGrid): boolean {
    const m = spec.gradualBass || getHelpers().gradualBass; if (m !== 'auto') return m === 'on';
    return true; // Ibrahim: swaps are long and gradual, never a sudden removal. Only an explicit 'off' gives the one-step hand-off.
}

/** Length advice for a vocal-heavy blend: when both tracks sing during it, long blends are the most audible mistake. Cap near 8 bars (32 beats) and say why. Pure advice: the planner or the DJ applies it. */
export function vocalLengthAdvice(spec: { vocalOut?: VocalOutMode; startBeatA: number; lengthBeats: number; slideBeats: number; bInBeat: number }, a?: TrackGrid, b?: TrackGrid): { capBeats: number | null; reason: string } {
    const v = vocalOutActive({ ...spec, vocalOut: 'auto' }, a, b);
    if (v.active && v.reason === 'both vocals' && spec.lengthBeats > 32) return { capBeats: 32, reason: 'both tracks sing during this blend (estimate): keep it near 8 bars or switch to an echo out' };
    return { capBeats: null, reason: '' };
}
