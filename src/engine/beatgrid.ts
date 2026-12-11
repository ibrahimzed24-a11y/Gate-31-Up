// Beatgrid analyzer (Phase 1). Written for Gate 31 from published methods (onset strength, autocorrelation tempo, dynamic-programming beat tracking as described by Ellis 2007).
// No code copied from other analyzers. Pure functions: runs in a Web Worker, never in the audio thread.
export interface BeatEvent { time_seconds: number; source_sample: number; beat_index: number; bar_index: number; beat_in_bar: number; confidence: number; source: 'algorithm' | 'manual' | 'corrected' }
import { drumBackedSpans } from '../analysis/drumlock';
import { repairIfSafe, PulseRepairInfo } from '../analysis/combpulse';
export interface BeatGrid {
    analysis_version: string; duration_seconds: number; sample_rate: number;
    tempo: { global_bpm: number; candidates_bpm: number[]; variable: boolean; /** largest distance (ms) between a detected beat and a perfectly steady grid fitted to the track */ max_drift_ms?: number };
    meter: { numerator: number; denominator: number; downbeat_confidence: number };
    beat_events: BeatEvent[]; tempo_segments: { start_seconds: number; end_seconds: number; start_bpm: number; end_bpm: number; /** share of the window's beats that clear half the track's own typical beat strength (0-1); under 0.5 the window could not support its number */ confidence?: number }[];
    overall_confidence: number; low_confidence_reasons: string[]; user_corrections: unknown[];
    /** seconds where the beats are steady AND real kicks sit on them (the only places a transition may start or end); missing on grids made before beatgrid-v4 */
    drum_spans?: { from: number; to: number }[];
    /** what the pulse repair did (rule R23): applied (untrusted beats inside steady pulse chains were moved onto the pulse) or rejected with the reason */
    pulse_repair?: PulseRepairInfo;
}
export const GRID_VERSION = 'beatgrid-v6'; // v6: pulse repair of untrusted beats when safe; v5: pulse-aligned drum spans (R23); v2: kick-weighted onsets + steadiness drift
const SR = 22050, N = 1024, HOP = 256;
function fft(re: Float64Array, im: Float64Array) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; } }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2; const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
    }
}
function resample(x: Float32Array, from: number): Float32Array {
    const r = from / SR, n = Math.floor(x.length / r), o = new Float32Array(n), w = Math.max(1, Math.round(r));
    for (let i = 0; i < n; i++) { const s = Math.floor(i * r); let a = 0, c = 0; for (let k = 0; k < w && s + k < x.length; k++) { a += x[s + k]; c++; } o[i] = c ? a / c : 0; }
    return o;
}
/** onset strength: positive log-magnitude spectral flux, one value per HOP samples.
 *  Two bands are z-scored separately and added: the full band (about 40 Hz to 3.9 kHz) and a kick band (about 40 to 215 Hz, weighted 1.5x).
 *  Off-beat hats and noise only raise the full band, kicks raise both, so the grid locks onto the kick and not half a beat off. */
/** per-frame extras for the downbeat pick (set by the last onsetStrength call): mid-band flux (claps, snares), kick-band level, full-band flux */
export const aux: { mid: Float32Array; lowLvl: Float32Array; full: Float32Array } = { mid: new Float32Array(0), lowLvl: new Float32Array(0), full: new Float32Array(0) };
export function onsetStrengthWithAux(x: Float32Array): { env: Float32Array; mid: Float32Array; lowLvl: Float32Array; full: Float32Array; kick: Float32Array } {
    const frames = Math.max(0, Math.floor((x.length - N) / HOP)), full = new Float32Array(frames), low = new Float32Array(frames), mid = new Float32Array(frames), lowLvl = new Float32Array(frames);
    const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    const re = new Float64Array(N), im = new Float64Array(N), prev = new Float64Array(N / 2); const lo = 2, hi = 180, kickLo = 4, kickHi = 10;
    for (let f = 0; f < frames; f++) {
        for (let i = 0; i < N; i++) { re[i] = x[f * HOP + i] * win[i]; im[i] = 0; }
        fft(re, im); let flux = 0, kf = 0, mf = 0, ll = 0;
        for (let k = lo; k < hi; k++) { const m = Math.log(1 + 100 * Math.hypot(re[k], im[k]) / N * 8); const d = m - prev[k]; if (d > 0) { flux += d; if (k >= kickLo && k < kickHi) kf += d; if (k >= 28) mf += d; } if (k < 8) ll += m; prev[k] = m; }
        full[f] = flux; low[f] = kf; mid[f] = mf; lowLvl[f] = ll / 6;
    }
    const z = (a: Float32Array) => { let mean = 0; for (const v of a) mean += v; mean /= a.length || 1; let sd = 0; for (const v of a) sd += (v - mean) ** 2; sd = Math.sqrt(sd / (a.length || 1)) || 1; for (let i = 0; i < a.length; i++) a[i] = (a[i] - mean) / sd; };
    aux.mid = mid; aux.lowLvl = lowLvl; aux.full = full.slice();
    z(full); z(low);
    const env = new Float32Array(frames); for (let i = 0; i < frames; i++) env[i] = Math.max(0, full[i] + 1.5 * low[i]);
    let m2 = 0; for (const v of env) m2 += v; m2 /= env.length || 1; let sd2 = 0; for (const v of env) sd2 += (v - m2) ** 2; sd2 = Math.sqrt(sd2 / (env.length || 1)) || 1;
    for (let i = 0; i < env.length; i++) env[i] = Math.max(0, (env[i] - m2) / sd2);
    return { env, mid, lowLvl, full: aux.full, kick: low };
}
export function onsetStrength(x: Float32Array): Float32Array { return onsetStrengthWithAux(x).env; }
const FPS = SR / HOP; let ONSET_LAG = -0.0085; // measured: beats came out 8.5 ms early on synthetic tracks with known beat times
export const _setLag = (v: number) => { ONSET_LAG = v; };
const FAST_OCTAVE_MIN = 0.3;
function tempoCandidates(env: Float32Array): { bpm: number; score: number }[] {
    const minLag = Math.floor(FPS * 60 / 200), maxLag = Math.ceil(FPS * 60 / 60), n = env.length, ac: number[] = [];
    for (let l = 0; l <= 4 * maxLag + 2 && l < n - 1; l++) { let s = 0; for (let i = 0; i + l < n; i++) s += env[i] * env[i + l]; ac.push(s / Math.max(1, n - l)); }
    const out: { bpm: number; score: number }[] = [];
    for (let l = minLag; l <= maxLag; l++) {
        if (!(ac[l] > ac[l - 1] && ac[l] >= ac[l + 1])) continue;
        // parabolic refinement of the peak lag
        const a = ac[l - 1], b = ac[l], c = ac[l + 1], d = a - 2 * b + c, off = d ? 0.5 * (a - c) / d : 0, lag = l + off, bpm = 60 * FPS / lag;
        const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2); // mild preference for 120 BPM, wide so 90-170 are fine
        // comb over the first four multiples of the beat lag: a true beat period repeats at 2x, 3x, 4x; a dotted (3:2) or half-speed pulse does not
        let comb = 0, wsum = 0; for (let k = 1; k <= 4; k++) { const q = lag * k, q0 = Math.floor(q), v = q0 + 1 < ac.length ? ac[q0] * (1 - (q - q0)) + ac[q0 + 1] * (q - q0) : 0; comb += v / k ** 0.5; wsum += 1 / k ** 0.5; }
        out.push({ bpm, score: (comb / wsum) * (0.5 + prior) });
    }
    return out.sort((p, q) => q.score - p.score);
}
// fine tempo: the autocorrelation peak is only good to a fraction of a frame (11.6 ms), which skews the whole beat grid. Search +-1.5% around it for the beat period whose comb of beats lands on the most onset energy.
function refineBpm(env: Float32Array, bpm: number, kick?: Float32Array): { bpm: number; phase: number } {
    const n = env.length, p0 = 60 * FPS / bpm; let best = bpm, bph = 0, bv = -1;
    const at = (a: Float32Array, t: number) => { const i = Math.floor(t), f = t - i; return a[i] * (1 - f) + a[i + 1] * f; };
    for (let r = -0.015; r <= 0.0150001; r += 0.0002) {
        const q = p0 * (1 + r); let top = 0, tph = 0, ktop = 0, kph = 0, kAtBest = 0;
        for (let ph = 0; ph < q; ph += 0.5) {
            let e = 0, k = 0;
            for (let t = ph; t < n - 1; t += q) { e += at(env, t); if (kick) k += at(kick, t); }
            if (e > top) { top = e; tph = ph; kAtBest = k; }
            if (k > ktop) { ktop = k; kph = ph; }
        }
        if (top > bv) { bv = top; best = 60 * FPS / q; bph = kick && ktop > 1.15 * kAtBest ? kph : tph; }
    }
    return { bpm: best, phase: bph };
}
function track(env: Float32Array, bpm: number): { beats: number[]; strength: number[] } {
    const period = 60 * FPS / bpm, n = env.length, tight = 100, C = new Float64Array(n), from = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
        let best = 0, bj = -1; const j0 = Math.max(0, Math.floor(i - 2 * period)), j1 = Math.floor(i - period / 2);
        for (let j = j0; j <= j1; j++) { const v = C[j] - tight * Math.log((i - j) / period) ** 2; if (bj < 0 || v > best) { best = v; bj = j; } }
        C[i] = env[i] + (bj >= 0 ? Math.max(best, 0) : 0); from[i] = bj >= 0 && best > 0 ? bj : -1;
    }
    let end = n - 1, bv = -1; for (let i = Math.max(0, n - Math.ceil(period)); i < n; i++) if (C[i] > bv) { bv = C[i]; end = i; }
    const idx: number[] = []; for (let i = end; i >= 0; i = from[i]) { idx.push(i); if (from[i] < 0) break; } idx.reverse();
    // pull each beat to the local onset peak (within 15% of a beat) for time accuracy
    const w = Math.max(1, Math.round(period * 0.15)), beats: number[] = [], strength: number[] = [];
    for (const i of idx) { let bi = i, bv2 = -1; for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) if (env[k] > bv2) { bv2 = env[k]; bi = k; } beats.push(bi); strength.push(bv2); }
    return { beats, strength };
}
/** Tempo per 16-beat window, and how much of that window the beats can actually support.
 *  A beat's confidence is its onset strength relative to the loudest beat in the same track, so a fixed number means
 *  nothing across tracks: the floor here is half the track's 75th-percentile beat confidence, i.e. "about as strong as
 *  this track's usual beat". A window where fewer than half its beats clear that floor (a sparse intro, a breakdown, a
 *  fade) cannot give a tempo, but the beat tracker still prints beats there and the plain 16-beat ratio would read a
 *  confident number off nothing. Such a window is widened to 32, 48 then 64 beats until half its beats clear the floor,
 *  and what it still cannot support is reported with its confidence so nothing downstream prints it as measured.
 *  A window that clears the floor on its first 16 beats is bit-for-bit the old number: 60 * 16 / (t[s+16] - t[s]). */
export function tempoSegments(times: number[], conf: number[], share = 0.5, widest = 64): NonNullable<BeatGrid['tempo_segments']> {
    const sorted = [...conf].sort((a, b) => a - b), ref = sorted.length ? sorted[Math.floor(sorted.length * 0.75)] : 1;
    const floor = ref > 0 ? 0.5 * ref : 0.5;
    const out: NonNullable<BeatGrid['tempo_segments']> = [];
    for (let s = 0; s + 8 < times.length; s += 16) {
        let len = 16, e = Math.min(times.length - 1, s + len), c = 0;
        for (;;) {
            let hit = 0; for (let i = s; i < e; i++) if ((conf[i] ?? 1) >= floor) hit++;
            c = e > s ? hit / (e - s) : 0;
            if (c >= share || len >= widest || s + len >= times.length - 1) break;
            len *= 2; e = Math.min(times.length - 1, s + len);
        }
        const b = 60 * (e - s) / (times[e] - times[s]);
        out.push({ start_seconds: times[s], end_seconds: times[e], start_bpm: Math.round(b * 10) / 10, end_bpm: Math.round(b * 10) / 10, confidence: Math.round(c * 100) / 100 });
    }
    return out;
}
export function analyseBeatgrid(input: Float32Array, sampleRate: number): BeatGrid {
    const dur = input.length / sampleRate, x = resample(input, sampleRate), { env, mid: localMid, lowLvl: localLowLvl, full: localFull, kick: localKick } = onsetStrengthWithAux(x);
    const grid: BeatGrid = { analysis_version: GRID_VERSION, duration_seconds: dur, sample_rate: sampleRate, tempo: { global_bpm: 0, candidates_bpm: [], variable: false }, meter: { numerator: 4, denominator: 4, downbeat_confidence: 0 }, beat_events: [], tempo_segments: [], overall_confidence: 0, low_confidence_reasons: [], user_corrections: [] };
    if (env.length < FPS * 8) { grid.low_confidence_reasons.push('track too short or too quiet to find a tempo'); return grid; }
    const cands = tempoCandidates(env); if (!cands.length) { grid.low_confidence_reasons.push('no clear repeating pulse found'); return grid; }
    let top = cands[0];
    // octave check: a pulse that looks like 60-79 BPM is usually the 2x tempo at half level (e.g. kick on every second beat). The slower one stays in the candidate list.
    if (top.bpm < 80) { const d = cands.find((c) => Math.abs(c.bpm / (top.bpm * 2) - 1) < 0.04 && c.score >= 0.3 * top.score); if (d) top = d; }
    // octave check, fast side: a pulse of 82-92 BPM whose double (164-184) is also a strong pulse is usually fast dance music felt at the double (drum and bass); the slower one stays in the candidate list
    if (top.bpm >= 82 && top.bpm <= 92) { const d = cands.find((c) => Math.abs(c.bpm / (top.bpm * 2) - 1) < 0.04 && c.score >= FAST_OCTAVE_MIN * top.score); if (d) top = d; }
    const alts = new Set<number>(); [top.bpm, top.bpm / 2, top.bpm * 2, ...cands.slice(1, 4).map((c) => c.bpm)].forEach((b) => { if (b >= 60 && b <= 200) alts.add(Math.round(b * 10) / 10); });
    grid.tempo.candidates_bpm = [...alts];
    let rf = refineBpm(env, top.bpm, localKick); let rb = rf.bpm;
    // half-time check: if the kick sits on every second beat only, the pulse we locked onto is the double.
    // The kick band is used, not the full envelope, so off-beat hats and bass do not count as kicks.
    { const q = 60 * FPS / rb, at = (t: number) => { const i = Math.floor(t), f = t - i; return (localKick[i] ?? 0) * (1 - f) + (localKick[i + 1] ?? 0) * f; };
        let e0 = 0, n0 = 0, e1 = 0, n1 = 0;
        for (let t = rf.phase, b = 0; t < localKick.length - 1; t += q, b++) { const v = at(t); if (b % 2 === 0) { e0 += v; n0++; } else { e1 += v; n1++; } }
        const m0 = e0 / (n0 || 1), m1 = e1 / (n1 || 1);
        if (rb / 2 >= 60 && m0 > 0 && m1 < 0.62 * m0) { const h = refineBpm(env, rb / 2, localKick); if (Math.abs(h.bpm / (rb / 2) - 1) < 0.03) rf = h; rb = h.bpm; } }
    let { beats, strength } = track(env, rb);
    // steady check: lay a constant grid at the comb-fitted tempo and see how many grid beats sit on a real onset peak. A steady track (most machine-made dance music) then gets one straight grid, which cannot drift; a track that does not fit keeps the tracker's beats.
    let beatsF0: number[] | null = null;
    // slide fix: the comb tempo is only exact to about 0.01 BPM, which is a few frames over a long track. Fit a line through how far the strong onsets sit from the grid (by beat number) and fold it into the tempo and phase. Applied only when the line is clearly there (many hits, small slope) and cuts the spread.
    { const q0 = 60 * FPS / rb, nn0 = env.length, t25 = [...env].sort((a, b) => b - a)[Math.floor(nn0 * 0.02)] || 1; const xs: number[] = [], ys: number[] = []; let i0 = 0;
        for (let t = rf.phase; t < nn0 - 3; t += q0, i0++) { const c = Math.round(t); let bi = c, bv = -1; for (let k = Math.max(1, c - 2); k <= Math.min(nn0 - 2, c + 2); k++) if (env[k] > bv) { bv = env[k]; bi = k; } if (bv >= 0.3 * t25) { xs.push(i0); ys.push(bi - t); } }
        if (xs.length >= 64) { const m = xs.length; let sx0 = 0, sy0 = 0, sxx0 = 0, sxy0 = 0; for (let i = 0; i < m; i++) { sx0 += xs[i]; sy0 += ys[i]; sxx0 += xs[i] * xs[i]; sxy0 += xs[i] * ys[i]; } const b1 = (m * sxy0 - sx0 * sy0) / (m * sxx0 - sx0 * sx0), a1 = (sy0 - b1 * sx0) / m;
            const sp = (f: (i: number) => number) => { const r = xs.map((x2, i) => Math.abs(ys[i] - f(x2))).sort((u, v) => u - v); return r[Math.floor(r.length * 0.9)]; };
            if (Math.abs(b1 * 60 * FPS / q0 / q0) < 0.05 * 60 * FPS / q0 / 10 && sp((x2) => a1 + b1 * x2) < 0.85 * sp(() => 0)) { rf.phase += a1; rb = 60 * FPS / (q0 + b1); } } }
    { const sres: (number | null)[] = [], q = 60 * FPS / rb, nn = env.length, top25 = [...env].sort((a, b) => b - a)[Math.floor(nn * 0.02)] || 1, grid: number[] = [], res: number[] = []; let hit = 0, tot = 0;
        for (let t = rf.phase; t < nn - 3; t += q) { const c = Math.round(t); let bi = c, bv3 = -1; for (let k = Math.max(1, c - 2); k <= Math.min(nn - 2, c + 2); k++) if (env[k] > bv3) { bv3 = env[k]; bi = k; } tot++; const isHit = bv3 >= 0.3 * top25; if (isHit) { hit++; res.push(Math.abs(bi - t)); } sres.push(isHit ? bi - t : null); grid.push(t); }
        res.sort((a, b) => a - b);
        const r97 = res.length ? res[Math.floor(res.length * 0.97)] : 99;
        // windowed check: in every stretch of 16 beats where the kick is present (8+ hits), the grid must sit within 1.5 frames of the onsets. Breakdowns without drums are ignored, so a track that rests for a while is still steady; a track whose tempo wanders fails because its drum windows slide off the grid.
        const envMean = env.reduce((a, b) => a + b, 0) / Math.max(1, nn); let offGrid = 0; const wm: number[] = []; for (let w0 = 0; w0 + 16 <= sres.length; w0 += 8) { const r = sres.slice(w0, w0 + 16).filter((v): v is number => v !== null).sort((a, b) => a - b); if (r.length >= 8) wm.push(r[Math.floor(r.length / 2)]); else { // few hits: fine if the music is quiet there (a break), a miss if there is drum energy that the grid does not hit
                const a0 = Math.floor(grid[w0]), a1 = Math.min(nn - 1, Math.floor(grid[Math.min(grid.length - 1, w0 + 15)])); let e = 0; for (let k = a0; k <= a1; k++) e += env[k]; if (a1 > a0 && e / (a1 - a0 + 1) >= 0.5 * envMean) offGrid++; } }
        // the window medians must stay put: a wandering tempo makes them slide away from the grid
        
        const pr = (v: number[], f: number) => { const o = [...v].sort((a, b) => a - b); return o[Math.min(o.length - 1, Math.floor(o.length * f))]; };
        const windowSteady = wm.length >= 4 && offGrid <= 0.25 * (wm.length + offGrid) && pr(wm, 0.85) - pr(wm, 0.15) <= 1.5;
        if (tot >= 16 && ((hit / tot >= 0.6 && r97 <= 2) || windowSteady)) { // trim the grid to the span between its first and last onset hits
            const first = grid.findIndex((t) => { const c = Math.round(t); return Math.max(env[c - 1] ?? 0, env[c] ?? 0, env[c + 1] ?? 0) >= 0.3 * top25; });
            let last = grid.length - 1; while (last > first && !(Math.max(env[Math.round(grid[last]) - 1] ?? 0, env[Math.round(grid[last])] ?? 0, env[Math.round(grid[last]) + 1] ?? 0) >= 0.3 * top25)) last--;
            const g = grid.slice(Math.max(0, first), last + 1); if (g.length >= 8) { beatsF0 = g; beats = g.map((t) => Math.round(t)); strength = beats.map((i) => Math.max(env[i - 1] ?? 0, env[i] ?? 0, env[i + 1] ?? 0)); }
        } } if (beats.length < 8) { grid.low_confidence_reasons.push('too few beats found'); return grid; }
    // sub-frame beat positions: parabolic peak of the onset curve around each beat (integer frames are 11.6 ms, which skews a fitted tempo by tenths of a BPM)
    const beatsF = beatsF0 ?? beats.map((i) => { const a = env[i - 1], b = env[i], c = env[i + 1]; if (i < 1 || i >= env.length - 1 || !(b >= a && b >= c)) return i; const d = a - 2 * b + c; return d < 0 ? i + Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : i; });
    const ints = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b), med = ints[Math.floor(ints.length / 2)];
    // global tempo: least-squares slope of beat time against beat number (more exact than the median frame interval)
    let sx = 0, sy = 0, sxx = 0, sxy = 0; const nb = beats.length; beatsF.forEach((b, i) => { sx += i; sy += b; sxx += i * i; sxy += i * b; }); const slope = (nb * sxy - sx * sy) / (nb * sxx - sx * sx);
    // the comb-fitted tempo is steadier than a slope through tracker beats that can wander by a few frames
    const slopeBpm = 60 * FPS / (Number.isFinite(slope) && slope > 0 ? slope : med), gbpm = Math.abs(slopeBpm / rb - 1) < 0.01 ? rb : slopeBpm; grid.tempo.global_bpm = Math.round(gbpm * 100) / 100;
    // downbeat: score each bar phase (0-3) with three cues, each z-scored over the beats. (1) backbeat: claps and snares sit on beats 2 and 4, so the beat before them is the 1.
    // (2) low-band level: bass and kick are strongest on the 1 and change at the bar line. (3) full-band accents (crashes, chord hits) on the 1.
    // Plain onset strength alone cannot tell the phases apart on a four-on-the-floor kick (every beat the same), which is why it is not used by itself.
    const at = (a: Float32Array, i: number) => { let m = 0; for (let k = Math.max(0, i - 1); k <= Math.min(a.length - 1, i + 1); k++) if (a[k] > m) m = a[k]; return m; };
    const cue = (a: Float32Array) => { const v = beats.map((i) => at(a, i)), mu = v.reduce((p, c) => p + c, 0) / (v.length || 1); let sd = 0; for (const q of v) sd += (q - mu) ** 2; sd = Math.sqrt(sd / (v.length || 1)) || 1; return v.map((q) => (q - mu) / sd); };
    const cm = cue(localMid), cl = cue(localLowLvl), cf = cue(localFull);
    // On a track with no snare or clap the mid-band cue is the kick's own click, so it peaks on the downbeat and
    // would be read as a backbeat one beat late. When the mid cue follows the kick band through the bar it is not
    // backbeat evidence at all, and the bar phase is decided by the kick level and the accents alone.
    const phaseMeans = (v: number[]) => { const sum = [0, 0, 0, 0], cnt = [0, 0, 0, 0]; for (let i = 0; i < v.length; i++) { const r = i % 4; sum[r] += v[i]; cnt[r]++; } return sum.map((x, i) => x / (cnt[i] || 1)); };
    const corr = (a: number[], b: number[]) => { const ma = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length; let ab = 0, aa = 0, bb = 0; for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; } return aa && bb ? ab / Math.sqrt(aa * bb) : 0; };
    const midIsKick = corr(phaseMeans(cm), phaseMeans(cl)) > 0.5;
    const phaseScore = (ph: number) => { let back = 0, low = 0, acc = 0, nb = 0; for (let i = 0; i < beats.length; i++) { const r = ((i - ph) % 4 + 4) % 4; const sg = r === 0 ? 1 : -1 / 3; low += sg * cl[i]; acc += sg * cf[i]; back += (r === 1 || r === 3 ? 1 : r === 0 ? -1 : 0) * 0.5 * cm[i]; nb++; } return ((midIsKick ? 0 : 1.0) * back + 0.8 * low + 0.6 * acc) / (nb || 1); };
    const sc = [0, 1, 2, 3].map(phaseScore), order = [0, 1, 2, 3].sort((a, b) => sc[b] - sc[a]); const phase = order[0];
    grid.meter.downbeat_confidence = Math.round(Math.max(0, Math.min(1, (sc[order[0]] - sc[order[1]]) / 0.25)) * 100) / 100;
    const smax = Math.max(...strength) || 1, tms = beatsF.map((b) => (b * HOP + N / 2) / SR - ONSET_LAG); // frame centre in seconds
    grid.beat_events = tms.map((t, i) => { const bi = i - phase; return { time_seconds: Math.round(t * 1000) / 1000, source_sample: Math.round(t * sampleRate), beat_index: i, bar_index: Math.floor(bi / 4), beat_in_bar: ((bi % 4) + 4) % 4 + 1, confidence: Math.round(Math.min(1, strength[i] / smax) * 100) / 100, source: 'algorithm' as const }; });
    // tempo segments from windows of 16 beats, widened where the beats in the window are not on real onsets
    grid.tempo_segments = tempoSegments(tms, grid.beat_events.map((q) => q.confidence)); const bp = grid.tempo_segments.map((q) => q.start_bpm); // steadiness: fit a straight line (beat number -> time), drop stray beats (tracker artefacts at the edges), refit, and report how far the rest sit from the line
    const fitLine = (pts: number[][]) => { let a = 0, b = 0, c = 0, d = 0; for (const [i, t] of pts) { a += i; b += t; c += i * i; d += i * t; } const m = pts.length, sl = (m * d - a * b) / (m * c - a * a); return { sl, ic: (b - sl * a) / m }; };
    let pts = beatsF.map((b, i) => [i, b]); let ln = fitLine(pts);
    const per = slope; pts = pts.filter(([i, b]) => Math.abs(b - (ln.ic + ln.sl * i)) < 0.25 * per); ln = fitLine(pts);
    pts = pts.filter(([i, b]) => Math.abs(b - (ln.ic + ln.sl * i)) < 0.25 * per); ln = fitLine(pts);
    const res = pts.map(([i, b]) => Math.abs(b - (ln.ic + ln.sl * i)) * HOP / SR * 1000).sort((p, q) => p - q);
    const drift = res.length ? res[Math.floor(res.length * 0.97)] : 0;
        grid.tempo.max_drift_ms = Math.round(drift);
    grid.tempo.variable = (bp.length > 1 && (Math.max(...bp) - Math.min(...bp)) / gbpm > 0.05) || drift > 30;
    // confidence: regular spacing, beats on real onsets, and a clear winner among tempo candidates
    const dev = ints.map((v) => Math.abs(v - med) / med), reg = 1 - Math.min(1, dev.reduce((a, b) => a + b, 0) / dev.length * 8);
    const onset = strength.reduce((a, b) => a + (b > 0.5 ? 1 : 0), 0) / strength.length;
    const second = cands.find((c) => Math.abs(c.bpm / top.bpm - 1) > 0.08 && Math.abs(c.bpm / top.bpm - 2) > 0.1 && Math.abs(c.bpm / top.bpm - 0.5) > 0.05); const margin = second ? Math.min(1, 1 - second.score / top.score) : 1;
    grid.overall_confidence = Math.round((0.4 * reg + 0.35 * onset + 0.25 * margin) * 100) / 100;
    if (reg < 0.6) grid.low_confidence_reasons.push('beat spacing is uneven'); if (onset < 0.6) grid.low_confidence_reasons.push('weak transients at many beats'); if (margin < 0.3) grid.low_confidence_reasons.push('competing tempo candidates');
    if (grid.tempo.variable) grid.low_confidence_reasons.push(`tempo not steady: the beats drift up to ${grid.tempo.max_drift_ms} ms from a constant tempo, so a fixed grid will not stay on the beat`); if (grid.meter.downbeat_confidence < 0.3) grid.low_confidence_reasons.push('bar start (beat 1) is ambiguous');
    if (!beatsF0) try { const rp = repairIfSafe(input, sampleRate, grid.beat_events); grid.pulse_repair = rp.info; if (rp.info.status === 'applied') grid.beat_events = rp.beats.map((b) => b === undefined ? b : { ...b, source_sample: Math.round(b.time_seconds * sampleRate) }); } catch { /* repair is optional */ }
    try { grid.drum_spans = drumBackedSpans(input, sampleRate, grid.beat_events); } catch { /* no drum spans: transitions fall back to the trusted beats only */ }
    return grid;
}
