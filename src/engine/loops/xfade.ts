// Click-free loop wrap. The crossfade is centred on the loop end and mixes the audio that continues past the end
// (fading out) with the audio one loop length earlier (fading in), so the loop keeps its exact length and both
// signals are real source audio. If the track has no audio on one side, the fade shrinks (xfadeUsed reports it).
// No allocation in the render call; fade table is built once.
import type { Loop } from './loop';

export type FadeShape = 'linear' | 'equalpower';
export const DEFAULT_XFADE_SAMPLES = 64;

export class LoopXfadeRenderer {
    private table: Float32Array;            // gain of the incoming side, 0..1 across the fade
    private readonly N: number;
    /** actual full fade width used for the current loop (0 = hard wrap) */
    xfadeUsed = 0;
    private start = 0; private end = 0; private len = 0; private h = 0; private active = false;
    constructor(private src: Float32Array, readonly shape: FadeShape = 'linear', readonly xfadeSamples = DEFAULT_XFADE_SAMPLES, tableSize = 1024) {
        this.N = src.length; this.table = new Float32Array(tableSize + 1);
        for (let i = 0; i <= tableSize; i++) { const t = i / tableSize; this.table[i] = shape === 'linear' ? t : Math.sin(t * Math.PI / 2); }
    }
    /** control thread, between blocks */
    set(loop: Loop | null) {
        if (!loop) { this.active = false; return; }
        this.start = loop.startSample; this.end = loop.endSample; this.len = this.end - this.start;
        let x = Math.min(this.xfadeSamples, this.len >> 1, 2 * this.start, 2 * (this.N - this.end)); x -= x & 1; if (x < 2) x = 0;
        this.xfadeUsed = x; this.h = x >> 1; this.active = true;
    }
    private at(p: number): number { const i = Math.floor(p); if (i < 0 || i >= this.N - 1) return i >= 0 && i < this.N ? this.src[i] : 0; const f = p - i; return this.src[i] + f * (this.src[i + 1] - this.src[i]); }
    /** Render `n` mono output frames into `out` from source position `playhead` at `speed`. Returns the new playhead. */
    render(out: Float32Array, playhead: number, speed: number, n: number): number {
        let p = playhead; const e = this.end, h = this.h, len = this.len, w = 2 * h, T = this.table, tm = T.length - 1;
        const loops = this.active && p < e + h;
        for (let i = 0; i < n; i++) {
            let v = this.at(p);
            if (loops && h > 0 && p >= e - h) { const g = T[Math.min(tm, Math.floor((p - (e - h)) / w * tm))], gOut = this.shape === 'linear' ? 1 - g : Math.sin((1 - (p - (e - h)) / w) * Math.PI / 2); v = gOut * v + g * this.at(p - len); }
            out[i] = v; p += speed;
            if (loops && p >= e + h) p -= len;
        }
        return p;
    }
}
/** worst sample-to-sample step inside a window, relative to the 99th percentile step of the whole signal: 1.0 means no worse than the music itself */
export function discontinuityRatio(x: Float32Array, centres: number[], half = 8): { worstStep: number; typicalP99: number; ratio: number } {
    const d = new Float32Array(x.length - 1); for (let i = 1; i < x.length; i++) d[i - 1] = Math.abs(x[i] - x[i - 1]);
    const s = Float32Array.from(d).sort(), p99 = s[Math.floor(s.length * 0.99)] || 1e-12; let worst = 0;
    for (const c of centres) for (let i = Math.max(0, c - half); i < Math.min(d.length, c + half); i++) worst = Math.max(worst, d[i]);
    return { worstStep: worst, typicalP99: p99, ratio: worst / p99 };
}
