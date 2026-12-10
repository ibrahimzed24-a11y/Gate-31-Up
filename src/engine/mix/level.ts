import { MIX_BEATS, type BeatBands, type CrossBands, type MixCurves, type CurvePoint } from './types';
/** mean-square power per beat of the three band SIGNALS the renderer uses (same filters: low = 4-pole LP 575 Hz, high = above ~4 kHz, mid = input minus both) for n beats from startSample; beatSamples may be fractional (rate-scaled) */
export function bandsPerBeat(x: Float32Array, sampleRate: number, startSample: number, beatSamples: number, n: number): BeatBands {
    const aL = 1 - Math.exp(-2 * Math.PI * 575 / sampleRate), aH = 1 - Math.exp(-2 * Math.PI * Math.min(4000, sampleRate * 0.45) / sampleRate);
    const low: number[] = [], mid: number[] = [], high: number[] = [];
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, h1 = 0, h2 = 0;
    for (let b = 0; b < n; b++) {
        const i0 = Math.max(0, Math.floor(startSample + b * beatSamples)), i1 = Math.min(x.length, Math.floor(startSample + (b + 1) * beatSamples));
        let el = 0, eh = 0, em = 0, c = 0;
        for (let i = i0; i < i1; i++) { const s = x[i]; l1 += aL * (s - l1); l2 += aL * (l1 - l2); l3 += aL * (l2 - l3); l4 += aL * (l3 - l4); h1 += aH * (s - h1); h2 += aH * (h1 - h2); const hp = s - h2; const md = s - l4 - hp; el += l4 * l4; eh += hp * hp; em += md * md; c++; }
        low.push(c ? el / c : 0); high.push(c ? eh / c : 0); mid.push(c ? em / c : 0);
    }
    return { low, mid, high };
}
const pw = (db: number) => Math.pow(10, db / 10);
export const lerp = (pts: CurvePoint[], b: number) => { if (b <= pts[0].beat) return pts[0].v; for (let i = 1; i < pts.length; i++) if (b <= pts[i].beat) { const p = pts[i - 1], q = pts[i], u = q.beat === p.beat ? 1 : (b - p.beat) / (q.beat - p.beat); return p.v + (q.v - p.v) * u; } return pts[pts.length - 1].v; };
/** model: band powers add; the lanes scale them. Not a render. */
export function predictedLevel(c: MixCurves, A: BeatBands, B: BeatBands): number[] {
    const out: number[] = [];
    for (let b = 0; b < MIX_BEATS; b++) {
        const m = b + 0.5, gA = lerp(c.gainA, m) ** 2, gB = lerp(c.gainB, m) ** 2;
        out.push(gA * (A.low[b] * pw(lerp(c.eqA.low, m)) + A.mid[b] * pw(lerp(c.eqA.mid, m)) + A.high[b] * pw(lerp(c.eqA.high, m))) + gB * (B.low[b] * pw(lerp(c.eqB.low, m)) + B.mid[b] * pw(lerp(c.eqB.mid, m)) + B.high[b] * pw(lerp(c.eqB.high, m))));
    }
    return out;
}
/** worst drop in dB against the level over the first 16 beats (both tracks in), smoothed over one bar. 0 means no dip. */
export function worstDipDb(level: number[]): number {
    const bar = (b0: number) => level.slice(b0, b0 + 4).reduce((s, v) => s + v, 0) / 4;
    let ref = 0; for (let b = 0; b < 16; b += 4) ref += bar(b) / 4; ref = ref || 1e-12;
    let worst = 0; for (let b = 0; b + 4 <= level.length; b += 2) worst = Math.min(worst, 10 * Math.log10((bar(b) + 1e-12) / ref));
    return worst;
}

/** per-band signals split exactly as the renderer does it */
function split(x: Float32Array, sr: number, pos: (i: number) => number, n: number): { low: Float32Array; mid: Float32Array; high: Float32Array } {
    const aL = 1 - Math.exp(-2 * Math.PI * 575 / sr), aH = 1 - Math.exp(-2 * Math.PI * Math.min(4000, sr * 0.45) / sr), low = new Float32Array(n), mid = new Float32Array(n), high = new Float32Array(n);
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, h1 = 0, h2 = 0;
    for (let i = 0; i < n; i++) { const p = pos(i), j = Math.floor(p), f = p - j, s = j >= 0 && j + 1 < x.length ? x[j] * (1 - f) + x[j + 1] * f : 0;
        l1 += aL * (s - l1); l2 += aL * (l1 - l2); l3 += aL * (l2 - l3); l4 += aL * (l3 - l4); h1 += aH * (s - h1); h2 += aH * (h1 - h2); low[i] = l4; high[i] = s - h2; mid[i] = s - l4 - (s - h2); }
    return { low, mid, high };
}
/** A, B and cross band power per beat for the 64-bar window, with B read at its sync rate: exactly the signals renderWindow mixes */
export function pairBands(xA: Float32Array, xB: Float32Array, sampleRate: number, startA: number, startB: number, rateB: number, samplesPerBeat: number): { A: BeatBands; B: BeatBands; C: CrossBands } {
    const n = Math.round(MIX_BEATS * samplesPerBeat), a = split(xA, sampleRate, (i) => startA + i, n), b = split(xB, sampleRate, (i) => startB + i * rateB, n);
    const A: BeatBands = { low: [], mid: [], high: [] }, B: BeatBands = { low: [], mid: [], high: [] }, C: CrossBands = { low: [], mid: [], high: [] };
    for (let k = 0; k < MIX_BEATS; k++) { const i0 = Math.floor(k * samplesPerBeat), i1 = Math.min(n, Math.floor((k + 1) * samplesPerBeat)), c = Math.max(1, i1 - i0);
        for (const band of ['low', 'mid', 'high'] as const) { let sa = 0, sb = 0, sc = 0; const u = a[band], v = b[band]; for (let i = i0; i < i1; i++) { sa += u[i] * u[i]; sb += v[i] * v[i]; sc += u[i] * v[i]; } A[band].push(sa / c); B[band].push(sb / c); C[band].push(sc / c); } }
    return { A, B, C };
}
/** like predictedLevel but with the measured cross term, scaled by the two amplitude factors */
export function predictedLevelX(c: MixCurves, A: BeatBands, B: BeatBands, C: CrossBands): number[] {
    const out: number[] = [];
    for (let b = 0; b < MIX_BEATS; b++) {
        const m = b + 0.5, gA = lerp(c.gainA, m), gB = lerp(c.gainB, m); let p = 0;
        for (const band of ['low', 'mid', 'high'] as const) { const ea = Math.pow(10, lerp(c.eqA[band], m) / 20), eb = Math.pow(10, lerp(c.eqB[band], m) / 20); p += gA * gA * ea * ea * A[band][b] + gB * gB * eb * eb * B[band][b] + 2 * gA * gB * ea * eb * C[band][b]; }
        out.push(p);
    }
    return out;
}


/** Per-beat band power for a whole track at rate 1, computed once and sliced per candidate window (ranking only: the exact render still uses pairBands).
 *  Same filters as the renderer, so a window slice is the same measurement pairBands makes, minus the tempo-resampling shift. */
export function beatBands(x: Float32Array, sampleRate: number, beatSamples: number): BeatBands {
    const aL = 1 - Math.exp(-2 * Math.PI * 575 / sampleRate), aH = 1 - Math.exp(-2 * Math.PI * Math.min(4000, sampleRate * 0.45) / sampleRate);
    const n = Math.max(0, Math.floor(x.length / beatSamples)), low = new Array<number>(n).fill(0), mid = new Array<number>(n).fill(0), high = new Array<number>(n).fill(0), cnt = new Array<number>(n).fill(0);
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, h1 = 0, h2 = 0;
    for (let i = 0; i < x.length; i++) {
        const k = Math.min(n - 1, Math.floor(i / beatSamples)); if (k < 0) break;
        const s = x[i];
        l1 += aL * (s - l1); l2 += aL * (l1 - l2); l3 += aL * (l2 - l3); l4 += aL * (l3 - l4); h1 += aH * (s - h1); h2 += aH * (h1 - h2);
        const hp = s - h2, md = s - l4 - hp;
        low[k] += l4 * l4; high[k] += hp * hp; mid[k] += md * md; cnt[k]++;
    }
    for (let k = 0; k < n; k++) { const c = cnt[k] || 1; low[k] /= c; mid[k] /= c; high[k] /= c; }
    return { low, mid, high };
}
/** the 256 beats of a window from a whole-track cache */
export function sliceBands(b: BeatBands, fromBeat: number, n = MIX_BEATS): BeatBands {
    const at = (v: number[]) => Array.from({ length: n }, (_, i) => v[Math.min(v.length - 1, Math.max(0, fromBeat + i))] ?? 0);
    return { low: at(b.low), mid: at(b.mid), high: at(b.high) };
}
