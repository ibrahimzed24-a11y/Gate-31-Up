// In-place radix-2 complex FFT (Float64). Private to src/engine/key so this folder stands alone.
export class FFT {
    readonly n: number; private cos: Float64Array; private sin: Float64Array; private rev: Uint32Array;
    constructor(n: number) {
        if (n < 2 || (n & (n - 1)) !== 0) throw new Error('FFT size must be a power of two');
        this.n = n; this.cos = new Float64Array(n / 2); this.sin = new Float64Array(n / 2); this.rev = new Uint32Array(n);
        for (let i = 0; i < n / 2; i++) { this.cos[i] = Math.cos((2 * Math.PI * i) / n); this.sin[i] = -Math.sin((2 * Math.PI * i) / n); }
        const bits = Math.log2(n);
        for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); this.rev[i] = r; }
    }
    transform(re: Float64Array, im: Float64Array): void {
        const n = this.n, rev = this.rev;
        for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
        for (let size = 2; size <= n; size <<= 1) {
            const half = size >> 1, step = n / size;
            for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
                const a = i + j, b = a + half, wr = this.cos[k], wi = this.sin[k];
                const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
                re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
            }
        }
    }
}
