// Pure analysis helpers (no DOM): downmix, waveform peaks, BPM + first-beat detection, musical key (HPSS + A440 tuning + bass-weighted profiles).

export function downmix(chs: Float32Array[]): Float32Array {
    if (chs.length === 1) return chs[0];
    const n = chs[0].length, out = new Float32Array(n);
    for (const c of chs) for (let i = 0; i < n; i++) out[i] += c[i] / chs.length;
    return out;
}

export function peaks(x: Float32Array, buckets: number): Float32Array {
    const out = new Float32Array(buckets), step = x.length / buckets;
    for (let b = 0; b < buckets; b++) {
        const s = Math.floor(b * step), e = Math.max(s + 1, Math.floor((b + 1) * step));
        let m = 0;
        for (let i = s; i < e; i += 1) { const v = Math.abs(x[i]); if (v > m) m = v; }
        out[b] = m;
    }
    return out;
}

export interface BpmResult { bpm: number; firstBeat: number; confidence: number; }

export function detectBpm(x: Float32Array, sr: number): BpmResult {
    // analyse up to the first 150 s
    const maxLen = Math.min(x.length, Math.floor(sr * 150));
    const hop = 512; // ~11.6 ms at 44.1k
    const fps = sr / hop;
    const frames = Math.floor(maxLen / hop);
    if (frames < 200) return { bpm: 0, firstBeat: 0, confidence: 0 };
    // low-passed (kick/bass) energy and full-band energy, log compressed
    const low = new Float32Array(frames), full = new Float32Array(frames);
    let lp = 0;
    const a = Math.min(1, (2 * Math.PI * 200) / sr);
    for (let f = 0; f < frames; f++) {
        let el = 0, ef = 0;
        for (let i = f * hop; i < (f + 1) * hop; i++) {
            lp += a * (x[i] - lp);
            el += lp * lp; ef += x[i] * x[i];
        }
        low[f] = Math.log(1 + 100 * Math.sqrt(el / hop));
        full[f] = Math.log(1 + 100 * Math.sqrt(ef / hop));
    }
    const on = new Float32Array(frames);
    for (let f = 1; f < frames; f++) on[f] = Math.max(0, low[f] - low[f - 1]) + 0.6 * Math.max(0, full[f] - full[f - 1]);
    // remove slow mean
    let mean = 0; for (let f = 0; f < frames; f++) mean += on[f]; mean /= frames;
    for (let f = 0; f < frames; f++) on[f] = Math.max(0, on[f] - mean);

    const at = (t: number) => { // linear interpolation
        if (t < 0 || t >= frames - 1) return 0;
        const i = Math.floor(t), fr = t - i; return on[i] * (1 - fr) + on[i + 1] * fr;
    };
    const ac = (lag: number) => {
        let s = 0; const n = frames - Math.ceil(lag) - 1;
        for (let i = 0; i < n; i++) s += on[i] * at(i + lag);
        return s / n;
    };
    // coarse: autocorrelation comb over 70..180 BPM
    let best = 0, bestScore = -1; const scores: number[] = [];
    for (let b = 70; b <= 180; b += 0.5) {
        const p = (60 / b) * fps;
        const s = ac(p) + 0.5 * ac(2 * p) + 0.25 * ac(4 * p) + 0.5 * ac(p / 2);
        // mild prior toward 90-160 BPM (typical DJ range)
        const prior = b >= 90 && b <= 160 ? 1 : 0.8;
        const sc = s * prior; scores.push(sc);
        if (sc > bestScore) { bestScore = sc; best = b; }
    }
    // refine: grid-fit with phase search (finer steps) around best and its half/double-time consistency
    const gridScore = (b: number) => {
        const p = (60 / b) * fps; let bt = -1, bphase = 0;
        for (let t0 = 0; t0 < p; t0 += 0.5) {
            let s = 0; for (let t = t0; t < frames - 1; t += p) s += at(t);
            if (s > bt) { bt = s; bphase = t0; }
        }
        return { score: bt / Math.max(1, frames / p), phase: bphase };
    };
    let rb = best, rs = -1, rphase = 0;
    for (let b = best - 1.2; b <= best + 1.2; b += 0.02) {
        const g = gridScore(b);
        if (g.score > rs) { rs = g.score; rb = b; rphase = g.phase; }
    }
    // octave check: prefer 85..175 range, and re-fit phase if folded so firstBeat stays locked to the folded grid
    const beforeFold = rb;
    while (rb < 85) rb *= 2;
    while (rb > 175) rb /= 2;
    if (rb !== beforeFold) {
        rphase = gridScore(rb).phase;
    }
    let firstBeat = rphase / fps;
    const beatLen = 60 / rb;
    firstBeat = Math.max(0, firstBeat);
    while (firstBeat >= beatLen) firstBeat -= beatLen;
    const base = scores.reduce((s, v) => s + v, 0) / scores.length;
    const conf = Math.max(0, Math.min(1, (bestScore / (base || 1) - 1) / 3));
    return { bpm: Math.round(rb * 100) / 100, firstBeat, confidence: conf };
}

// ---------- key detection (HPSS + A440 tuning + Shaath/Temperley-blended profiles + bass weighting) ----------
function fft(re: Float32Array, im: Float32Array) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; const ti = im[i]; im[i] = im[j]; im[j] = ti; }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let cr = 1, ci = 0;
            for (let k = 0; k < len / 2; k++) {
                const ur = re[i + k], ui = im[i + k];
                const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
                const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
                re[i + k] = ur + vr; im[i + k] = ui + vi;
                re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
                const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
            }
        }
    }
}

// Blended Krumhansl-Schmuckler + Temperley/Shaath profiles tuned for modern pop & electronic music
const MAJ = [6.45, 2.00, 3.55, 2.15, 4.55, 4.05, 2.25, 5.45, 2.20, 3.65, 2.15, 3.10];
const MIN = [6.45, 2.35, 3.50, 5.30, 2.35, 3.65, 2.30, 5.10, 3.95, 2.45, 3.55, 2.95];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const CAMELOT_MAJ = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const CAMELOT_MIN = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];

export interface KeyResult {
    key: string;
    camelot: string;
    confidence: number;
    tuningCents?: number;
    alternativeKey?: string;
    alternativeCamelot?: string;
}

function median5(a: number, b: number, c: number, d: number, e: number): number {
    const v = [a, b, c, d, e].sort((p, q) => p - q);
    return v[2];
}

export function detectKey(x: Float32Array, sr: number): KeyResult {
    const dec = Math.max(1, Math.round(sr / 11025)), sr2 = sr / dec;
    const N = 4096, frames = 96;
    const total = Math.floor(x.length / dec);
    if (total < N * 4) return { key: '?', camelot: '?', confidence: 0 };

    const kMin = Math.max(1, Math.floor((65 * N) / sr2));
    const kMax = Math.min(N / 2 - 1, Math.ceil((2200 * N) / sr2));
    const nBins = kMax - kMin + 1;
    if (nBins < 12) return { key: '?', camelot: '?', confidence: 0 };

    const re = new Float32Array(N), im = new Float32Array(N);
    const hann = new Float32Array(N);
    for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));

    // Step 1: Collect magnitude spectrogram across evenly spaced frames (middle 80% weighted more than silence/outro)
    const spec = new Float32Array(frames * nBins);
    let maxMag = 0;
    for (let fi = 0; fi < frames; fi++) {
        const start = Math.floor(((total - N) * (fi + 0.5)) / frames);
        for (let i = 0; i < N; i++) {
            let s = 0;
            for (let d = 0; d < dec; d++) s += x[(start + i) * dec + d] || 0;
            re[i] = (s / dec) * hann[i];
            im[i] = 0;
        }
        fft(re, im);
        const base = fi * nBins;
        for (let b = 0; b < nBins; b++) {
            const k = kMin + b;
            const mag = Math.hypot(re[k], im[k]);
            spec[base + b] = mag;
            if (mag > maxMag) maxMag = mag;
        }
    }
    if (maxMag < 1e-7) return { key: '?', camelot: '?', confidence: 0 };

    // Step 2: Lightweight temporal-median HPSS (5-frame median suppresses transient kicks/snares/hats)
    const harmMean = new Float64Array(nBins);
    for (let fi = 0; fi < frames; fi++) {
        const f0 = Math.max(0, fi - 2), f1 = Math.max(0, fi - 1), f3 = Math.min(frames - 1, fi + 1), f4 = Math.min(frames - 1, fi + 2);
        const b0 = f0 * nBins, b1 = f1 * nBins, b2 = fi * nBins, b3 = f3 * nBins, b4 = f4 * nBins;
        for (let b = 0; b < nBins; b++) {
            const h = median5(spec[b0 + b], spec[b1 + b], spec[b2 + b], spec[b3 + b], spec[b4 + b]);
            const p = b >= 2 && b < nBins - 2
                ? median5(spec[b2 + b - 2], spec[b2 + b - 1], spec[b2 + b], spec[b2 + b + 1], spec[b2 + b + 2])
                : spec[b2 + b];
            // Wiener-like soft harmonic mask
            const mask = (h * h) / (h * h + p * p + 1e-12);
            harmMean[b] += Math.log1p(spec[b2 + b] * mask);
        }
    }

    // Step 3: Estimate A440 tuning deviation via circular mean of fractional semitone offsets on spectral peaks
    let cosSum = 0, sinSum = 0;
    for (let b = 1; b < nBins - 1; b++) {
        const v = harmMean[b];
        if (v > harmMean[b - 1] && v >= harmMean[b + 1]) {
            const f = ((kMin + b) * sr2) / N;
            const midi = 12 * Math.log2(f / 440) + 69;
            const frac = midi - Math.round(midi); // [-0.5, +0.5] semitone
            const ang = frac * 2 * Math.PI;
            cosSum += v * Math.cos(ang);
            sinSum += v * Math.sin(ang);
        }
    }
    const tuningSemi = (cosSum !== 0 || sinSum !== 0) ? Math.atan2(sinSum, cosSum) / (2 * Math.PI) : 0;
    const tuningCents = Math.round(tuningSemi * 100);

    // Step 4: Fold tuning-corrected harmonic spectrum into 12-bin chroma with bass-register weighting (65-260 Hz)
    const chroma = new Float64Array(12);
    for (let b = 0; b < nBins; b++) {
        const f = ((kMin + b) * sr2) / N;
        const midi = 12 * Math.log2(f / 440) + 69 - tuningSemi;
        const pc = ((Math.round(midi) % 12) + 12) % 12;
        const bassWeight = f <= 260 ? 1.35 : 1.0;
        chroma[pc] += harmMean[b] * bassWeight;
    }

    const corr = (prof: number[], shift: number) => {
        let mp = 0, mc = 0;
        for (let i = 0; i < 12; i++) { mp += prof[i]; mc += chroma[i]; }
        mp /= 12; mc /= 12;
        let num = 0, dp = 0, dc = 0;
        for (let i = 0; i < 12; i++) {
            const p = prof[(i - shift + 12) % 12] - mp, c = chroma[i] - mc;
            num += p * c; dp += p * p; dc += c * c;
        }
        return num / Math.sqrt(dp * dc || 1);
    };

    let best = -2, second = -2, bk = '?', bc = '?', altK = '?', altC = '?';
    for (let s = 0; s < 12; s++) {
        for (const [prof, name, cam] of [[MAJ, ' major', CAMELOT_MAJ], [MIN, ' minor', CAMELOT_MIN]] as const) {
            const c = corr(prof as number[], s);
            if (c > best) {
                second = best; altK = bk; altC = bc;
                best = c; bk = NAMES[s] + name; bc = (cam as string[])[s];
            } else if (c > second) {
                second = c; altK = NAMES[s] + name; altC = (cam as string[])[s];
            }
        }
    }
    return {
        key: bk,
        camelot: bc,
        confidence: Math.max(0, Math.min(1, (best - second) * 5)),
        tuningCents,
        alternativeKey: altK,
        alternativeCamelot: altC,
    };
}
