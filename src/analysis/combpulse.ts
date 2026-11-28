// Pulse check that does NOT trust the printed beats. Window of 16 beats: does the low-mid band (100 to 300 Hz) show a regular pulse at the track tempo?
// Score = best comb phase / median comb phase, with the tempo refined +-3% per window (tracks drift). Control: the same score at a tempo 12% too fast or too slow must stay low (null).
// Measured on six real tracks (local, private): see docs/knowledge/DJ-RULES.md. Sources: Ellis 2007 (regular pulse), UvA 2013 (low band for the first bass drum) in src/knowledge/beatsources.ts.
import { kickEnvelope } from './drumlock';
import type { TrustSpan } from './beattrust';

export const PULSE_BAND: [number, number] = [100, 300];
export const PULSE_RATIO = 1.5;
export const PULSE_BEATS = 16;
/** both 8-beat halves of a window must also pulse, so a window cannot reach far into a gap */
export const HALF_RATIO = 1.3;
/** the pulse must also be loud: best-phase mean of the envelope (scaled so its 95th percentile is 1) at least this; silence or pad noise has a regular-looking ratio but no level */
export const LEVEL_FLOOR = 0.3;
/** at the best phase a beat has a hit when its envelope peak reaches HIT_LEVEL; at least MIN_HIT_SHARE of the beats must (one stray onset in a gap does not make a pulse) */
export const HIT_LEVEL = 0.3, MIN_HIT_SHARE = 0.6;
type Env = { env: Float32Array; rate: number };
const PHASES = 24;
function comb(e: Env, t0: number, P: number, nb: number): number {
    const sc: number[] = [], hitsAt: number[] = [];
    for (let k = 0; k < PHASES; k++) {
        let s = 0, h = 0;
        for (let j = 0; j < nb; j++) { const c = Math.round((t0 + (k / PHASES + j) * P) * e.rate) - 2; let m = 0; for (let i = Math.max(0, c); i < Math.min(e.env.length, c + 5); i++) if (e.env[i] > m) m = e.env[i]; s += m; if (m >= HIT_LEVEL) h++; }
        sc.push(s / nb); hitsAt.push(h / nb);
    }
    let bi = 0; for (let k = 1; k < PHASES; k++) if (sc[k] > sc[bi]) bi = k;
    const md = [...sc].sort((a, b) => a - b)[PHASES >> 1];
    return sc[bi] >= LEVEL_FLOOR && hitsAt[bi] >= MIN_HIT_SHARE ? sc[bi] / (md + 1e-9) : 0;
}
/** best ratio over a few tempo refinements for the window starting at t0 */
export function pulseRatio(e: Env, t0: number, P: number, nb = PULSE_BEATS): number {
    let best = 0; for (const s of [0.97, 0.98, 0.99, 1, 1.01, 1.02, 1.03]) best = Math.max(best, comb(e, t0, P * s, nb));
    return best;
}
export function pulseEnvelope(x: Float32Array, sr: number): Env { const k = kickEnvelope(x, sr, PULSE_BAND[0], PULSE_BAND[1]); const p = Array.from(k.env).sort((a, b) => a - b)[Math.floor(k.env.length * 0.95)] || 1; return { env: k.env.map((v) => v / p), rate: k.rate }; }
/** windows (start times) where a pulse is found, at tempo period P (seconds per beat); mult != 1 gives the null control */
export function pulseWindows(e: Env, durationSec: number, P: number, mult = 1, thr = PULSE_RATIO, nb = PULSE_BEATS): { t0: number; ok: boolean }[] {
    const P2 = P * mult, out: { t0: number; ok: boolean }[] = [];
    for (let t0 = 0; t0 + nb * P2 * 1.05 < durationSec; t0 += 4 * P2) out.push({ t0, ok: pulseRatio(e, t0, P2, nb) > thr && pulseRatio(e, t0, P2, nb / 2) > HALF_RATIO && pulseRatio(e, t0 + (nb / 2) * P2, P2, nb / 2) > HALF_RATIO });
    return out;
}
export const pulseShare = (w: { ok: boolean }[]) => (w.length ? w.filter((v) => v.ok).length / w.length : 0);
/** merge pulsed windows into spans (each window covers nb beats, stepped by 4); spans shorter than minSeconds are dropped */
export function pulseSpans(e: Env, durationSec: number, P: number, minSeconds = 8): TrustSpan[] {
    const w = pulseWindows(e, durationSec, P), len = PULSE_BEATS * P, out: TrustSpan[] = [];
    for (const v of w) { if (!v.ok) continue; const last = out[out.length - 1]; if (last && v.t0 <= last.to) last.to = v.t0 + len; else out.push({ from: v.t0, to: v.t0 + len }); }
    return out.filter((s) => s.to - s.from >= minSeconds);
}

import { kickAtBeats } from './drumlock';
import { BeatLike } from './beattrust';
export const ALIGN_MS = 12;
const med = (v: number[]) => { const s = v.filter((n) => !Number.isNaN(n)).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
/** period of the trusted beats (median spacing), seconds; NaN when there are too few */
export function trustedPeriod(beats: BeatLike[], thr = 0.25): number {
    const t = beats.filter((b) => b.confidence >= thr); const d: number[] = [];
    for (let i = 1; i < t.length; i++) { const g = t[i].time_seconds - t[i - 1].time_seconds; if (g > 0.3 && g < 0.8) d.push(g); }
    return d.length >= 16 ? med(d) : NaN;
}
/** spans where a regular low-mid pulse exists AND the trusted printed beats sit on it (median offset within ALIGN_MS in the window). */
export function pulseAlignedSpans(x: Float32Array, sr: number, beats: BeatLike[], minSeconds = 8): TrustSpan[] {
    const P = trustedPeriod(beats); if (Number.isNaN(P)) return [];
    const e = pulseEnvelope(x, sr); if (!e.env.length) return [];
    const st = kickAtBeats(e, beats), len = PULSE_BEATS * P, out: TrustSpan[] = [];
    for (const w of pulseWindows(e, x.length / sr, P)) {
        if (!w.ok) continue;
        const o: number[] = []; beats.forEach((b, k) => { if (b.confidence >= 0.25 && b.time_seconds >= w.t0 && b.time_seconds < w.t0 + len) o.push(st[k].offsetMs); });
        if (o.length < 8 || !(Math.abs(med(o)) <= ALIGN_MS)) continue;
        const last = out[out.length - 1]; if (last && w.t0 <= last.to) last.to = w.t0 + len; else out.push({ from: w.t0, to: w.t0 + len });
    }
    // a window is longer than the pulse can be: pull each end in to the first and last printed beat with a real hit on it
    const hit = (tm: number) => { const c = Math.round(tm * e.rate); let m = 0; for (let i = Math.max(0, c - 4); i <= Math.min(e.env.length - 1, c + 4); i++) if (e.env[i] > m) m = e.env[i]; return m >= HIT_LEVEL; };
    const trimmed: TrustSpan[] = [];
    for (const s of out) {
        const inside = beats.filter((b) => b.time_seconds >= s.from && b.time_seconds <= s.to && hit(b.time_seconds));
        if (inside.length >= 2) trimmed.push({ from: inside[0].time_seconds, to: inside[inside.length - 1].time_seconds });
    }
    return trimmed.filter((s) => s.to - s.from >= minSeconds);
}
