import { MIX_BEATS, type BeatBands, type MixCurves, type CurvePoint } from './types';
/** mean-square energy per beat in three bands (low < ~250 Hz, high > ~4 kHz, mid = rest) for n beats from startSample; beatSamples may be fractional (rate-scaled) */
export function bandsPerBeat(x: Float32Array, sampleRate: number, startSample: number, beatSamples: number, n: number): BeatBands {
    const aL = 1 - Math.exp(-2 * Math.PI * 575 / sampleRate), aH = 1 - Math.exp(-2 * Math.PI * Math.min(4000, sampleRate * 0.45) / sampleRate);
    const low: number[] = [], mid: number[] = [], high: number[] = [];
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, h1 = 0, h2 = 0;
    for (let b = 0; b < n; b++) {
        const i0 = Math.max(0, Math.floor(startSample + b * beatSamples)), i1 = Math.min(x.length, Math.floor(startSample + (b + 1) * beatSamples));
        let el = 0, eh = 0, et = 0, c = 0;
        for (let i = i0; i < i1; i++) { const s = x[i]; l1 += aL * (s - l1); l2 += aL * (l1 - l2); l3 += aL * (l2 - l3); l4 += aL * (l3 - l4); h1 += aH * (s - h1); h2 += aH * (h1 - h2); const hp = s - h2; el += l4 * l4; eh += hp * hp; et += s * s; c++; }
        const L = c ? el / c : 0, H = c ? eh / c : 0, T = c ? et / c : 0; low.push(L); high.push(H); mid.push(Math.max(T * 0.05, T - L - H));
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
