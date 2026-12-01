// QA ground-truth helpers. Everything here is SYNTHETIC with exactly known answers, or REAL audio supplied by the owner through GATE31_REAL_DIR (never committed).
// Deterministic: seeded noise only.
export const SR = 22050;
let seed = 987654321;
export const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
export const resetSeed = (s = 987654321) => { seed = s >>> 0; };
export interface Truth { bpm: number; beatTimes: number[]; downbeatTimes: number[]; }
/** four-on-the-floor kicks (+ optional off-beat hat, bass, swing-free jitter). Beat 0 is bar 1. */
export function kickTrack(bpm: number, secs: number, o: { firstBeat?: number; jitterMs?: number; hats?: boolean; bass?: boolean; halfTimeSnare?: boolean } = {}): { x: Float32Array; truth: Truth } {
    resetSeed();
    const n = Math.floor(secs * SR), x = new Float32Array(n), bl = 60 / bpm, fb = o.firstBeat ?? 0.3, beatTimes: number[] = [], downbeatTimes: number[] = [];
    for (let k = 0; fb + k * bl < secs - 0.3; k++) {
        const t = fb + k * bl, j = ((o.jitterMs ?? 0) / 1000) * (rnd() * 2 - 1), i0 = Math.floor((t + j) * SR); beatTimes.push(t); if (k % 4 === 0) downbeatTimes.push(t);
        const amp = k % 4 === 0 ? 0.9 : 0.75;
        for (let i = 0; i < 0.18 * SR && i0 + i < n; i++) { const tt = i / SR; x[i0 + i] += amp * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-tt * 40)) * tt) * Math.exp(-tt * 18); }
        if (o.hats) { const h0 = Math.floor((t + bl / 2) * SR); for (let i = 0; i < 0.05 * SR && h0 + i < n; i++) x[h0 + i] += 0.25 * (rnd() * 2 - 1) * Math.exp(-i / SR * 70); }
        if (o.bass) { const b0 = Math.floor((t + bl / 2) * SR); for (let i = 0; i < 0.2 * SR && b0 + i < n; i++) x[b0 + i] += 0.5 * Math.sin(2 * Math.PI * 55 * i / SR) * Math.exp(-i / SR * 8); }
    }
    return { x, truth: { bpm, beatTimes, downbeatTimes } };
}
/** sustained chord of equal-tempered notes: midi note numbers, 440 Hz = 69 */
export function chord(midi: number[], secs: number, sr = 8000, shiftSemitones = 0): Float32Array {
    const x = new Float32Array(Math.floor(sr * secs));
    for (const m of midi) { const f = 440 * Math.pow(2, (m + shiftSemitones - 69) / 12); for (let h = 1; h <= 4; h++) { const fh = f * h; if (fh > sr * 0.45) break; for (let i = 0; i < x.length; i++) x[i] += (0.3 / h) * Math.sin(2 * Math.PI * fh * i / sr); } }
    return x;
}
export const asBuffer = (x: Float32Array, sr: number): AudioBuffer => ({ sampleRate: sr, length: x.length, duration: x.length / sr, numberOfChannels: 1, getChannelData: () => x } as unknown as AudioBuffer);
// ---------- metrics ----------
/** distance (ms) from each detected beat to the nearest true beat */
export function beatErrorsMs(detected: number[], truth: number[]): number[] {
    return detected.map((d) => { let best = Infinity; for (const t of truth) { const e = Math.abs(t - d); if (e < best) best = e; else if (t > d) break; } return best * 1000; });
}
export const median = (v: number[]) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
export const pct = (v: number[], p: number) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
/** F-measure of beats within +-tolMs (MIREX style, greedy one-to-one) */
export function fMeasure(detected: number[], truth: number[], tolMs = 70): { f: number; p: number; r: number } {
    const used = new Set<number>(); let hit = 0;
    for (const d of detected) { let bi = -1, bd = tolMs / 1000; truth.forEach((t, i) => { const e = Math.abs(t - d); if (!used.has(i) && e <= bd) { bd = e; bi = i; } }); if (bi >= 0) { used.add(bi); hit++; } }
    const p = detected.length ? hit / detected.length : 0, r = truth.length ? hit / truth.length : 0; return { p, r, f: p + r ? (2 * p * r) / (p + r) : 0 };
}
/** tempo classes: exact (<=0.05 bpm), within 1 %, octave (x2, /2, x1.5, x2/3 within 1 %) or wrong */
export function tempoClass(got: number, truth: number): 'exact' | 'within1pct' | 'octave' | 'wrong' {
    if (Math.abs(got - truth) <= 0.05) return 'exact'; if (Math.abs(got - truth) / truth <= 0.01) return 'within1pct';
    for (const r of [2, 0.5, 1.5, 2 / 3]) if (Math.abs(got * r - truth) / truth <= 0.01) return 'octave'; return 'wrong';
}
/** Camelot wheel distance between two keys such as '8A' and '9A'; 0 same, 1 neighbour or relative, larger worse; 6 max */
export function camelotDistance(a: string, b: string): number {
    const pa = /^(\d{1,2})([AB])$/.exec(a), pb = /^(\d{1,2})([AB])$/.exec(b); if (!pa || !pb) return NaN;
    const na = +pa[1], nb = +pb[1], d = Math.min((na - nb + 12) % 12, (nb - na + 12) % 12); return d + (pa[2] === pb[2] ? 0 : 1);
}
export const realDir = (): string | null => process.env.GATE31_REAL_DIR || null;
