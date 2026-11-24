// Pure analysis helpers (no DOM): downmix, waveform peaks, BPM + first-beat detection, musical key.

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
    // octave check: prefer 85..175 range
    while (rb < 85) rb *= 2;
    while (rb > 175) rb /= 2;
    let firstBeat = rphase / fps;
    const beatLen = 60 / rb;
    // our envelope frame marks the energy rise end; shift back half a hop
    firstBeat = Math.max(0, firstBeat);
    while (firstBeat >= beatLen) firstBeat -= beatLen;
    const base = scores.reduce((s, v) => s + v, 0) / scores.length;
    const conf = Math.max(0, Math.min(1, (bestScore / (base || 1) - 1) / 3));
    return { bpm: Math.round(rb * 100) / 100, firstBeat, confidence: conf };
}

// ---------- key detection ----------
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

const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const CAMELOT_MAJ = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const CAMELOT_MIN = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];

export interface KeyResult { key: string; camelot: string; confidence: number; }

export function detectKey(x: Float32Array, sr: number): KeyResult {
    const dec = Math.max(1, Math.round(sr / 11025)), sr2 = sr / dec;
    const N = 4096, frames = 80;
    const total = Math.floor(x.length / dec);
    if (total < N * 4) return { key: '?', camelot: '?', confidence: 0 };
    const chroma = new Float64Array(12);
    const re = new Float32Array(N), im = new Float32Array(N);
    const hann = new Float32Array(N); for (let i = 0; i < N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    for (let fi = 0; fi < frames; fi++) {
        const start = Math.floor(((total - N) * (fi + 0.5)) / frames);
        for (let i = 0; i < N; i++) { let s = 0; for (let d = 0; d < dec; d++) s += x[(start + i) * dec + d] || 0; re[i] = (s / dec) * hann[i]; im[i] = 0; }
        fft(re, im);
        for (let k = 1; k < N / 2; k++) {
            const f = (k * sr2) / N; if (f < 65 || f > 2000) continue;
            const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
            const pc = ((Math.round(12 * Math.log2(f / 440) + 69) % 12) + 12) % 12;
            chroma[pc] += Math.log(1 + mag);
        }
    }
    const corr = (prof: number[], shift: number) => {
        let mp = 0, mc = 0; for (let i = 0; i < 12; i++) { mp += prof[i]; mc += chroma[i]; } mp /= 12; mc /= 12;
        let num = 0, dp = 0, dc = 0;
        for (let i = 0; i < 12; i++) { const p = prof[(i - shift + 12) % 12] - mp, c = chroma[i] - mc; num += p * c; dp += p * p; dc += c * c; }
        return num / Math.sqrt(dp * dc || 1);
    };
    let best = -2, second = -2, bk = '?', bc = '?';
    for (let s = 0; s < 12; s++) {
        for (const [prof, name, cam] of [[MAJ, ' major', CAMELOT_MAJ], [MIN, ' minor', CAMELOT_MIN]] as const) {
            const c = corr(prof as number[], s);
            if (c > best) { second = best; best = c; bk = NAMES[s] + name; bc = (cam as string[])[s]; } else if (c > second) second = c;
        }
    }
    return { key: bk, camelot: bc, confidence: Math.max(0, Math.min(1, (best - second) * 5)) };
}
