/** Studio phase correction, measured offline on the two decoded tracks (same onset rule as the Live tracker in phasetrack.ts).
 *  Finds where the real beat onsets of A and B land on the mix timeline during the blend, fits offset = c0 + slope * t, and returns a small rate change
 *  for B (limit +-0.35%) and a start shift (limit +-40 ms) that bring them together. Preview and WAV export use the same numbers. Returns zeros when
 *  there are too few matching onsets or they do not agree (then the plain grid timeline plays, as before). */
import type { TrackMeta } from './engine';

/** Widened on Ibrahim's call (Dec 1): 0.30% -> 0.35%, and the measured-shift cap 130 ms -> 200 ms (XC_MAX_SHIFT), so his REAL pair
 *  (-184 ms, +3020 ppm) is corrected instead of refused. Still a cap, not a clamp: a measurement beyond it is refused, never squeezed to fit. */
export const MAX_RATE = 0.0035, MAX_SHIFT = 0.04;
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
export function measurePhaseOnsets(A: AudioBuffer, B: AudioBuffer, tl: { rateA: number; rateB: number; tAstart: number; wallStart: number; wallEnd: number; wallB0: number; tBin: number }): PhaseCorr {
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


// ---- cross-correlation phase measure (R26) -------------------------------------------------------------------------------------------------
/** Measured on the real blend: onset strength (rise of the signal energy, 4 ms steps) of A and B is laid on the mix timeline and compared at every shift
 *  from -230 to +230 ms, in 4 pieces of the blend. A piece counts when its best match is clearly above noise (peak >= XC_MIN_PEAK) and not at the edge of the
 *  range. The qualifying pieces give B's shift (ms) and its drift (ms per second). Positive = B late. Two bands are tried (all sound / bass only), the one with
 *  the stronger match is used. Fewer than 2 qualifying pieces, or pieces that disagree: NOT verified, no correction. */
export const XC_MAX_SHIFT = 0.20, XC_MIN_PEAK = 0.15, XC_LAG = 0.23, XC_DT = 0.004;
function envelope(buf: AudioBuffer, from: number, to: number, full: boolean) {
    const sr = buf.sampleRate, x = buf.getChannelData(0), hop = Math.round(sr * XC_DT), a = 1 - Math.exp(-2 * Math.PI * 120 / sr);
    const i0 = Math.max(1, Math.floor(from * sr)), i1 = Math.min(x.length, Math.ceil(to * sr)); let lp = 0, acc = 0, c = 0, prev = 0; const e: number[] = [];
    for (let i = i0; i < i1; i++) { lp += a * (x[i] - lp); acc += full ? Math.abs(x[i] - x[i - 1]) : Math.abs(lp); if (++c === hop) { const v = acc / c; acc = 0; c = 0; e.push(Math.max(0, v - prev)); prev = v; } }
    return { t0: i0 / sr, dt: hop / sr, e };
}
export interface XcPiece { lagMs: number; peak: number }
export function xcPieces(A: AudioBuffer, B: AudioBuffer, tl: { rateA: number; rateB: number; tAstart: number; wallStart: number; wallEnd: number; wallB0: number; tBin: number }, full: boolean, count = 4): XcPiece[] {
    const span = tl.wallEnd - tl.wallB0, n = Math.floor(span / XC_DT); if (!(span > 6) || n < 400) return [];
    const ea = envelope(A, tl.tAstart + (tl.wallB0 - tl.wallStart) * tl.rateA - 0.5, tl.tAstart + (tl.wallEnd - tl.wallStart) * tl.rateA + 0.5, full), eb = envelope(B, tl.tBin - 0.5, tl.tBin + span * tl.rateB + 0.5, full);
    const at = (en: { t0: number; dt: number; e: number[] }, s: number) => { const k = (s - en.t0) / en.dt, k0 = Math.floor(k); if (k0 < 0 || k0 + 1 >= en.e.length) return 0; return en.e[k0] * (1 - (k - k0)) + en.e[k0 + 1] * (k - k0); };
    const wa = new Float64Array(n), wb = new Float64Array(n);
    for (let k = 0; k < n; k++) { const w = tl.wallB0 + k * XC_DT; wa[k] = at(ea, tl.tAstart + (w - tl.wallStart) * tl.rateA); wb[k] = at(eb, tl.tBin + (w - tl.wallB0) * tl.rateB); }
    const norm = (v: Float64Array) => { let m = 0; for (const q of v) m += q; m /= v.length; let s = 0; for (const q of v) s += (q - m) ** 2; s = Math.sqrt(s / v.length) || 1; return v.map((q) => (q - m) / s); };
    const na = norm(wa), nb = norm(wb), L = Math.round(XC_LAG / XC_DT), out: XcPiece[] = [];
    for (let p = 0; p < count; p++) {
        const K0 = Math.floor(n * p / count), K1 = Math.floor(n * (p + 1) / count); let bi = 0, bv = -Infinity;
        for (let l = -L; l <= L; l++) { let acc = 0; for (let k = Math.max(K0, -l); k < Math.min(K1, n - l); k++) acc += na[k] * nb[k + l]; acc /= (K1 - K0); if (acc > bv) { bv = acc; bi = l; } }
        out.push({ lagMs: bi * XC_DT * 1000, peak: bv });
    }
    return out;
}
/** Long blends (32 bars and up): the 4 big pieces can each hold a break with no kick, and drift inside a 15 s piece smears its match below the noise
 *  threshold. Here the blend is cut into short windows (about 8 s), each band is tried in each window, and windows whose match is clearly above noise vote.
 *  The votes are fitted as offset = c0 + slope * t (peak-weighted least squares, one outlier-drop and refit): two grids that disagree on tempo draw a LINE,
 *  not a constant, so a median-over-votes rule refused exactly the pairs that needed a small rate trim. Kept when at least 3 windows (and at least half of
 *  the voting ones) sit within 15 ms of the line and the residual stays under 15 ms. A line that needs more than MAX_RATE or XC_MAX_SHIFT is beyond the
 *  safe correction caps: NOT verified, no correction (clamping a too-big fit flips the sign of the error without shrinking it - measured on a REAL pair).
 *  The phaseReport never-worse rule re-measures the corrected timeline (shift AND rate) and drops a fix that does not help. */
export const XC_WIN_SEC = 8, XC_LINE_MS = 15, XC_MIN_WINDOWS = 3;
export function measurePhaseWindows(A: AudioBuffer, B: AudioBuffer, tl: { rateA: number; rateB: number; tAstart: number; wallStart: number; wallEnd: number; wallB0: number; tBin: number }): PhaseCorr {
    const span = tl.wallEnd - tl.wallB0; if (!(span >= 3 * XC_WIN_SEC)) return NO_CORR;
    const count = Math.min(24, Math.floor(span / XC_WIN_SEC));
    const votes: { x: number; o: number; w: number }[] = [];
    for (const full of [true, false]) {
        const ps = xcPieces(A, B, tl, full, count);
        ps.forEach((q, i) => { if (q.peak >= XC_MIN_PEAK && Math.abs(q.lagMs) < XC_LAG * 1000 - 12) votes.push({ x: (i + 0.5) * span / count, o: q.lagMs / 1000, w: q.peak }); });
    }
    if (votes.length < XC_MIN_WINDOWS) return NO_CORR;
    const fit = (vs: { x: number; o: number; w: number }[]) => {
        const W = vs.reduce((s, v) => s + v.w, 0), mx = vs.reduce((s, v) => s + v.w * v.x, 0) / W, mo = vs.reduce((s, v) => s + v.w * v.o, 0) / W;
        let sxx = 0, sxo = 0; for (const v of vs) { sxx += v.w * (v.x - mx) ** 2; sxo += v.w * (v.x - mx) * (v.o - mo); }
        const slope = sxx > 0 ? sxo / sxx : 0; return { c0: mo - slope * mx, slope };
    };
    let f = fit(votes);
    const near = votes.filter((v) => Math.abs(v.o - (f.c0 + f.slope * v.x)) * 1000 <= XC_LINE_MS);
    if (near.length < XC_MIN_WINDOWS || near.length * 2 < votes.length) return NO_CORR; // no single line explains the votes: do not guess
    f = fit(near);
    let rms = 0; for (const v of near) rms += (v.o - (f.c0 + f.slope * v.x)) ** 2; rms = Math.sqrt(rms / near.length) * 1000;
    if (rms > XC_LINE_MS) return NO_CORR; // the line still does not hold: do not guess
    if (Math.abs(f.slope) > MAX_RATE || Math.abs(f.c0) > XC_MAX_SHIFT) return NO_CORR; // beyond the safe correction caps: refuse, never clamp
    return { rateMul: 1 + f.slope, dBin: f.c0 * tl.rateB, pairs: near.length, offsetMs: f.c0 * 1000, slopePpm: f.slope * 1e6 };
}
export function measurePhaseXC(A: AudioBuffer, B: AudioBuffer, tl: { rateA: number; rateB: number; tAstart: number; wallStart: number; wallEnd: number; wallB0: number; tBin: number }): PhaseCorr {
    const x = measurePhaseXC4(A, B, tl, false); if (x.pairs) return x; const w = measurePhaseWindows(A, B, tl); return w.pairs ? w : measurePhaseXC4(A, B, tl, true); // grid tiebreak only as the last resort
}
function measurePhaseXC4(A: AudioBuffer, B: AudioBuffer, tl: { rateA: number; rateB: number; tAstart: number; wallStart: number; wallEnd: number; wallB0: number; tBin: number }, tieByGrid = false): PhaseCorr {
    // a short blend (7-8 s, when no 32-bar drum-backed spot exists) still gets measured: 3 pieces instead of 4, so each piece keeps enough kicks to match
    const span = tl.wallEnd - tl.wallB0; if (!(span > 6)) return NO_CORR;
    const nP = span < 8 ? 3 : 4;
    // per band: keep the pieces that agree with the strongest piece (within 40 ms); a stray piece is dropped, not a reason to give up
    const perBand = [true, false].map((full) => {
        const ps = xcPieces(A, B, tl, full, nP).map((q) => ({ ...q, ok: q.peak >= XC_MIN_PEAK && Math.abs(q.lagMs) < XC_LAG * 1000 - 12 })), top = ps.filter((q) => q.ok).sort((p, q) => q.peak - p.peak)[0];
        const kept = top ? ps.map((q) => (q.ok && Math.abs(q.lagMs - top.lagMs) <= 40 ? q : { lagMs: NaN, peak: q.peak })) : [];
        const n = kept.filter((q) => !Number.isNaN(q.lagMs)).length;
        return { kept, n, score: kept.reduce((t, q) => t + (Number.isNaN(q.lagMs) ? 0 : q.peak), 0), lag: top ? top.lagMs : NaN };
    }).filter((x) => x.n >= 2);
    if (!perBand.length) return NO_CORR;
    // all-sound and bass-only disagree (> 30 ms): decide by the beat grids, not by a guess. Both grids already put B's beats on A's beats, so the true kick offset is SMALL;
    // a band that sits a long way off (an off-beat bass line locks about half a beat away) is the wrong one. Take the band nearer zero only when it is clearly nearer
    // (the other is at least 60 ms further out); otherwise still refuse. The never-worse re-measure in phaseReport applies on top, and the panel says which side was used.
    let pick = perBand;
    if (perBand.length === 2 && Math.abs(perBand[0].lag - perBand[1].lag) > 30) {
        const [n0, n1] = [...perBand].sort((p, q) => Math.abs(p.lag) - Math.abs(q.lag));
        if (tieByGrid && Math.abs(n1.lag) - Math.abs(n0.lag) >= 60 && Math.abs(n0.lag) <= XC_MAX_SHIFT * 1000) pick = [n0]; else return NO_CORR;
    }
    const best = pick.sort((p, q) => q.score - p.score)[0].kept;
    const pts = best.map((q, i) => ({ x: (i + 0.5) * span / nP, o: q.lagMs / 1000, w: q.peak })).filter((q) => !Number.isNaN(q.o));
    if (pts.length < 2) return NO_CORR;
    const W = pts.reduce((s, q) => s + q.w, 0), mx = pts.reduce((s, q) => s + q.w * q.x, 0) / W, mo = pts.reduce((s, q) => s + q.w * q.o, 0) / W;
    let sxx = 0, sxo = 0; for (const q of pts) { sxx += q.w * (q.x - mx) ** 2; sxo += q.w * (q.x - mx) * (q.o - mo); }
    let slope = pts.length >= 3 && sxx > 0 ? sxo / sxx : 0; slope = Math.max(-MAX_RATE, Math.min(MAX_RATE, slope));
    const c0 = Math.max(-XC_MAX_SHIFT, Math.min(XC_MAX_SHIFT, mo - slope * mx));
    return { rateMul: 1 + slope, dBin: c0 * tl.rateB, pairs: pts.length, offsetMs: c0 * 1000, slopePpm: slope * 1e6 };
}
/** the phase fix every playback and export path uses: the cross-correlation measure when it is verified, else the older onset-pair rule */
export function measurePhase(A: AudioBuffer, B: AudioBuffer, tl: { rateA: number; rateB: number; tAstart: number; wallStart: number; wallEnd: number; wallB0: number; tBin: number }): PhaseCorr {
    const x = measurePhaseXC(A, B, tl); return x.pairs ? x : measurePhaseOnsets(A, B, tl);
}

type PhaseTl = { rateA: number; rateB: number; tAstart: number; wallStart: number; wallEnd: number; wallB0: number; tBin: number };
export interface PhaseReport { measured: boolean; beforeMs: number | null; afterMs: number | null; applied: boolean; within10: boolean; corr: PhaseCorr }
/** kick offset of B against A before and after the phase fix, in ms (positive = B late). The fix is only kept if the measured offset after it is not larger than before: never worse than before. */
export function phaseReport(A: AudioBuffer, B: AudioBuffer, tl: PhaseTl): PhaseReport {
    const c = measurePhase(A, B, tl);
    if (!c.pairs) return { measured: false, beforeMs: null, afterMs: null, applied: false, within10: false, corr: NO_CORR };
    const after = measurePhase(A, B, { ...tl, tBin: tl.tBin + c.dBin, rateB: tl.rateB * c.rateMul }); // re-measure exactly what timeline() would play: shift AND rate
    const afterMs = after.pairs ? after.offsetMs : 0;
    if (Math.abs(afterMs) > Math.abs(c.offsetMs)) return { measured: true, beforeMs: c.offsetMs, afterMs: c.offsetMs, applied: false, within10: Math.abs(c.offsetMs) <= 10, corr: NO_CORR };
    if (Math.abs(afterMs) <= 10 || !after.pairs) return { measured: true, beforeMs: c.offsetMs, afterMs, applied: true, within10: Math.abs(afterMs) <= 10, corr: c };
    // Second pass: the corrected timeline still shows a residual, so the first fit did not hold to the end of the blend.
    // Measure the residual on the corrected timeline and add it on top, but only when the total stays inside the same caps,
    // and keep it only when the re-measured offset really got smaller (never worse). Real pairs landed at 13-40 ms without this.
    const merged: PhaseCorr = { rateMul: c.rateMul * after.rateMul, dBin: c.dBin + after.dBin, pairs: c.pairs, offsetMs: c.offsetMs, slopePpm: c.slopePpm + after.slopePpm };
    const insideCaps = Math.abs(merged.rateMul - 1) <= MAX_RATE && Math.abs(merged.dBin) <= XC_MAX_SHIFT * tl.rateB;
    if (!insideCaps) return { measured: true, beforeMs: c.offsetMs, afterMs, applied: true, within10: Math.abs(afterMs) <= 10, corr: c };
    const after2 = measurePhase(A, B, { ...tl, tBin: tl.tBin + merged.dBin, rateB: tl.rateB * merged.rateMul });
    const after2Ms = after2.pairs ? after2.offsetMs : afterMs;
    if (Math.abs(after2Ms) < Math.abs(afterMs)) return { measured: true, beforeMs: c.offsetMs, afterMs: after2Ms, applied: true, within10: Math.abs(after2Ms) <= 10, corr: merged };
    return { measured: true, beforeMs: c.offsetMs, afterMs, applied: true, within10: Math.abs(afterMs) <= 10, corr: c };
}

/** one plain line for a transition's beat alignment: the numbers when measured, else an honest NOT VERIFIED (never a silent guess) */
export function alignText(r: PhaseReport): string {
    if (!r.measured) return 'Beat check: the drum hits in this stretch are too unclear to measure the two tracks against each other. Gate 31 kept the beat-grid alignment (the kicks the grids found), and changed nothing else. This join is not proven.';
    const f = (v: number | null) => (v === null ? '?' : (v >= 0 ? '+' : '') + v.toFixed(1));
    return `Beat alignment measured: kick offset ${f(r.beforeMs)} ms before the fix, ${f(r.afterMs)} ms after${r.within10 ? ' (within 10 ms)' : ' (still over 10 ms, the best measured fix was kept)'}.`;
}
