// Genre audio features, all measured from the samples: band energies, spectral shape, per-band onset rhythm and its self-similarity at beat-relative lags.
// Tempo is one input among ~100, never the decision.
import { FFT } from '../key/fft';
import { toKeyRate, KEY_SR } from '../key/chroma';

export const GENRE_FEATURE_VERSION = 'genre-feat-v1';
const N = 2048, HOP = 512, NMEL = 24, MAXSEC = 120;
const LAGS = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1, 2, 3, 4, 8]; // in beats

export interface GenreFeatures { names: string[]; values: number[]; bpm: number; tempoStrength: number; stats: Record<string, number> }

const melEdges = (() => { const mel = (f: number) => 2595 * Math.log10(1 + f / 700), inv = (m: number) => 700 * (10 ** (m / 2595) - 1); const lo = mel(30), hi = mel(10500); return Array.from({ length: NMEL + 2 }, (_, i) => inv(lo + ((hi - lo) * i) / (NMEL + 1))); })();

export function extractGenreFeatures(input: Float32Array, sr: number): GenreFeatures | null {
    let x = toKeyRate(input, sr);
    if (x.length > MAXSEC * KEY_SR) { const s = Math.floor((x.length - MAXSEC * KEY_SR) / 2); x = x.subarray(s, s + MAXSEC * KEY_SR); } // middle part
    const frames = Math.floor((x.length - N) / HOP) + 1;
    if (frames < 200) return null; // < ~5 s
    const fft = new FFT(N), re = new Float64Array(N), im = new Float64Array(N), win = new Float64Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    const binHz = KEY_SR / N, half = N / 2;
    // triangular mel weights
    const melW: [number, number][][] = [];
    for (let m = 0; m < NMEL; m++) { const a = melEdges[m], b = melEdges[m + 1], c = melEdges[m + 2], row: [number, number][] = []; for (let k = 1; k < half; k++) { const f = k * binHz; const w = f <= a || f >= c ? 0 : f < b ? (f - a) / (b - a) : (c - f) / (c - b); if (w > 0) row.push([k, w]); } melW.push(row); }
    const melLog = new Float32Array(frames * NMEL), lowE = new Float32Array(frames), midE = new Float32Array(frames), highE = new Float32Array(frames);
    const cen = new Float32Array(frames), roll = new Float32Array(frames), flat = new Float32Array(frames), rms = new Float32Array(frames);
    const kLow = Math.floor(150 / binHz), kMid = Math.floor(2500 / binHz);
    const prev = new Float64Array(half);
    const flux = { all: new Float32Array(frames), low: new Float32Array(frames), mid: new Float32Array(frames), high: new Float32Array(frames) };
    for (let f = 0; f < frames; f++) {
        const s = f * HOP; let e = 0;
        for (let i = 0; i < N; i++) { const v = x[s + i]; re[i] = v * win[i]; im[i] = 0; e += v * v; }
        rms[f] = Math.sqrt(e / N);
        fft.transform(re, im);
        let sum = 0, wsum = 0, logSum = 0, cnt = 0, fl = 0, fLo = 0, fMi = 0, fHi = 0, eL = 0, eM = 0, eH = 0; const mags = new Float64Array(half);
        for (let k = 1; k < half; k++) {
            const p = re[k] * re[k] + im[k] * im[k], m = Math.sqrt(p); mags[k] = m; sum += p; wsum += p * k * binHz; logSum += Math.log(p + 1e-12); cnt++;
            const lm = Math.log1p(m * 20), lp = Math.log1p(prev[k] * 20), d = Math.max(0, lm - lp); fl += d; if (k < kLow) { fLo += d; eL += p; } else if (k < kMid) { fMi += d; eM += p; } else { fHi += d; eH += p; }
        }
        for (let k = 1; k < half; k++) prev[k] = mags[k];
        cen[f] = sum > 0 ? wsum / sum : 0;
        let acc = 0, ro = 0; for (let k = 1; k < half; k++) { acc += mags[k] * mags[k]; if (acc >= 0.85 * sum) { ro = k * binHz; break; } } roll[f] = ro;
        flat[f] = Math.exp(logSum / cnt) / (sum / cnt + 1e-12);
        for (let m = 0; m < NMEL; m++) { let v = 0; for (const [k, w] of melW[m]) v += w * mags[k] * mags[k]; melLog[f * NMEL + m] = Math.log10(v + 1e-10); }
        flux.all[f] = fl; flux.low[f] = fLo; flux.mid[f] = fMi; flux.high[f] = fHi; lowE[f] = eL; midE[f] = eM; highE[f] = eH;
    }
    const mean = (a: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / a.length; };
    const std = (a: ArrayLike<number>, m = mean(a)) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2; return Math.sqrt(s / a.length); };
    const names: string[] = [], values: number[] = [], add = (n: string, v: number) => { names.push(n); values.push(Number.isFinite(v) ? v : 0); };
    // level-normalised mel profile: mean/std of log band energy relative to the track's mean level
    const globalLevel = (() => { let s = 0; for (let i = 0; i < melLog.length; i++) s += melLog[i]; return s / melLog.length; })();
    for (let m = 0; m < NMEL; m++) { const col = new Float32Array(frames); for (let f = 0; f < frames; f++) col[f] = melLog[f * NMEL + m]; const mu = mean(col); add(`melMean${m}`, mu - globalLevel); add(`melStd${m}`, std(col, mu)); }
    add('centroidMean', mean(cen) / 1000); add('centroidStd', std(cen) / 1000); add('rolloffMean', mean(roll) / 1000); add('flatnessMean', mean(flat));
    const tot = mean(lowE) + mean(midE) + mean(highE) + 1e-12; add('lowShare', mean(lowE) / tot); add('midShare', mean(midE) / tot); add('highShare', mean(highE) / tot);
    const rm = mean(rms); add('rmsLogMean', Math.log10(rm + 1e-6)); add('rmsCv', std(rms, rm) / (rm + 1e-9));
    let pk = 0; for (let i = 0; i < frames; i++) if (rms[i] > pk) pk = rms[i]; add('crest', pk / (rm + 1e-9));
    // rhythm: normalised autocorrelation of each onset envelope
    const fps = KEY_SR / HOP, maxLag = Math.floor(fps * 6);
    const ac = (e: Float32Array) => { const m = mean(e), z = Float32Array.from(e, (v) => v - m); const out = new Float64Array(maxLag + 1); let a0 = 0; for (let i = 0; i < z.length; i++) a0 += z[i] * z[i]; if (a0 <= 0) return out; for (let l = 0; l <= maxLag; l++) { let s = 0; for (let i = 0; i + l < z.length; i++) s += z[i] * z[i + l]; out[l] = s / a0; } return out; };
    const acAll = ac(flux.all), acLow = ac(flux.low), acMid = ac(flux.mid), acHigh = ac(flux.high);
    // tempo from the all-band envelope: log-gaussian prior around 125 BPM, 70-190 BPM
    let bestL = 0, bestS = -1e9;
    for (let l = Math.floor((fps * 60) / 190); l <= Math.ceil((fps * 60) / 70); l++) { const bpm = (60 * fps) / l, prior = Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.55) ** 2); const sc = (acAll[l] + 0.5 * (acAll[2 * l] || 0) + 0.25 * (acAll[4 * l] || 0)) * prior; if (sc > bestS) { bestS = sc; bestL = l; } }
    // parabolic refine of the lag
    let lag = bestL; if (bestL > 1 && bestL < maxLag) { const a = acAll[bestL - 1], b = acAll[bestL], c = acAll[bestL + 1], d = a - 2 * b + c; if (d < 0) lag = bestL + (0.5 * (a - c)) / d; }
    const bpm = (60 * fps) / lag, at = (a: Float64Array, beats: number) => { const l = lag * beats, i = Math.floor(l), fr = l - i; return i + 1 <= maxLag ? a[i] * (1 - fr) + a[i + 1] * fr : 0; };
    add('log2bpm', Math.log2(bpm / 125)); add('tempoStrength', acAll[bestL]);
    for (const [bn, a] of [['all', acAll], ['low', acLow], ['mid', acMid], ['high', acHigh]] as const) for (const L of LAGS) add(`ac_${bn}_${L.toFixed(2)}`, at(a, L));
    const fm = (e: Float32Array) => mean(e); add('fluxLow', fm(flux.low)); add('fluxMid', fm(flux.mid)); add('fluxHigh', fm(flux.high)); add('fluxAll', fm(flux.all));
    add('fluxLowCv', std(flux.low) / (fm(flux.low) + 1e-9)); add('fluxHighCv', std(flux.high) / (fm(flux.high) + 1e-9));
    // sustained low end: low-band energy at the quiet 30% of frames relative to mean (808 / sub holds vs short kicks)
    const lowSorted = Float32Array.from(lowE).sort(); add('lowSustain', lowSorted[Math.floor(frames * 0.3)] / (mean(lowE) + 1e-12));
    const stats: Record<string, number> = {}; names.forEach((n, i) => (stats[n] = values[i]));
    return { names, values, bpm, tempoStrength: acAll[bestL], stats };
}
