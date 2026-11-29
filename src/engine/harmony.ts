// R28 Harmonic fit of two tracks in the blend zone, measured from the audio (not from the key label).
// Chroma (36 bins per octave, 80 Hz to 2 kHz) of A and B over their blend windows; B is compared to A at every shift from -2 to +2 semitones and at -33/+33 cents.
// Result: how well they fit as they are, which shift fits best, and a plain verdict. Never moves any audio by itself: the verdict is SURE / CHECK / NOT SURE.
export const CHROMA_BINS = 36, FFT_N = 8192, REF_HZ = 440;
function fft(re: Float64Array, im: Float64Array) {
    const N = re.length;
    for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let len = 2; len <= N; len <<= 1) {
        const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), h = len >> 1;
        for (let i = 0; i < N; i += len) { let cr = 1, ci = 0; for (let k = 0; k < h; k++) { const a = i + k, b = a + h, vr = re[b] * cr - im[b] * ci, vi = re[b] * ci + im[b] * cr; re[b] = re[a] - vr; im[b] = im[a] - vi; re[a] += vr; im[a] += vi; const n = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = n; } }
    }
}
/** summed chroma energy of buf between from and to (seconds). Frames every 0.4 s, Hann window. */
export function chroma(buf: AudioBuffer, from: number, to: number): number[] {
    const sr = buf.sampleRate, x = buf.getChannelData(0), N = FFT_N, bins = new Array(CHROMA_BINS).fill(0), re = new Float64Array(N), im = new Float64Array(N);
    const kLo = Math.ceil(80 * N / sr), kHi = Math.min(N / 2 - 1, Math.floor(2000 * N / sr)), idx: number[] = [];
    for (let k = kLo; k <= kHi; k++) idx[k] = ((Math.round(CHROMA_BINS * Math.log2((k * sr / N) / REF_HZ)) % CHROMA_BINS) + CHROMA_BINS) % CHROMA_BINS;
    for (let t = Math.max(0, from); t + N / sr < Math.min(to, buf.duration); t += 0.4) {
        const i0 = Math.floor(t * sr); for (let i = 0; i < N; i++) { re[i] = (x[i0 + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; }
        fft(re, im); for (let k = kLo; k <= kHi; k++) bins[idx[k]] += Math.hypot(re[k], im[k]);
    }
    return bins;
}
const zn = (v: number[]) => { const m = v.reduce((p, q) => p + q, 0) / v.length, d = v.map((q) => q - m), s = Math.hypot(...d) || 1; return d.map((q) => q / s); };
export interface HarmonicFit { fitNow: number; bestShiftSemitones: number; bestFit: number; verdict: 'SURE' | 'CHECK' | 'NOT SURE'; why: string }
/** semitonesToShiftB: positive = B should go up. Only shifts within +-2 semitones and a third-semitone step are tried. */
export function harmonicFit(ca: number[], cb: number[]): HarmonicFit {
    const a = zn(ca), b = zn(cb), at = (sh: number) => { let s = 0; for (let i = 0; i < CHROMA_BINS; i++) s += a[i] * b[((i + sh) % CHROMA_BINS + CHROMA_BINS) % CHROMA_BINS]; return s; };
    const fitNow = at(0); let bestSh = 0, best = fitNow;
    for (let sh = -6; sh <= 6; sh++) { const f = at(sh); if (f > best) { best = f; bestSh = sh; } }
    const semis = -bestSh / 3; // B's content sits `sh` bins higher than A's, so B must move down by that much
    let verdict: HarmonicFit['verdict'], why: string;
    if (fitNow >= 0.55) { verdict = 'SURE'; why = 'the two tracks share their notes as they are'; }
    else if (best - fitNow > 0.15 && best >= 0.5) { verdict = 'CHECK'; why = `they fit better with the second track ${semis > 0 ? 'up' : 'down'} ${Math.abs(semis).toFixed(2)} semitone(s)`; }
    else { verdict = 'NOT SURE'; why = 'no shift gives a clear fit; the notes may not agree'; }
    return { fitNow: +fitNow.toFixed(3), bestShiftSemitones: semis === 0 ? 0 : +semis.toFixed(2), bestFit: +best.toFixed(3), verdict, why };
}
