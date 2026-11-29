// Loudness match on entry (research item 6): ITU-R BS.1770-4 K-weighted integrated loudness (LUFS).
// Stage 1: +4 dB high-shelf pre-filter (~1681.97 Hz); Stage 2: RLB high-pass (~38.14 Hz), bilinear-transformed for any sample rate.
// 400 ms overlapping blocks (100 ms hop), -70 LKFS absolute gate and -10 dB relative gate.

interface BiquadCoeffs { b0: number; b1: number; b2: number; a1: number; a2: number }

function kWeightingCoeffs(sr: number): [BiquadCoeffs, BiquadCoeffs] {
    // Stage 1: High-shelf pre-filter (BS.1770-4 analog prototype)
    const db = 3.999843853973347;
    const f0 = 1681.974450955533;
    const Q = 0.7071752369554196;
    const K = Math.tan((Math.PI * f0) / sr);
    const Vh = Math.pow(10, db / 20);
    const Vb = Math.pow(Vh, 0.4996667741545416);
    const a0s = 1 + K / Q + K * K;
    const shelf: BiquadCoeffs = {
        b0: (Vh + (Vb * K) / Q + K * K) / a0s,
        b1: (2 * (K * K - Vh)) / a0s,
        b2: (Vh - (Vb * K) / Q + K * K) / a0s,
        a1: (2 * (K * K - 1)) / a0s,
        a2: (1 - K / Q + K * K) / a0s,
    };

    // Stage 2: Revised Low-frequency B-weighting (RLB) high-pass filter
    const f1 = 38.13547087602444;
    const Q1 = 0.5003270373238773;
    const K1 = Math.tan((Math.PI * f1) / sr);
    const a0h = 1 + K1 / Q1 + K1 * K1;
    const hp: BiquadCoeffs = {
        b0: 1 / a0h,
        b1: -2 / a0h,
        b2: 1 / a0h,
        a1: (2 * (K1 * K1 - 1)) / a0h,
        a2: (1 - K1 / Q1 + K1 * K1) / a0h,
    };

    return [shelf, hp];
}

function applyBiquad(x: Float32Array, start: number, len: number, c: BiquadCoeffs, out: Float64Array): void {
    let z1 = 0, z2 = 0;
    for (let i = 0; i < len; i++) {
        const s = x[start + i];
        const y = c.b0 * s + z1;
        z1 = c.b1 * s - c.a1 * y + z2;
        z2 = c.b2 * s - c.a2 * y;
        out[i] = y;
    }
}

function applyBiquadInPlace(buf: Float64Array, c: BiquadCoeffs): void {
    let z1 = 0, z2 = 0;
    for (let i = 0; i < buf.length; i++) {
        const s = buf[i];
        const y = c.b0 * s + z1;
        z1 = c.b1 * s - c.a1 * y + z2;
        z2 = c.b2 * s - c.a2 * y;
        buf[i] = y;
    }
}

/** Integrated K-weighted loudness (LUFS / LKFS) over [from, to] seconds. Returns null if window < 2 s or silent. */
export function loudnessDb(chs: Float32Array[], sr: number, from: number, to: number): number | null {
    if (!chs.length) return null;
    const a = Math.max(0, Math.floor(from * sr)), b = Math.min(chs[0].length, Math.floor(to * sr));
    const len = b - a;
    if (len < sr * 2) return null;

    const [shelf, hp] = kWeightingCoeffs(sr);
    const blk = Math.floor(0.4 * sr), hop = Math.floor(0.1 * sr);
    const pw = new Float64Array(len);
    const tmp = new Float64Array(len);
    const nc = chs.length;

    for (let c = 0; c < nc; c++) {
        applyBiquad(chs[c], a, len, shelf, tmp);
        applyBiquadInPlace(tmp, hp);
        for (let i = 0; i < len; i++) pw[i] += tmp[i] * tmp[i];
    }

    const cs = new Float64Array(len + 1);
    for (let i = 0; i < len; i++) cs[i + 1] = cs[i] + pw[i];

    // Absolute gate at -70 LKFS
    const blocks: number[] = [];
    for (let s = 0; s + blk <= len; s += hop) {
        const m = (cs[s + blk] - cs[s]) / blk;
        const lkfs = -0.691 + 10 * Math.log10(m + 1e-20);
        if (lkfs > -70) blocks.push(m);
    }
    if (blocks.length < 4) return null;

    // Relative gate at -10 dB below ungated mean
    const mean = blocks.reduce((x, y) => x + y, 0) / blocks.length;
    const gate = mean * 0.1;
    const kept = blocks.filter((m) => m >= gate);
    if (!kept.length) return null;

    return -0.691 + 10 * Math.log10(kept.reduce((x, y) => x + y, 0) / kept.length + 1e-20);
}

/** gain in dB to put on the incoming track so its blend window is as loud as the outgoing track's; limited to -9..+6 dB so a quiet intro never gets a huge boost. 0 when either side cannot be measured. */
export function matchTrimDb(a: number | null, b: number | null): number {
    if (a === null || b === null) return 0;
    return Math.max(-9, Math.min(6, a - b));
}
