// Drum check: are there real kick hits on the beats the tracker printed?
// The beat tracker prints beats everywhere, also over pads or vocals where there is no kick. Here the low band (40 to 150 Hz) is measured on its own,
// and a stretch of beats counts as "drum backed" only when real kick onsets sit on those beats (median offset within 10 ms, steady within 8 ms, clearly above the local level).
// Measured on six real tracks: this agrees with the beat tracker's own confidence to within 0 to 19% of the beats (Deep Rolling Groove is the one that is mostly not kick-locked).
import { BeatLike, TrustSpan, trustedSpans } from './beattrust';
import { pulseAlignedSpans } from './combpulse';

const RATE = 22050, N = 512, HOP = 128, LO = 40, HI = 150;
/** frame time reported by the kick envelope is the window centre; calibrated on the six real tracks (median kick offset over all blocks = 13 ms with the first guess of -15.2; synthetic kicks 9.8 ms); the tests accept 6 ms */
export const KICK_DELAY_MS = -2.2;

/** positive low-band flux, one value per HOP samples at RATE (22050 Hz): times are (i * HOP + N / 2) / RATE */
export function kickEnvelope(x: Float32Array, sr: number, lo = LO, hi = HI): { env: Float32Array; rate: number } {
    const f = Math.max(1, Math.round(sr / RATE)), m = Math.floor(x.length / f), y = new Float32Array(m);
    for (let i = 0; i < m; i++) { let s = 0; for (let k = 0; k < f; k++) s += x[i * f + k]; y[i] = s / f; }
    const rate = sr / f, n = Math.floor((m - N) / HOP);
    if (n <= 1) return { env: new Float32Array(0), rate: rate / HOP };
    const k0 = Math.ceil(lo * N / rate), k1 = Math.floor(hi * N / rate), nb = k1 - k0 + 1;
    const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const cs = new Float32Array(nb * N), sn = new Float32Array(nb * N);
    for (let b = 0; b < nb; b++) for (let i = 0; i < N; i++) { const a = 2 * Math.PI * (k0 + b) * i / N; cs[b * N + i] = Math.cos(a) * win[i]; sn[b * N + i] = Math.sin(a) * win[i]; }
    const env = new Float32Array(n), prev = new Float32Array(nb);
    for (let j = 0; j < n; j++) {
        const o = j * HOP; let flux = 0;
        for (let b = 0; b < nb; b++) {
            let re = 0, im = 0; const q = b * N;
            for (let i = 0; i < N; i++) { const v = y[o + i]; re += v * cs[q + i]; im -= v * sn[q + i]; }
            const mag = Math.log1p(30 * Math.sqrt(re * re + im * im)); if (j > 0 && mag > prev[b]) flux += mag - prev[b]; prev[b] = mag;
        }
        env[j] = flux;
    }
    return { env, rate: rate / HOP };
}

export interface KickStat { offsetMs: number; strength: number }
/** for each beat: where the strongest kick onset within +-50 ms sits relative to the beat, and how far it stands above the local level */
export function kickAtBeats(kick: { env: Float32Array; rate: number }, beats: BeatLike[]): KickStat[] {
    const { env, rate } = kick, centre = N / 2 / (RATE) ; // seconds
    const at = (t: number) => Math.round((t - centre) * rate);
    return beats.map((b) => {
        const a = Math.max(0, at(b.time_seconds - 0.05)), e = Math.min(env.length - 1, at(b.time_seconds + 0.05));
        if (e - a < 2) return { offsetMs: NaN, strength: 0 };
        let k = a; for (let i = a; i <= e; i++) if (env[i] > env[k]) k = i;
        const c = at(b.time_seconds), lo = Math.max(0, c - 300), hi = Math.min(env.length, c + 300), loc = Array.from(env.subarray(lo, hi)).sort((p, q) => p - q), med = loc[loc.length >> 1] || 1e-6;
        return { offsetMs: ((k / rate + centre) - b.time_seconds) * 1000 - KICK_DELAY_MS, strength: env[k] / med };
    });
}
const median = (v: number[]) => { const s = v.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
/** spans where kicks sit on the beats: blocks of 16 beats (stepped by 4) where at least 12 beats have a clear kick within 15 ms, the median offset is within 10 ms and steady within 8 ms; a span starts at its first and ends at its last real kick hit */
export function kickLockedSpans(beats: BeatLike[], st: KickStat[], block = 16): TrustSpan[] {
    const n = beats.length, lock = new Array<boolean>(n).fill(false), hit = st.map((s) => Math.abs(s.offsetMs) <= 15 && s.strength >= 3);
    for (let j = 0; j + block <= n; j += 4) {
        const o = st.slice(j, j + block).map((s) => s.offsetMs), s = st.slice(j, j + block).map((x) => x.strength), md = median(o), mad = median(o.map((v) => Math.abs(v - md)));
        if (hit.slice(j, j + block).filter(Boolean).length >= block - 4 && Math.abs(md) <= 10 && mad <= 8 && median(s) >= 3) for (let k = j; k < j + block; k++) lock[k] = true;
    }
    for (let k = 1; k < n - 1; k++) if (!lock[k] && lock[k - 1] && lock[k + 1]) lock[k] = true; // bridge a single missed beat
    const out: TrustSpan[] = []; let i = 0;
    while (i < n) { if (!lock[i]) { i++; continue; } let j = i; while (j + 1 < n && lock[j + 1]) j++; let a = i, e = j; while (a < e && !hit[a]) a++; while (e > a && !hit[e]) e--; if (e > a) out.push({ from: beats[a].time_seconds, to: beats[e].time_seconds }); i = j + 1; }
    return out;
}
export function intersectSpans(a: TrustSpan[], b: TrustSpan[]): TrustSpan[] {
    const out: TrustSpan[] = []; let i = 0, j = 0;
    while (i < a.length && j < b.length) { const f = Math.max(a[i].from, b[j].from), t = Math.min(a[i].to, b[j].to); if (t > f) out.push({ from: f, to: t }); if (a[i].to < b[j].to) i++; else j++; }
    return out;
}
export function unionSpans(a: TrustSpan[], b: TrustSpan[]): TrustSpan[] {
    const all = [...a, ...b].sort((p, q) => p.from - q.from), out: TrustSpan[] = [];
    for (const s of all) { const l = out[out.length - 1]; if (l && s.from <= l.to) l.to = Math.max(l.to, s.to); else out.push({ ...s }); }
    return out;
}
/** spans where the beats are steady AND real kicks sit on them. Only here may a transition start or end. */
export function drumBackedSpans(x: Float32Array, sr: number, beats: BeatLike[], minSeconds = 8): TrustSpan[] {
    if (beats.length < 32) return [];
    const kick = kickEnvelope(x, sr); if (!kick.env.length) return [];
    const locked = kickLockedSpans(beats, kickAtBeats(kick, beats)), pulse = pulseAlignedSpans(x, sr, beats, minSeconds);
    return intersectSpans(trustedSpans(beats), unionSpans(locked, pulse)).filter((s) => s.to - s.from >= minSeconds);
}
