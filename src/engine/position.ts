import type { TrackMeta } from './engine';
import type { TransitionCurves } from './studio';
import { linearBeats, flatBeats } from './studio';
// ---- Transition Position Engine, batch 1: pure analysis + candidate windows + scoring. No audio, no UI.
// Rule: find phrase boundaries first (8-bar phrases on the measured grid), label sections from per-bar energy,
// then build candidate windows only at phrase starts. Nothing here is applied automatically: the caller shows the
// candidates and the DJ picks (or turns AUTO PICK off).
export type Section = 'intro' | 'build' | 'main' | 'drop' | 'breakdown' | 'outro';
export interface Phrase { bar: number; sec: number; level: number; section: Section }
export interface TrackMap { bars: number[]; energy: number[]; phrases: Phrase[]; beatsPerBar: number; sure: boolean }
export type Kind = 'outro-intro' | 'main-main' | 'breakdown-drop' | 'cue-cut' | 'energy-swap';
export interface Candidate {
    kind: Kind; title: string; plugin: string; bars: number; aBar: number; bBar: number; aSec: number; bSec: number;
    score: number; reasons: string[];
}
export const PHRASE_BARS = 8;

/** bar start times: measured downbeats when the grid is confident, else a constant grid from bpm + firstBeat, else null */
export function barStarts(m: TrackMeta): { bars: number[]; sure: boolean } | null {
    const g = m.grid;
    if (g && g.overall_confidence >= 0.6) {
        const s = g.beat_events.filter((b) => b.beat_in_bar === 1).map((b) => b.time_seconds);
        if (s.length >= 8) return { bars: s, sure: true };
    }
    if (m.bpm > 0 && m.bpmConf >= 0.5) {
        const bl = 4 * 60 / m.bpm, s: number[] = []; for (let t = m.firstBeat; t < m.duration - 0.5; t += bl) s.push(t);
        if (s.length >= 8) return { bars: s, sure: false };
    }
    return null;
}

export function mapTrack(m: TrackMeta): TrackMap | null {
    const b = barStarts(m); if (!b) return null;
    const E = b.bars.map((t, i) => { const end = i + 1 < b.bars.length ? b.bars[i + 1] : m.duration; const a = Math.max(0, Math.floor(t * 100)), z = Math.min(m.hi.length, Math.floor(end * 100)); let s = 0; for (let k = a; k < z; k++) s += m.hi[k] * m.hi[k]; return z > a ? Math.sqrt(s / (z - a)) : 0; });
    const sorted = [...E].sort((x, y) => x - y), p90 = sorted[Math.floor(sorted.length * 0.9)] || 1;
    const energy = E.map((e) => Math.min(1, e / (p90 || 1)));
    const phrases: Phrase[] = [];
    for (let bar = 0; bar < energy.length; bar += PHRASE_BARS) {
        const sl = energy.slice(bar, bar + PHRASE_BARS); if (sl.length < PHRASE_BARS / 2) break;
        phrases.push({ bar, sec: b.bars[bar], level: sl.reduce((a, c) => a + c, 0) / sl.length, section: 'main' });
    }
    const n = phrases.length;
    phrases.forEach((p, i) => {
        const prev = phrases[i - 1], next = phrases[i + 1];
        if (i === 0 && p.level < 0.6) p.section = 'intro';
        else if (i === n - 1 && p.level < 0.6 && i > 1) p.section = 'outro';
        else if (prev && p.level >= 0.8 && p.level - prev.level >= 0.15) p.section = 'drop';
        else if (prev && prev.level >= 0.7 && p.level <= 0.6) p.section = 'breakdown';
        else if (next && next.level - p.level >= 0.15 && p.level < 0.8) p.section = 'build';
        else if (i < 2 && p.level < 0.6) p.section = 'intro';
        else if (i >= n - 2 && p.level < 0.6 && prev && prev.level >= p.level) p.section = 'outro';
    });
    return { bars: b.bars, energy, phrases, beatsPerBar: 4, sure: b.sure };
}

/** harmonic distance on the Camelot wheel: 0 same, 1 neighbour or relative key, larger = worse; null when a key is unknown */
export function camelotDistance(a: string, b: string): number | null {
    const pa = /^(\d{1,2})([AB])$/i.exec(a || ''), pb = /^(\d{1,2})([AB])$/i.exec(b || ''); if (!pa || !pb) return null;
    const na = +pa[1], nb = +pb[1], la = pa[2].toUpperCase(), lb = pb[2].toUpperCase();
    const ring = Math.min(Math.abs(na - nb), 12 - Math.abs(na - nb));
    return la === lb ? ring : ring === 0 ? 1 : ring + 1;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const lvl = (t: TrackMap, bar: number, len = PHRASE_BARS) => { const s = t.energy.slice(bar, bar + len); return s.length ? s.reduce((a, c) => a + c, 0) / s.length : 0; };

/** Build and score candidate windows for A -> B. Sorted best first. Empty when either track has no trusted bar grid. */
export function candidatesFor(a: TrackMeta, b: TrackMeta, cuesA?: number[]): Candidate[] {
    const A = mapTrack(a), B = mapTrack(b); if (!A || !B) return [];
    const out: Candidate[] = [];
    const add = (kind: Kind, title: string, plugin: string, bars: number, aBar: number, bBar: number, prior: number, why: string[]) => {
        if (aBar < 0 || bBar < 0 || aBar + bars > A.bars.length || bBar + bars > B.bars.length + 0) { if (!(kind === 'outro-intro' && aBar >= 0 && bBar >= 0 && bBar + bars <= B.bars.length)) return; }
        const reasons = [...why];
        const aEnd = lvl(A, aBar + bars - PHRASE_BARS), bStart = lvl(B, bBar, PHRASE_BARS), aStart = lvl(A, aBar), bEnd = lvl(B, bBar + bars - PHRASE_BARS);
        const energyFit = kind === 'breakdown-drop' ? clamp01(1 - Math.abs(aStart - 0.45) * 2) * 0.5 + clamp01(bEnd) * 0.5 : kind === 'outro-intro' ? clamp01(1 - Math.abs(aEnd - bStart)) : clamp01(1 - Math.abs(aStart - bStart) * 1.5);
        const gap = Math.abs(a.bpm - b.bpm) / Math.max(1, a.bpm), tempoFit = clamp01(1 - gap * 8);
        const kd = camelotDistance(a.camelot, b.camelot), keyFit = kd === null ? 0.5 : kd === 0 ? 1 : kd === 1 ? 0.92 : kd === 2 ? 0.5 : 0.1;
        const keyClash = kd !== null && kd >= 3 ? 0.55 : kd === 2 ? 0.85 : 1;
        const grid = A.sure && B.sure ? 1 : 0.6;
        // two drops on top of each other clash
        const dropA = A.phrases.slice(Math.floor(aBar / PHRASE_BARS), Math.ceil((aBar + bars) / PHRASE_BARS)).some((p) => p.section === 'drop');
        const dropB = B.phrases.slice(Math.floor(bBar / PHRASE_BARS), Math.ceil((bBar + bars) / PHRASE_BARS) - (kind === 'breakdown-drop' ? 1 : 0)).some((p) => p.section === 'drop');
        const clash = dropA && dropB && kind !== 'cue-cut' ? 0.5 : 1;
        const jump = Math.abs(aEnd - bStart) * (kind === 'breakdown-drop' || kind === 'cue-cut' ? 0 : 1), jumpF = jump > 0.5 ? 0.5 : jump > 0.3 ? 0.75 : 1;
        if (jumpF < 1) reasons.push('big energy jump');
        const ae = (m: TrackMeta, sec: number) => { const n = Math.round((sec - m.firstBeat) * (m.bpm || 120) / 60); return Math.abs(m.firstBeat + n * 60 / (m.bpm || 120) - sec) * 1000; };
        const errMs = Math.max(ae(a, A.bars[aBar]), ae(b, B.bars[bBar])), alignF = errMs > 60 ? 0.5 : errMs > 25 ? 0.8 : 1;
        if (alignF < 1) reasons.push(`beats drift ${errMs.toFixed(0)} ms from the grid`);
        reasons.push(`tempo gap ${(gap * 100).toFixed(1)}%`, kd === null ? 'key unknown' : kd === 0 ? 'same key' : kd === 1 ? 'keys blend' : `key ${kd} steps apart`);
        if (clash < 1) reasons.push('two drops overlap');
        if (!(A.sure && B.sure)) reasons.push('grid is from BPM only');
        const score = Math.round(100 * (0.38 * energyFit + 0.22 * tempoFit + 0.2 * keyFit + 0.2 * grid) * clash * keyClash * jumpF * alignF * prior);
        out.push({ kind, title, plugin, bars, aBar, bBar, aSec: A.bars[aBar], bSec: B.bars[bBar], score, reasons });
    };
    const pa = A.phrases, pb = B.phrases;
    // 1. outro over intro
    { const o = pa.find((p, i) => p.section === 'outro' && i > 0); const startBar = o ? o.bar : Math.max(0, Math.floor((A.bars.length - 16) / PHRASE_BARS) * PHRASE_BARS); const bars = Math.min(16, A.bars.length - startBar); if (bars >= 8) add('outro-intro', 'Classic outro mix', 'Filter Sweep', bars, startBar, 0, 1, ['A outro over B intro']); }
    // 2. main to main at a phrase start
    { const ma = pa.filter((p, i) => (p.section === 'main' || p.section === 'drop') && i + 2 <= pa.length - 1); const mb = pb.find((p) => p.section === 'main' || p.section === 'drop'); if (ma.length && mb) { const p = ma[Math.floor(ma.length / 2)]; add('main-main', 'Main to main swap', 'Bass Swap', 16, p.bar, mb.bar, 0.96, ['both tracks in their main part']); } }
    // 3. breakdown into drop: B's drop lands as the window ends
    { const bd = pa.find((p) => p.section === 'breakdown'); const dr = pb.find((p, i) => p.section === 'drop' && p.bar >= 16); if (bd && dr) add('breakdown-drop', 'Breakdown into drop', 'Reverb Wash', 16, bd.bar, dr.bar - 16, 0.94, ['A breakdown builds, B drop lands at the end']); }
    // 4. cut at an auto hot cue (short window, any phrase-aligned cue of A)
    { const cues = (cuesA || []).map((t) => A.bars.findIndex((s) => Math.abs(s - t) < 0.3 * (60 / a.bpm))).filter((i) => i > 0); const bar = cues.length ? Math.floor(cues[Math.min(1, cues.length - 1)] / PHRASE_BARS) * PHRASE_BARS : pa.filter((p) => p.section === 'drop' || p.section === 'build')[0]?.bar; if (bar !== undefined && bar > 0) add('cue-cut', 'Cut at a cue', 'Echo Out', 8, bar, 0, 0.9, [cues.length ? 'at one of A\'s hot cues' : 'at a section start of A']); }
    // 5. energy swap: any 16-bar boundary where A and B are at about the same level
    { let best: { ab: number; bb: number; d: number } | null = null; for (const p of pa) { if (p.bar < 16 || p.bar + 16 > A.bars.length - 8) continue; for (const q of pb) { if (q.bar + 16 > B.bars.length) continue; const d = Math.abs(p.level - q.level); if (p.section !== 'outro' && q.section !== 'intro' && (!best || d < best.d)) best = { ab: p.bar, bb: q.bar, d }; } } if (best && best.d < 0.12) add('energy-swap', 'Energy swap', 'Bass Swap', 16, best.ab, best.bb, 0.9, ['A and B are at the same energy here']); }
    return out.sort((x, y) => y.score - x.score);
}

/** Curves and bass hand-off for a strategy. Rules (the seamless-mix concept, implemented, not advised):
 *  - volume crossfade is smooth (smoothstep, equal-power in the engine), shaped so it is exactly half-way at the bass swap beat;
 *  - mids and highs follow that crossfade, so hats, synths and vocals blend gradually;
 *  - the low band (kick + bass) does NOT blend: it hands off in one step on a bar line (bassSwapBeat), lifted by the crossfade compensation,
 *    so only one kick and one bassline are at full level at any moment and the bass level stays constant through the window. */
export function shapeFor(kind: Kind, lengthBeats: number): { curves: TransitionCurves; bassSwapBeat: number } {
    const L = Math.max(4, Math.round(lengthBeats));
    const swapBeat = kind === 'breakdown-drop' ? Math.max(4, L - 4) : Math.round(L / 2 / 4) * 4;
    const k = Math.log(0.5) / Math.log(swapBeat / L); // t^k = 0.5 at the swap beat
    const x = Array.from({ length: L + 1 }, (_, i) => { const u = Math.pow(i / L, k); return { beat: i, v: u * u * (3 - 2 * u) }; });
    void linearBeats;
    return { curves: { xfade: x, eqLow: x.map((p) => ({ ...p })), eqMid: x.map((p) => ({ ...p })), eqHigh: x.map((p) => ({ ...p })), filter: flatBeats(L, 0) }, bassSwapBeat: swapBeat };
}

/** the Studio transition fields that a candidate sets. Beats are grid beats; alignErrMs is how far the integer-beat grid lands from the measured downbeat (0 for a steady track). */
export function candidateFields(c: Candidate, a: TrackMeta, b: TrackMeta) {
    const beatOf = (m: TrackMeta, sec: number) => Math.max(0, Math.round((sec - m.firstBeat) * (m.bpm || 120) / 60));
    const startBeatA = beatOf(a, c.aSec), bInBeat = beatOf(b, c.bSec), sh = shapeFor(c.kind, c.bars * 4);
    return { startBeatA, lengthBeats: c.bars * 4, slideBeats: 0, bInBeat, curves: sh.curves, bassSwapBeat: sh.bassSwapBeat };
}
/** milliseconds between the beat the Studio will use and the measured downbeat, for A and B */
export function alignErrorMs(c: Candidate, a: TrackMeta, b: TrackMeta): { a: number; b: number } {
    const e = (m: TrackMeta, sec: number) => { const n = Math.round((sec - m.firstBeat) * (m.bpm || 120) / 60); return Math.abs(m.firstBeat + n * 60 / (m.bpm || 120) - sec) * 1000; };
    return { a: e(a, c.aSec), b: e(b, c.bSec) };
}
