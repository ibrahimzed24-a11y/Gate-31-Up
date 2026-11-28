// 3-band waveform data (low / mid / high), 100 columns per second, each band 0..1 after its own normalisation.
// Cheap one-pole splits (about 200 Hz and 2.5 kHz): this is for drawing, not for audio.
export interface Bands { low: Float32Array; mid: Float32Array; high: Float32Array }
/** low = blue, mid = amber, high = cyan: the order DJs know from Serato / rekordbox 3-band views */
export const BAND_COLORS = ['#3B6CF0', '#F2A431', '#3FD3EE'] as const;

export function computeBands(buf: AudioBuffer): Bands {
    const n = buf.length, sr = buf.sampleRate, ch = buf.numberOfChannels;
    const win = Math.max(1, Math.round(sr / 100)), cols = Math.max(1, Math.floor(n / win));
    const low = new Float32Array(cols), mid = new Float32Array(cols), high = new Float32Array(cols);
    const a1 = Math.exp(-2 * Math.PI * 200 / sr), a2 = Math.exp(-2 * Math.PI * 2500 / sr);
    const data: Float32Array[] = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    let l1 = 0, l2 = 0;
    for (let k = 0; k < cols; k++) {
        let pl = 0, pm = 0, ph = 0; const s0 = k * win;
        for (let i = s0; i < s0 + win && i < n; i++) {
            let x = 0; for (let c = 0; c < ch; c++) x += data[c][i]; x /= ch;
            l1 = (1 - a1) * x + a1 * l1; l2 = (1 - a2) * x + a2 * l2;
            const lo = l1, mi = l2 - l1, hi = x - l2;
            const al = Math.abs(lo), am = Math.abs(mi), ah = Math.abs(hi);
            if (al > pl) pl = al; if (am > pm) pm = am; if (ah > ph) ph = ah;
        }
        low[k] = pl; mid[k] = pm; high[k] = ph;
    }
    const weight = [1, 0.8, 0.6]; // highs are thin in real music: keep them from burying the low end in layered views
    [low, mid, high].forEach((arr, bi) => {
        const s = Float32Array.from(arr).sort(); const ref = s[Math.min(s.length - 1, Math.floor(s.length * 0.98))] || 1;
        for (let i = 0; i < arr.length; i++) arr[i] = Math.min(1, arr[i] / ref) * weight[bi];
    });
    return { low, mid, high };
}

/** gains: linear 0..~2 per band (the deck EQ; 0 when a band is killed). Draws one mirrored column, tallest layer first. */
export function drawBandColumn(g: CanvasRenderingContext2D, x: number, w: number, mid: number, maxH: number, v: [number, number, number], gains: [number, number, number]) {
    const hs = v.map((q, i) => Math.pow(Math.min(1, q), 0.75) * Math.min(1.6, gains[i]) * maxH);
    const order = [0, 1, 2].sort((p, q) => hs[q] - hs[p]);
    for (const i of order) { const h = Math.max(hs[i], gains[i] > 0 ? 0.8 : 0); if (h <= 0) continue; g.fillStyle = BAND_COLORS[i]; g.fillRect(x, mid - h, w, h * 2); }
}
