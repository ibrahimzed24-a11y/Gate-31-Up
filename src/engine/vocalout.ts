import type { PluginInstance } from './plugins';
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

// ---- Vocal presence estimate (per track) and the per-transition switch ----
export interface VocalInfo { present: boolean | null; confidence: number }
export type VocalOutMode = 'auto' | 'on' | 'off';
export type VocalOutReason = 'both vocals' | 'forced on' | 'forced off' | 'unsure' | 'no vocals';

/** Is there a centred, pitched melody in the voice range for a good part of the track? An ESTIMATE from signal shape only (no model). It cannot tell a voice from a centred lead synth, and it misses voices whose pitch moves a lot. */
export function vocalPresence(chs: Float32Array[], sr: number): VocalInfo {
    const L = chs[0], R = chs.length > 1 ? chs[1] : chs[0], n = L.length, dur = n / sr; if (dur < 30) return { present: null, confidence: 0 };
    const D = Math.max(1, Math.round(sr / 11025)), sr2 = sr / D, FR = 256, lag0 = Math.floor(sr2 / 500), lag1 = Math.ceil(sr2 / 147);
    const hp = Math.exp(-2 * Math.PI * 250 / sr), lp = Math.exp(-2 * Math.PI * 4000 / sr);
    const WINS = 10, WS = 5; let valid = 0, vocal = 0;
    for (let w = 0; w < WINS; w++) {
        const a = Math.floor((0.1 + 0.8 * (w + 0.5) / WINS) * dur * sr - WS * sr / 2), b = a + WS * sr; if (a < 0 || b > n) continue;
        let h1 = 0, h2 = 0, p1 = 0, p2 = 0, acc = 0, k = 0; const c: number[] = [];
        for (let i = a; i < b; i++) {
            const M = (L[i] + R[i]) / 2;
            h1 += (1 - hp) * (M - h1); const x1 = M - h1; h2 += (1 - hp) * (x1 - h2); const x2 = x1 - h2; // two one-pole high-passes
            p1 += (1 - lp) * (x2 - p1); p2 += (1 - lp) * (p1 - p2); // two one-pole low-passes
            acc += p2; if (++k === D) { c.push(acc / D); acc = 0; k = 0; }
        }
        const nf = Math.floor(c.length / FR); if (nf < 20) continue;
        const en: number[] = [];
        for (let f = 0; f < nf; f++) { let e = 0; for (let i = 0; i < FR; i++) e += c[f * FR + i] ** 2; en.push(e); }
        const med = [...en].sort((x, y) => x - y)[nf >> 1]; let loud = 0, vc = 0;
        for (let f = 0; f < nf; f++) {
            if (en[f] < Math.max(med * 0.5, 1e-9)) continue; loud++;
            let best = 0; for (let lag = lag0; lag <= lag1; lag++) { let xy = 0, xx = 0; for (let i = 0; i + lag < FR; i++) { const u = c[f * FR + i], v = c[f * FR + i + lag]; xy += u * v; xx += u * u + v * v; } const r = xx > 0 ? 2 * xy / xx : 0; if (r > best) best = r; }
            if (best > 0.7) vc++;
        }
        if (loud < 10) continue; valid++; if (vc / loud >= 0.5) vocal++;
    }
    if (valid < 4) return { present: null, confidence: 0 };
    // Only a positive answer is ever given: a pitched, centred mid-range line for at least half of the sampled windows. Absence cannot be shown by this test, so everything else is 'unsure' (null).
    const frac = vocal / valid;
    return frac >= 0.5 ? { present: true, confidence: +Math.min(0.6, 0.2 + frac * 0.4).toFixed(2) } : { present: null, confidence: 0.2 };
}

/** Is Vocal Out on for this transition? 'auto' = on only when both tracks are estimated to have vocals; an unsure estimate leaves the audio alone. */
export function vocalOutActive(spec: { vocalOut?: VocalOutMode }, a?: { vocal?: VocalInfo }, b?: { vocal?: VocalInfo }): { active: boolean; reason: VocalOutReason } {
    const m = spec.vocalOut || 'auto';
    if (m === 'off') return { active: false, reason: 'forced off' };
    if (m === 'on') return { active: true, reason: 'forced on' };
    const pa = a?.vocal?.present ?? null, pb = b?.vocal?.present ?? null;
    if (pa === true && pb === true) return { active: true, reason: 'both vocals' };
    if (pa === false || pb === false) return { active: false, reason: 'no vocals' };
    return { active: false, reason: 'unsure' };
}

/** the plugin list a transition really plays: the spec's own blocks plus the automatic Vocal Out on the outgoing deck for the length of the blend (unless the DJ already put a Vocal Out block in the lane) */
export function withVocalOut(spec: { vocalOut?: VocalOutMode; lengthBeats: number; plugins?: PluginInstance[] }, a?: { vocal?: VocalInfo }, b?: { vocal?: VocalInfo }): PluginInstance[] | undefined {
    const own = spec.plugins; if (own?.some((p) => p.plugin === 'vocalOut' && p.on)) return own;
    if (!vocalOutActive(spec, a, b).active) return own;
    return [...(own || []), { id: 'auto-vocalOut', plugin: 'vocalOut', on: true, startBeat: 0, lengthBeats: spec.lengthBeats, amount: 100, main: 50, sync: 'beat', curve: 'lin', target: 'A', trigger: 'auto' }];
}
