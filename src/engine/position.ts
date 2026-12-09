import type { TrackMeta } from './engine';
import { downbeats, shapeFor } from './seamless';
import { genreFactor } from './genre';
import { genreKindFactor } from './genremap';
import { keyAdvice } from './keyrules';
export { shapeFor };
// ---- Transition Position Engine, batch 1: pure analysis + candidate windows + scoring. No audio, no UI.
// Rule: find phrase boundaries first (8-bar phrases on the measured grid), label sections from per-bar energy,
// then build candidate windows only at phrase starts. Nothing here is applied automatically: the caller shows the
// candidates and the DJ picks (or turns AUTO PICK off).
export type Section = 'intro' | 'build' | 'main' | 'drop' | 'breakdown' | 'outro';
export interface Phrase { bar: number; sec: number; level: number; section: Section }
export interface TrackMap { bars: number[]; energy: number[]; mid: number[] | null; phrases: Phrase[]; beatsPerBar: number; sure: boolean; phraseOffset?: number; trackEnergy?: number }
import type { Kind } from './seamless';
export type { Kind };
export interface Candidate {
    kind: Kind; title: string; plugin: string; bars: number; aBar: number; bBar: number; aSec: number; bSec: number;
    score: number; reasons: string[];
}
export const PHRASE_BARS = 8;

/** bar start times: measured downbeats when the grid is confident, else a constant grid from bpm + firstBeat, else null */
export function barStarts(m: TrackMeta): { bars: number[]; sure: boolean } | null {
    const d = downbeats(m); // one shared bar-line finder (seamless.ts), same for Live and Studio
    if (d.measured && d.times.length >= 8) return { bars: d.times, sure: true };
    if (m.bpm > 0 && m.bpmConf >= 0.5 && d.times.length >= 8) return { bars: d.times, sure: false };
    return null;
}

export function mapTrack(m: TrackMeta): TrackMap | null {
    const b = barStarts(m); if (!b) return null;
    // The measured bar lines stop where the percussion stops, so a pad-only outro would never get a phrase and the
    // track would look like it ends in a main section. Carry the grid at the measured spacing to the last audible sample.
    if (b.bars.length > 1 && m.bpm > 0 && m.hi && m.hi.length) {
        let last = 0;
        for (let i = m.hi.length - 1; i >= 0; i--) if (m.hi[i] > 0.001) { last = (i + 1) / 100; break; }
        const spacing = (b.bars[b.bars.length - 1] - b.bars[0]) / (b.bars.length - 1);
        const bars = [...b.bars];
        while (spacing > 0 && bars.length < 2000 && bars[bars.length - 1] + spacing <= last + 0.02) bars.push(bars[bars.length - 1] + spacing);
        b.bars = bars;
    }
    // per-bar level. With 3-band data: kick/bass 50%, mid-range (vocals, leads, chords) 30%, highs 20%, so a breakdown (kick gone) reads as low even when hats continue.
    const bd = m.bands, per = (arr: ArrayLike<number>, i: number, sq: boolean) => { const t = b.bars[i], end = i + 1 < b.bars.length ? b.bars[i + 1] : m.duration; const a = Math.max(0, Math.floor(t * 100)), z = Math.min(arr.length, Math.floor(end * 100)); let sum = 0; for (let k = a; k < z; k++) sum += sq ? arr[k] * arr[k] : arr[k]; return z > a ? sum / (z - a) : 0; };
    const norm = (v: number[]) => { const so = [...v].sort((x, y) => x - y), p90 = so[Math.floor(so.length * 0.9)] || 1; return v.map((e) => Math.min(1, e / (p90 || 1))); };
    const hiE = norm(b.bars.map((_, i) => per(m.hi, i, true)));
    let energy = hiE, lo: number[] | null = null, mid: number[] | null = null, hg: number[] | null = null;
    if (bd && bd.low.length > 100) {
        // Per-band levels are normalised on their own for the kick-drop rules, but the phrase energy that decides
        // intro/build/drop/breakdown/outro is combined FIRST and normalised once: normalising each band separately
        // makes a pad-only breakdown read as loud as a drop, because its mid band is the loudest mid in the track.
        const loRaw = b.bars.map((_, i) => per(bd.low, i, false));
        const midRaw = b.bars.map((_, i) => per(bd.mid, i, false));
        const hgRaw = b.bars.map((_, i) => per(bd.high, i, false));
        const comb = loRaw.map((v, i) => 0.5 * v + 0.3 * midRaw[i] + 0.2 * hgRaw[i]);
        const so = [...comb].sort((x, y) => x - y), p90c = so[Math.floor(so.length * 0.9)] || 1;
        energy = comb.map((v) => Math.min(1, v / (p90c || 1)));
        lo = norm(loRaw); mid = norm(midRaw); hg = norm(hgRaw);
    }
    // Bar-to-bar multi-band novelty for phrase-phase alignment (handles 2/4/6-bar pickup intros without breaking 8-bar-aligned tracks)
    const barNovelty = (bar: number) => {
        if (bar <= 0 || bar >= energy.length) return 0;
        let d = Math.abs(energy[bar] - energy[bar - 1]);
        if (lo && mid && hg) d += 0.5 * Math.abs(lo[bar] - lo[bar - 1]) + 0.35 * Math.abs(mid[bar] - mid[bar - 1]) + 0.25 * Math.abs(hg[bar] - hg[bar - 1]);
        return d;
    };
    const phaseNovelty = (off: number) => {
        let s = 0, c = 0;
        for (let bar = off + PHRASE_BARS; bar < energy.length; bar += PHRASE_BARS) { s += barNovelty(bar); c++; }
        return c ? s / c : 0;
    };
    let phraseOffset = 0;
    const nov0 = phaseNovelty(0);
    if (energy.length >= PHRASE_BARS * 3) {
        let bestOff = 0, bestNov = nov0;
        for (let off = 1; off < PHRASE_BARS; off++) {
            const nv = phaseNovelty(off);
            if (nv > bestNov) { bestNov = nv; bestOff = off; }
        }
        // Only shift off bar 0 when an alternate phrase phase clearly dominates (>1.35x novelty and meaningful jump)
        if (bestOff > 0 && bestNov > Math.max(0.18, nov0 * 1.35)) phraseOffset = bestOff;
    }

    const phrases: Phrase[] = [];
    if (phraseOffset >= 4) {
        const sl0 = energy.slice(0, phraseOffset);
        phrases.push({ bar: 0, sec: b.bars[0], level: sl0.reduce((a, c) => a + c, 0) / sl0.length, section: 'intro' });
    }
    for (let bar = phraseOffset; bar < energy.length; bar += PHRASE_BARS) {
        const sl = energy.slice(bar, bar + PHRASE_BARS); if (sl.length < PHRASE_BARS / 2) break;
        phrases.push({ bar, sec: b.bars[bar], level: sl.reduce((a, c) => a + c, 0) / sl.length, section: 'main' });
    }
    const lowMean = (bar: number, len = PHRASE_BARS) => {
        if (!lo) return null;
        const sl = lo.slice(bar, bar + len);
        return sl.length ? sl.reduce((a, c) => a + c, 0) / sl.length : null;
    };
    const n = phrases.length;
    phrases.forEach((p, i) => {
        const prev = phrases[i - 1], next = phrases[i + 1];
        const lCur = lowMean(p.bar), lPrev = prev ? lowMean(prev.bar) : null;
        const kickDropIn = lCur !== null && lPrev !== null && lCur >= 0.72 && lCur - lPrev >= 0.25;
        // the low band falling relative to the previous phrase is the reliable sign of a kick drop-out; the absolute
        // threshold alone misses it whenever the track's own low-band p90 is low (pad and hats leak into the band)
        const kickDropOut = lCur !== null && lPrev !== null && lPrev >= 0.68 && (lCur <= 0.42 || lCur <= lPrev * 0.7);
        if (i === 0 && p.level < 0.6) p.section = 'intro';
        else if (prev && prev.section === 'drop' && p.level >= 0.85 && p.level >= prev.level - 0.1) p.section = 'drop'; // a drop longer than one phrase stays a drop
        else if (i === n - 1 && p.level < 0.6 && i > 1) p.section = 'outro';
        else if (prev && ((p.level >= 0.8 && p.level - prev.level >= 0.15) || kickDropIn)) p.section = 'drop';
        else if (prev && ((prev.level >= 0.7 && p.level <= 0.6) || kickDropOut)) p.section = 'breakdown';
        else if (next && next.level - p.level >= 0.15 && p.level < 0.8) p.section = 'build';
        else if (i < 2 && p.level < 0.6) p.section = 'intro';
        else if (i >= n - 2 && p.level < 0.6 && prev && prev.level >= p.level) p.section = 'outro';
    });
    const trackEnergy = energy.length ? Math.round((energy.reduce((a, c) => a + c, 0) / energy.length) * 1000) / 1000 : 0;
    return { bars: b.bars, energy, mid, phrases, beatsPerBar: 4, sure: b.sure, phraseOffset, trackEnergy };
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
        const energyFit = kind === 'breakdown-drop' ? clamp01(1 - Math.abs(aStart - 0.45) * 2) * 0.5 + clamp01(bEnd) * 0.5 : kind === 'mashup' ? clamp01(1 - Math.abs(lvl(A, aBar, bars) - lvl(B, bBar, bars)) * 0.8) : kind === 'outro-intro' ? clamp01(1 - Math.abs(aEnd - bStart)) : clamp01(1 - Math.abs(aStart - bStart) * 1.5);
        const gap = Math.abs(a.bpm - b.bpm) / Math.max(1, a.bpm), tempoFit = clamp01(1 - gap * 8);
        const kd = camelotDistance(a.camelot, b.camelot), keyFit = kd === null ? 0.5 : kd === 0 ? 1 : kd === 1 ? 0.92 : kd === 2 ? 0.5 : 0.1;
        const keyClash = kd !== null && kd >= 3 ? 0.55 : kd === 2 ? 0.85 : 1;
        const grid = A.sure && B.sure ? 1 : 0.6;
        // two drops on top of each other clash
        const dropA = A.phrases.slice(Math.floor(aBar / PHRASE_BARS), Math.ceil((aBar + bars) / PHRASE_BARS)).some((p) => p.section === 'drop');
        const dropB = B.phrases.slice(Math.floor(bBar / PHRASE_BARS), Math.ceil((bBar + bars) / PHRASE_BARS) - (kind === 'breakdown-drop' ? 1 : 0)).some((p) => p.section === 'drop');
        const clash = dropA && dropB && kind !== 'cue-cut' && kind !== 'mashup' ? 0.5 : 1;
        // mid-range (vocals, leads) on both sides fights. In a mashup the opposite is wanted: one side carries the mid-range, the other is mostly drums and bass.
        let midF = 1;
        if (A.mid && B.mid) { const mA = lvl({ ...A, energy: A.mid }, aBar, bars), mB = lvl({ ...B, energy: B.mid }, bBar, bars); if (kind === 'mashup') { midF = 0.6 + 0.6 * clamp01(Math.abs(mA - mB) * 2); reasons.push(Math.abs(mA - mB) > 0.15 ? 'one track carries the mids, the other the drums and bass' : 'both tracks carry similar mids'); } else if (mA > 0.7 && mB > 0.7) { midF = 0.8; reasons.push('both are busy in the mid-range'); } }
        const jump = Math.abs(aEnd - bStart) * (kind === 'breakdown-drop' || kind === 'cue-cut' || kind === 'mashup' ? 0 : 1), jumpF = jump > 0.5 ? 0.5 : jump > 0.3 ? 0.75 : 1;
        if (jumpF < 1) reasons.push('big energy jump');
        // beat lock: the Studio starts both tracks exactly on the measured bar line and then plays a steady tempo, so what matters is how far each track's own bar lines drift from a steady grid across the window
        const drift = (m: TrackMeta, T: TrackMap, bar: number) => { const bl = 4 * 60 / (m.bpm || 120); let w = 0; for (let k = 1; k < bars && bar + k < T.bars.length; k++) w = Math.max(w, Math.abs((T.bars[bar + k] - T.bars[bar]) - k * bl)); return w * 1000; };
        const errMs = Math.max(drift(a, A, aBar), drift(b, B, bBar)), alignF = errMs > 60 ? 0.5 : errMs > 25 ? 0.8 : 1;
        const lowDb = !downbeats(a).sure || !downbeats(b).sure;
        if (lowDb) reasons.push('bar line uncertain: the beat may be off by one, listen before using');
        if (alignF < 1) reasons.push(`beats drift up to ${errMs.toFixed(0)} ms inside the window`);
        reasons.push(`tempo gap ${(gap * 100).toFixed(1)}%`, kd === null ? 'key unknown' : kd === 0 ? 'same key' : kd === 1 ? 'keys blend' : `key ${kd} steps apart`);
        if (clash < 1) reasons.push('two drops overlap');
        if (!(A.sure && B.sure)) reasons.push('grid is from BPM only');
        const gf = genreFactor(a.genre, b.genre); if (gf.note) reasons.push(gf.note);
        const gk = genreKindFactor(kind, bars, a.genre); if (gk.note) reasons.push(gk.note);
        // strict key rule while both tracks are estimated to sing in the window (vocal maps; rarely triggers until they are reliable)
        const ka = keyAdvice({ startBeatA: Math.max(0, (A.bars[aBar] - a.firstBeat) * a.bpm / 60), lengthBeats: bars * 4, slideBeats: 0, bInBeat: Math.max(0, (B.bars[bBar] - b.firstBeat) * b.bpm / 60) }, a, b);
        const keyVocal = ka.strict && ka.ok === false ? 0.6 : 1; if (keyVocal < 1) reasons.push(ka.note);
        const score = Math.round(100 * gf.factor * gk.factor * (0.38 * energyFit + 0.22 * tempoFit + 0.2 * keyFit + 0.2 * grid) * clash * keyClash * keyVocal * jumpF * alignF * midF * (lowDb ? 0.9 : 1) * prior);
        out.push({ kind, title, plugin, bars, aBar, bBar, aSec: A.bars[aBar], bSec: B.bars[bBar], score, reasons });
    };
    const pa = A.phrases, pb = B.phrases;
    // 1. outro over intro
    { const o = pa.find((p, i) => p.section === 'outro' && i > 0); const startBar = o ? o.bar : Math.max(0, Math.floor((A.bars.length - 16) / PHRASE_BARS) * PHRASE_BARS); const bars = Math.min(16, A.bars.length - startBar); if (bars >= 8) add('outro-intro', 'Classic outro mix', 'Filter Sweep', bars, startBar, 0, 1, ['A outro over B intro']); }
    // 1b. echo out: same window as the outro mix, but A leaves through the echo instead of a fader
    { const o = pa.find((p, i) => p.section === 'outro' && i > 0); const startBar = o ? o.bar : Math.max(0, Math.floor((A.bars.length - 16) / PHRASE_BARS) * PHRASE_BARS); const bars = Math.min(16, A.bars.length - startBar); if (bars >= 8) add('echo-out', 'Echo out', 'Echo Out', bars, startBar, 0, 0.93, ['A leaves through its echo, B lands on the beat']); }
    // 2. main to main: late in A (its last full phrases, so the DJ does not skip half of A), early in B (its first main phrases, so B still has its whole body to play)
    { const ma = pa.filter((p) => (p.section === 'main' || p.section === 'drop') && p.bar + 16 <= A.bars.length - 8).slice(-3), mb = pb.filter((p) => (p.section === 'main' || p.section === 'drop') && p.bar + 32 <= B.bars.length).slice(0, 3);
      for (const x of ma) for (const y of mb) add('main-main', 'Main to main swap', 'Bass Swap', 16, x.bar, y.bar, 0.96, ['A near its end, B near its start, both in their main part']); }
    // 3. breakdown into drop: B's drop lands as the window ends
    { const bd = [...pa].reverse().find((p) => p.section === 'breakdown' && p.bar + 16 <= A.bars.length); const dr = pb.find((p, i) => p.section === 'drop' && p.bar >= 16); if (bd && dr) add('breakdown-drop', 'Breakdown into drop', 'Reverb Wash', 16, bd.bar, dr.bar - 16, 0.94, ['A breakdown builds, B drop lands at the end']); }
    // 4. cut at an auto hot cue (short window, any phrase-aligned cue of A)
    { const cues = (cuesA || []).map((t) => A.bars.findIndex((s) => Math.abs(s - t) < 0.3 * (60 / a.bpm))).filter((i) => i > 0); const bar = cues.length ? Math.floor(cues[Math.min(1, cues.length - 1)] / PHRASE_BARS) * PHRASE_BARS : pa.filter((p) => p.section === 'drop' || p.section === 'build')[0]?.bar; if (bar !== undefined && bar > 0) add('cue-cut', 'Cut at a cue', 'Echo Out', 8, bar, 0, 0.9, [cues.length ? 'at one of A\'s hot cues' : 'at a section start of A']); }
    // 5. energy swap: any 16-bar boundary where A and B are at about the same level
    { let best: { ab: number; bb: number; d: number } | null = null; for (const p of pa) { if (p.bar < 16 || p.bar + 16 > A.bars.length - 8) continue; for (const q of pb) { if (q.bar + 16 > B.bars.length) continue; const d = Math.abs(p.level - q.level); if (p.section !== 'outro' && q.section !== 'intro' && (!best || d < best.d)) best = { ab: p.bar, bb: q.bar, d }; } } if (best && best.d < 0.12) add('energy-swap', 'Energy swap', 'Bass Swap', 16, best.ab, best.bb, 0.9, ['A and B are at the same energy here']); }
    // 6. mashup: layer the part of A and the part of B that fit best (energy, key, tempo, mid-range split). Any 16-bar window of A from 35% of the track on, any in B up to 65%.
    { const ma = pa.filter((p) => p.bar >= A.bars.length * 0.35 && p.bar + 16 <= A.bars.length && p.section !== 'intro' && p.section !== 'outro'), mb = pb.filter((p) => p.bar <= B.bars.length * 0.65 && p.bar + 16 <= B.bars.length && p.section !== 'intro' && p.section !== 'outro');
      for (const x of ma) for (const y of mb) add('mashup', 'Mashup', 'Bass Swap', 16, x.bar, y.bar, 0.97, ['the best matching parts of both tracks, layered']); }
    // keep only the best window per strategy
    const best = new Map<Kind, Candidate>(); for (const c of out) { const o = best.get(c.kind); if (!o || c.score > o.score) best.set(c.kind, c); }
    return [...best.values()].sort((x, y) => y.score - x.score);
}

/** the Studio transition fields that a candidate sets. Beats are grid beats; alignErrMs is how far the integer-beat grid lands from the measured downbeat (0 for a steady track). */
export function candidateFields(c: Candidate, a: TrackMeta, b: TrackMeta) {
    const beatOf = (m: TrackMeta, sec: number) => Math.max(0, (sec - m.firstBeat) * (m.bpm || 120) / 60); // fractional: lands on the measured bar line, not on the nearest constant-grid beat
    const startBeatA = beatOf(a, c.aSec), bInBeat = beatOf(b, c.bSec), sh = shapeFor(c.kind, c.bars * 4);
    return { startBeatA, lengthBeats: c.bars * 4, slideBeats: 0, bInBeat, curves: sh.curves, bassSwapBeat: sh.bassSwapBeat, kindTitle: c.title, kind: c.kind as string };
}
/** milliseconds between the beat the Studio will use and the measured downbeat, for A and B */
export function alignErrorMs(c: Candidate, a: TrackMeta, b: TrackMeta): { a: number; b: number } {
    const e = (_m: TrackMeta, _s: number) => 0; // starts are fractional beats now: exact on the measured bar line
    return { a: e(a, c.aSec), b: e(b, c.bSec) };
}
