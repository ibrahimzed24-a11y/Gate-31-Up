/** Studio phase correction, measured offline on the two decoded tracks (same onset rule as the Live tracker in phasetrack.ts).
 *  Finds where the real beat onsets of A and B land on the mix timeline during the blend, fits offset = c0 + slope * t, and returns a small rate change
 *  for B (limit +-0.3%) and a start shift (limit +-40 ms) that bring them together. Preview and WAV export use the same numbers. Returns zeros when
 *  there are too few matching onsets or they do not agree (then the plain grid timeline plays, as before). */
import type { TrackMeta } from './engine';

export const MAX_RATE = 0.003, MAX_SHIFT = 0.04;
export interface PhaseCorr { rateMul: number; dBin: number; pairs: number; offsetMs: number; slopePpm: number }
export const NO_CORR: PhaseCorr = { rateMul: 1, dBin: 0, pairs: 0, offsetMs: 0, slopePpm: 0 };

/** onset times (source seconds) in [from, to) */
export function onsetsIn(buf: AudioBuffer, from: number, to: number): number[] {
    const sr = buf.sampleRate, x = buf.getChannelData(0), i0 = Math.max(1, Math.floor((from - 0.5) * sr)), i1 = Math.min(x.length, Math.ceil(to * sr));
    const out: number[] = []; let slow = 0.005, last = -1;
    for (let i = i0; i < i1; i++) {
        const m = Math.abs(x[i] - x[i - 1]), t = i / sr;
        if (m > 3 * slow + 0.02 && t - last > 0.15) { last = t; if (t >= from) out.push(t); }
        slow += 0.0005 * (Math.min(m, 4 * slow + 0.02) - slow);
    }
    return out;
}

/** wall = mix seconds. tl fields are the plain grid timeline. */
export function measurePhase(A: AudioBuffer, B: AudioBuffer, tl: { rateA: number; rateB: number; tAstart: number; wallStart: number; wallEnd: number; wallB0: number; tBin: number }): PhaseCorr {
    const span = tl.wallEnd - tl.wallB0; if (!(span > 2)) return NO_CORR;
    const aw = onsetsIn(A, tl.tAstart, tl.tAstart + span * tl.rateA).map((s) => tl.wallStart + (s - tl.tAstart) / tl.rateA);
    const bw = onsetsIn(B, tl.tBin, tl.tBin + span * tl.rateB).map((s) => tl.wallB0 + (s - tl.tBin) / tl.rateB);
    const pts: { x: number; o: number }[] = [];
    for (const tb of bw) { let best = 0.045, o = NaN; for (const ta of aw) { const d = tb - ta; if (Math.abs(d) < Math.abs(best)) { best = d; o = d; } } if (!Number.isNaN(o)) pts.push({ x: tb - tl.wallB0, o }); }
    if (pts.length < 6) return NO_CORR;
    const med = [...pts].map((p) => p.o).sort((p, q) => p - q)[pts.length >> 1], keep = pts.filter((p) => Math.abs(p.o - med) < 0.015);
    if (keep.length < 6) return NO_CORR;
    const n = keep.length, mx = keep.reduce((s, p) => s + p.x, 0) / n, mo = keep.reduce((s, p) => s + p.o, 0) / n;
    let sxx = 0, sxo = 0; for (const p of keep) { sxx += (p.x - mx) ** 2; sxo += (p.x - mx) * (p.o - mo); }
    const slope = sxx > 0 ? sxo / sxx : 0, c0 = mo - slope * mx;
    let rs = 0; for (const p of keep) rs += (p.o - (c0 + slope * p.x)) ** 2;
    if (Math.sqrt(rs / n) > 0.006) return NO_CORR; // onsets do not agree: do not guess
    const k = Math.max(-MAX_RATE, Math.min(MAX_RATE, slope)), sh = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, c0));
    return { rateMul: 1 + k, dBin: sh * tl.rateB, pairs: n, offsetMs: c0 * 1000, slopePpm: slope * 1e6 };
}
export type { TrackMeta };
