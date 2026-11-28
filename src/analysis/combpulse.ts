// Pulse check that does NOT trust the printed beats. Window of 16 beats: does the low-mid band (100 to 300 Hz) show a regular pulse at the track tempo?
// Score = best comb phase / median comb phase, with the tempo refined +-3% per window (tracks drift). Control: the same score at a tempo 12% too fast or too slow must stay low (null).
// Measured on six real tracks (local, private): see docs/knowledge/DJ-RULES.md. Sources: Ellis 2007 (regular pulse), UvA 2013 (low band for the first bass drum) in src/knowledge/beatsources.ts.
import { kickEnvelope, KICK_DELAY_MS } from './drumlock';
const FRAME_CENTRE_S = 512 / 2 / 22050;
import { trustedSpans as trustedSpansOf } from './beattrust';
import type { TrustSpan, BeatLike } from './beattrust';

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

export interface PulseFit { ratio: number; period: number; first: number; madMs: number }
/** the beat grid the pulse itself implies for the window at t0 (16 beats): period, time of the first beat, and how tightly the real hits sit on that grid. Independent of the printed beats. */
export function pulseFit(e: Env, t0: number, P: number, nb = PULSE_BEATS): PulseFit | null {
    let best: { ratio: number; per: number; k: number } | null = null;
    for (const s of [0.97, 0.98, 0.99, 1, 1.01, 1.02, 1.03]) for (let k = 0; k < PHASES; k++) {
        let sum = 0; for (let j = 0; j < nb; j++) { const c = Math.round((t0 + (k / PHASES + j) * P * s) * e.rate) - 2; let m = 0; for (let i = Math.max(0, c); i < Math.min(e.env.length, c + 5); i++) if (e.env[i] > m) m = e.env[i]; sum += m; }
        const r = sum / nb; if (!best || r > best.ratio) best = { ratio: r, per: P * s, k };
    }
    if (!best) return null;
    const per = best.per, g0 = t0 + best.k / PHASES * per, offs: number[] = [];
    for (let j = 0; j < nb; j++) { const c = (g0 + j * per) * e.rate, a = Math.max(0, Math.round(c) - 4), z = Math.min(e.env.length - 1, Math.round(c) + 4); let k = a; for (let i = a; i <= z; i++) if (e.env[i] > e.env[k]) k = i; offs.push((k - c) / e.rate * 1000); }
    const md = med(offs), mad = med(offs.map((v) => Math.abs(v - md)));
    // envelope frames are centred on their window (N/2 samples at 22050 Hz) and the kick delay is calibrated in drumlock: same correction as kickAtBeats
    return { ratio: best.ratio, period: per, first: g0 + md / 1000 + FRAME_CENTRE_S - KICK_DELAY_MS / 1000, madMs: mad };
}

export interface PulseRun { from: number; to: number; period: number; first: number; windows: number; fits: { t0: number; f: PulseFit }[] }
/** runs of consecutive pulsed windows whose fitted grids continue each other (the next window's first beat lands on the previous grid within TOL_MS, period within 1.5%). One run = one steady beat grid (first + k * period) that holds for from..to. */
export const RUN_TOL_MS = 12;
export function pulseRuns(e: Env, durationSec: number, P: number, minWindows = 3): PulseRun[] {
    const len = PULSE_BEATS * P, runs: PulseRun[] = []; let cur: { fits: { t0: number; f: PulseFit }[] } | null = null;
    const close = () => { if (cur && cur.fits.length >= minWindows) { const m = cur.fits; const per = med(m.map((v) => v.f.period)); const first = m[0].f.first; runs.push({ from: m[0].t0, to: m[m.length - 1].t0 + len, period: per, first, windows: m.length, fits: m }); } cur = null; };
    for (const w of pulseWindows(e, durationSec, P)) {
        const f = w.ok ? pulseFit(e, w.t0, P) : null;
        if (!f) { close(); continue; }
        if (cur) { const p = cur.fits[cur.fits.length - 1].f, ph = (f.first - p.first) / p.period, d = (ph - Math.round(ph)) * p.period * 1000; if (Math.abs(d) <= RUN_TOL_MS && Math.abs(f.period / p.period - 1) < 0.015) cur.fits.push({ t0: w.t0, f }); else { close(); cur = { fits: [{ t0: w.t0, f }] }; } }
        else cur = { fits: [{ t0: w.t0, f }] };
    }
    close(); return runs;
}

/** where the beat tracker is NOT trusted but a steady pulse run exists, the pulse's own grid (the fit of the nearest window, so tempo drift does not add up) gives the beat times. Returns a new list; beats are replaced only when the pulse beat is within 0.35 of a beat, otherwise left as printed. */
export function repairBeats<B extends BeatLike>(beats: B[], runs: PulseRun[], trusted: TrustSpan[], len: number): { beats: B[]; replaced: number } {
    let replaced = 0;
    const out = beats.map((b) => {
        if (b.confidence >= 0.25 && trusted.some((s) => b.time_seconds >= s.from - 0.01 && b.time_seconds <= s.to + 0.01)) return b;
        const r = runs.find((q) => b.time_seconds >= q.from && b.time_seconds < q.to); if (!r) return b;
        let w = r.fits[0], bd = Infinity; for (const v of r.fits) { const d = Math.abs(v.t0 + len / 2 - b.time_seconds); if (d < bd) { bd = d; w = v; } }
        const k = Math.round((b.time_seconds - w.f.first) / w.f.period), ideal = w.f.first + k * w.f.period;
        if (Math.abs(ideal - b.time_seconds) > 0.35 * w.f.period) return b;
        replaced++; return { ...b, time_seconds: Math.round(ideal * 1000) / 1000, confidence: Math.max(b.confidence, 0.5) };
    });
    return { beats: out, replaced };
}

export const REPAIR_MIN_WINDOWS = 40, REPAIR_MIN_AGREE = 0.95, REPAIR_AGREE_MS = 15;
export interface PulseRepairInfo { status: 'applied' | 'rejected'; reason: string; windows: number; agree: number; replaced: number }
/** Safe-to-repair test, computed per track from the audio itself: in windows where the tracker IS trusted, the pulse's own grid must agree with the printed beats (within 15 ms) in at least 95% of at least 40 windows. A track that cannot show that (too little trusted material, or too many wrong phases) is NOT repaired and its untrusted parts stay NOT SURE. */
export function repairIfSafe<B extends BeatLike>(x: Float32Array, sr: number, beats: B[]): { beats: B[]; info: PulseRepairInfo } {
    const none = (reason: string, windows = 0, agree = 0): { beats: B[]; info: PulseRepairInfo } => ({ beats, info: { status: 'rejected', reason, windows, agree, replaced: 0 } });
    const P = trustedPeriod(beats); if (Number.isNaN(P)) return none('too few trusted beats to learn the tempo');
    const e = pulseEnvelope(x, sr); if (!e.env.length) return none('no usable audio');
    const dur = x.length / sr, len = PULSE_BEATS * P, tr = trustedSpansOf(beats); let n = 0, ok = 0;
    for (const w of pulseWindows(e, dur, P)) {
        if (!w.ok || !tr.some((s) => s.from <= w.t0 && s.to >= w.t0 + len)) continue;
        const f = pulseFit(e, w.t0, P); if (!f) continue;
        const near = beats.filter((q) => q.confidence >= 0.25 && q.time_seconds >= w.t0 && q.time_seconds < w.t0 + len); if (near.length < 8) continue;
        const d = med(near.map((q) => { const ph = (q.time_seconds - f.first) / f.period; return (ph - Math.round(ph)) * f.period * 1000; })); n++; if (Math.abs(d) <= REPAIR_AGREE_MS) ok++;
    }
    const agree = n ? ok / n : 0;
    if (n < REPAIR_MIN_WINDOWS) return none(`only ${n} trusted windows to check against (need ${REPAIR_MIN_WINDOWS})`, n, agree);
    if (agree < REPAIR_MIN_AGREE) return none(`the pulse grid agrees with the trusted beats in only ${Math.round(agree * 100)}% of windows (need ${REPAIR_MIN_AGREE * 100}%)`, n, agree);
    const r = repairBeats(beats, pulseRuns(e, dur, P), tr, len);
    return { beats: r.beats, info: { status: 'applied', reason: 'the pulse grid agrees with the trusted beats', windows: n, agree, replaced: r.replaced } };
}
