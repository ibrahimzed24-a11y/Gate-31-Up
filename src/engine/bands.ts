// 3-band waveform data (low / mid / high), 100 columns per second, each band 0..1 after its own normalisation.
// Cheap one-pole splits (about 200 Hz and 2.5 kHz): this is for drawing, not for audio.
export interface Bands { low: Float32Array; mid: Float32Array; high: Float32Array }
/** low = blue, mid = amber, high = cyan: the order DJs know from Serato / rekordbox 3-band views */
export const BAND_COLORS = ['#3B6CF0', '#F2A431', '#3FD3EE'] as const;

export function computeBands(buf: AudioBuffer): Bands {
    const data: Float32Array[] = []; for (let c = 0; c < buf.numberOfChannels; c++) data.push(buf.getChannelData(c));
    return computeBandsFromChannels(data, buf.sampleRate);
}
/** same as computeBands, on plain channel arrays (usable in a Worker and in tests) */
export function computeBandsFromChannels(data: Float32Array[], sr: number): Bands {
    const n = data[0].length, ch = data.length;
    const win = Math.max(1, Math.round(sr / 100)), cols = Math.max(1, Math.floor(n / win));
    const low = new Float32Array(cols), mid = new Float32Array(cols), high = new Float32Array(cols);
    const a1 = Math.exp(-2 * Math.PI * 200 / sr), a2 = Math.exp(-2 * Math.PI * 2500 / sr);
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

import { evalCurve } from './studio';
import type { TransitionSpec } from './studio';
/** per-band gains (0..1) a transition applies to track A or B at a master-beat position: crossfade volume, EQ swap, filter. Same maths as the editor view. */
export function transitionBandGains(spec: TransitionSpec, role: 'A' | 'B', beat: number): [number, number, number] {
    const c = spec.curves, len = Math.max(1, spec.lengthBeats);
    if (role === 'A' && beat < 0) return [1, 1, 1];
    if (role === 'B' && beat > len) return [1, 1, 1];
    if (role === 'A' && beat > len) return [0, 0, 0];
    const bt = Math.min(len, Math.max(0, beat));
    const x = evalCurve(c.xfade, bt), vol = role === 'A' ? Math.cos(x * Math.PI / 2) : Math.sin(x * Math.PI / 2);
    const f = evalCurve(c.filter, bt), sw = [evalCurve(c.eqLow, bt), evalCurve(c.eqMid, bt), evalCurve(c.eqHigh, bt)];
    const g = sw.map((q) => Math.pow(10, (role === 'A' ? -24 * q : -24 * (1 - q)) / 20));
    const fl = role === 'A' ? [1, 1 - 0.6 * f, 1 - f] : [1 - f, 1 - 0.5 * f, 1];
    return [vol * g[0] * fl[0], vol * g[1] * fl[1], vol * g[2] * fl[2]];
}
