// Key analysis front end: harmonic-enhanced spectral peaks folded into a 36-bin (1/3 semitone) pitch-class histogram, A440 = bin 0.
// Output is a plain feature record so the classifier, the calibration and the tests all work on the same numbers.
import { FFT } from './fft';

export const KEY_SR = 22050;
export const FRAME = 8192;
export const HOP = 4096;
export const SEGMENTS = 4;
const FMIN = 50, FMAX = 5000, BASS_MAX = 250;

export interface KeyFeatures {
    /** 36-bin folded histograms (frame-normalised, averaged over voiced frames) */
    all: number[]; bass: number[];
    /** same as `all`, one per equal segment of the voiced frames (stability check) */
    segments: number[][];
    /** frames used / total frames */
    voicedFrames: number; totalFrames: number;
    /** mean peaks per voiced frame above the noise floor (0 for silence) */
    peaksPerFrame: number;
    /** fraction of voiced-frame spectral energy that is tonal (peak energy / total energy) */
    tonalRatio: number;
    /** fraction of the voiced energy that sits above 100 Hz (a bare sub-bass kick has none) */
    energyAbove100: number;
}

/** resample to KEY_SR: box average by an integer factor, then linear interpolation. Inputs already at KEY_SR pass through. */
export function toKeyRate(x: Float32Array, sr: number): Float32Array {
    if (sr === KEY_SR) return x;
    let y: Float32Array = x, r = sr;
    const f = Math.floor(sr / KEY_SR);
    if (f > 1) { const n = Math.floor(x.length / f); y = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < f; k++) s += x[i * f + k]; y[i] = s / f; } r = sr / f; }
    if (Math.abs(r - KEY_SR) < 1e-9) return y;
    const n = Math.floor((y.length * KEY_SR) / r), out = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = (i * r) / KEY_SR, i0 = Math.floor(p), fr = p - i0; out[i] = y[i0] * (1 - fr) + (y[Math.min(i0 + 1, y.length - 1)] ?? 0) * fr; }
    return out;
}

const median5 = (a: number, b: number, c: number, d: number, e: number) => {
    const v = [a, b, c, d, e]; v.sort((p, q) => p - q); return v[2];
};

export function extractKeyFeatures(input: Float32Array, sr: number): KeyFeatures {
    const x = toKeyRate(input, sr);
    const empty: KeyFeatures = { all: new Array(36).fill(0), bass: new Array(36).fill(0), segments: Array.from({ length: SEGMENTS }, () => new Array(36).fill(0)), voicedFrames: 0, totalFrames: 0, peaksPerFrame: 0, tonalRatio: 0, energyAbove100: 0 };
    const total = Math.floor((x.length - FRAME) / HOP) + 1;
    if (total < 8) return { ...empty, totalFrames: Math.max(0, total) };
    const fft = new FFT(FRAME), re = new Float64Array(FRAME), im = new Float64Array(FRAME);
    const win = new Float64Array(FRAME); for (let i = 0; i < FRAME; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
    const binHz = KEY_SR / FRAME, k0 = Math.floor(FMIN / binHz), k1 = Math.ceil(FMAX / binHz), nb = k1 - k0 + 1;
    const k100 = Math.floor(100 / binHz) - k0;
    const mags = new Float32Array(total * nb), frameE = new Float64Array(total), eHi = new Float64Array(total);
    for (let f = 0; f < total; f++) {
        const s = f * HOP;
        for (let i = 0; i < FRAME; i++) { re[i] = x[s + i] * win[i]; im[i] = 0; }
        fft.transform(re, im);
        let e = 0, eh = 0;
        for (let b = 0; b < nb; b++) { const m = Math.hypot(re[k0 + b], im[k0 + b]); mags[f * nb + b] = m; e += m * m; if (b >= k100) eh += m * m; }
        frameE[f] = e; eHi[f] = eh;
    }
    // silence gate: frames below 1e-3 of the loudest frame's energy, or an absolute floor, carry no key
    let maxE = 0; for (let f = 0; f < total; f++) if (frameE[f] > maxE) maxE = frameE[f];
    if (maxE < 1e-6) return { ...empty, totalFrames: total };
    const voiced: number[] = []; for (let f = 0; f < total; f++) if (frameE[f] > maxE * 1e-3) voiced.push(f);
    if (voiced.length < 8) return { ...empty, totalFrames: total };

    const allH = new Float64Array(36), bassH = new Float64Array(36), segH = Array.from({ length: SEGMENTS }, () => new Float64Array(36));
    let peaksSum = 0, tonalNum = 0, tonalDen = 0, hiNum = 0, hiDen = 0;
    const H = new Float32Array(nb), fr = new Float64Array(36), fb = new Float64Array(36);
    for (let vi = 0; vi < voiced.length; vi++) {
        const f = voiced[vi];
        // harmonic enhancement: 5-frame median over time keeps held notes, removes kicks and hats
        const fa = Math.max(0, f - 2), fb1 = Math.max(0, f - 1), fc = Math.min(total - 1, f + 1), fd = Math.min(total - 1, f + 2);
        let hmax = 0;
        for (let b = 0; b < nb; b++) { const v = median5(mags[fa * nb + b], mags[fb1 * nb + b], mags[f * nb + b], mags[fc * nb + b], mags[fd * nb + b]); H[b] = v; if (v > hmax) hmax = v; }
        fr.fill(0); fb.fill(0);
        let pk = 0, pe = 0, te = 0;
        for (let b = 0; b < nb; b++) te += H[b] * H[b];
        const thr = hmax * 0.02;
        for (let b = 2; b < nb - 2; b++) {
            const v = H[b];
            if (v < thr || !(v > H[b - 1] && v >= H[b + 1]) || !(v > H[b - 2] && v >= H[b + 2])) continue;
            const a = Math.log(H[b - 1] + 1e-12), c = Math.log(v + 1e-12), d = Math.log(H[b + 1] + 1e-12);
            const den = a - 2 * c + d, off = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - d)) / den)) : 0;
            const hz = (k0 + b + off) * binHz;
            const pos = 36 * Math.log2(hz / 440), wrapped = ((pos % 36) + 36) % 36;
            const j0 = Math.floor(wrapped), fracp = wrapped - j0, w = Math.sqrt(v);
            // split between the two neighbouring bins
            fr[j0 % 36] += w * (1 - fracp); fr[(j0 + 1) % 36] += w * fracp;
            if (hz <= BASS_MAX) { fb[j0 % 36] += w * (1 - fracp); fb[(j0 + 1) % 36] += w * fracp; }
            pk++; pe += v * v;
        }
        peaksSum += pk; tonalNum += pe; tonalDen += te; hiNum += eHi[f]; hiDen += frameE[f];
        let sum = 0; for (let j = 0; j < 36; j++) sum += fr[j];
        if (sum > 0) { const seg = Math.min(SEGMENTS - 1, Math.floor((vi * SEGMENTS) / voiced.length)); for (let j = 0; j < 36; j++) { const v = fr[j] / sum; allH[j] += v; segH[seg][j] += v; } }
        let sb = 0; for (let j = 0; j < 36; j++) sb += fb[j];
        if (sb > 0) for (let j = 0; j < 36; j++) bassH[j] += fb[j] / sb;
    }
    const norm = (v: Float64Array) => { let s = 0; for (const a of v) s += a; return Array.from(v, (a) => (s > 0 ? a / s : 0)); };
    return {
        all: norm(allH), bass: norm(bassH), segments: segH.map(norm), voicedFrames: voiced.length, totalFrames: total,
        peaksPerFrame: peaksSum / voiced.length, tonalRatio: tonalDen > 0 ? tonalNum / tonalDen : 0, energyAbove100: hiDen > 0 ? hiNum / hiDen : 0,
    };
}

/** fold a 36-bin histogram to 12 semitone bins (C = 0) after removing the tuning offset, estimated from the histogram itself */
export function tuningOffset(h36: readonly number[]): number {
    let c = 0, s = 0;
    for (let j = 0; j < 36; j++) { const a = (2 * Math.PI * (j % 3)) / 3; c += h36[j] * Math.cos(a); s += h36[j] * Math.sin(a); }
    return c === 0 && s === 0 ? 0 : (Math.atan2(s, c) / (2 * Math.PI)) * 3; // in 1/3-semitone bins, within +-1.5
}
export function fold12(h36: readonly number[], tuneBins: number): number[] {
    const out = new Array(12).fill(0);
    for (let j = 0; j < 36; j++) {
        const semi = (j - tuneBins) / 3; // semitones above A (may be fractional)
        const lo = Math.floor(semi + 0.5);   // nearest semitone
        const pc = (((lo + 9) % 12) + 12) % 12; // A is pitch class 9 when C = 0
        out[pc] += h36[j];
    }
    return out;
}
