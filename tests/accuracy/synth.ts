// SYNTHETIC ground-truth tracks with exactly known answers. Deterministic (seeded). Used only by the accuracy harness.
export const SR = 22050;
export interface Truth { bpm: number; firstBeat: number; beatTimes: number[]; barOneBeatIndex: number }
let s = 12345; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
export function houseTrack(bpm: number, secs = 60, opts: { jitterMs?: number; firstBeat?: number; offbeatBass?: boolean } = {}): { x: Float32Array; truth: Truth } {
    const n = Math.floor(secs * SR), x = new Float32Array(n), bl = 60 / bpm, fb = opts.firstBeat ?? 0.25, beatTimes: number[] = [];
    for (let k = 0; fb + k * bl < secs - 0.3; k++) {
        const j = ((opts.jitterMs ?? 0) / 1000) * (rnd() * 2 - 1), t = fb + k * bl, i0 = Math.floor((t + j) * SR); beatTimes.push(t);
        const kickAmp = k % 4 === 0 ? 0.9 : 0.75; // bar-1 kick slightly stronger
        for (let i = 0; i < 0.18 * SR && i0 + i < n; i++) { const tt = i / SR; x[i0 + i] += kickAmp * Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-tt * 40)) * tt) * Math.exp(-tt * 18); }
        const h0 = Math.floor((t + bl / 2) * SR); // off-beat open hat
        for (let i = 0; i < 0.05 * SR && h0 + i < n; i++) x[h0 + i] += 0.25 * (rnd() * 2 - 1) * Math.exp(-i / SR * 70);
        if (opts.offbeatBass) { const b0 = Math.floor((t + bl / 2) * SR); for (let i = 0; i < 0.2 * SR && b0 + i < n; i++) x[b0 + i] += 0.5 * Math.sin(2 * Math.PI * 55 * i / SR) * Math.exp(-i / SR * 8); }
    }
    return { x, truth: { bpm, firstBeat: fb, beatTimes, barOneBeatIndex: 0 } };
}
