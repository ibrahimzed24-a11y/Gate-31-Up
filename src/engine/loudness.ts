// Loudness match on entry (research item 6). A simple BS.1770-style measure without the K-weighting shelf: 100 ms-hop 400 ms blocks of mean power after a 100 Hz high-pass,
// an absolute gate at -60 dBFS and a relative gate 10 dB under the mean. Good enough to compare two tracks of the same kind of music; it is NOT a LUFS meter.
export function loudnessDb(chs: Float32Array[], sr: number, from: number, to: number): number | null {
    const a = Math.max(0, Math.floor(from * sr)), b = Math.min(chs[0].length, Math.floor(to * sr)); if (b - a < sr * 2) return null;
    const hp = Math.exp(-2 * Math.PI * 100 / sr), nc = chs.length, blk = Math.floor(0.4 * sr), hop = Math.floor(0.1 * sr);
    const pw = new Float32Array(b - a), h = new Float64Array(nc);
    for (let i = a; i < b; i++) { let e = 0; for (let c = 0; c < nc; c++) { const x = chs[c][i]; h[c] += (1 - hp) * (x - h[c]); const y = x - h[c]; e += y * y; } pw[i - a] = e; }
    const cs = new Float64Array(pw.length + 1); for (let i = 0; i < pw.length; i++) cs[i + 1] = cs[i] + pw[i];
    const blocks: number[] = []; for (let s = 0; s + blk <= pw.length; s += hop) { const m = (cs[s + blk] - cs[s]) / blk; if (10 * Math.log10(m + 1e-20) > -60) blocks.push(m); }
    if (blocks.length < 4) return null;
    const mean = blocks.reduce((x, y) => x + y, 0) / blocks.length, gate = mean * 0.1, kept = blocks.filter((m) => m >= gate);
    return 10 * Math.log10(kept.reduce((x, y) => x + y, 0) / kept.length + 1e-20);
}
/** gain in dB to put on the incoming track so its blend window is as loud as the outgoing track's; limited to -9..+6 dB so a quiet intro never gets a huge boost. 0 when either side cannot be measured. */
export function matchTrimDb(a: number | null, b: number | null): number { if (a === null || b === null) return 0; return Math.max(-9, Math.min(6, a - b)); }
