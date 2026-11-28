import type { TrackMeta } from './engine';
import { mapTrack } from './position';
// Intro / outro markers drive the blend length (research item 10). Pure analysis on TrackMeta (peaks at 100/s and the phrase map), no audio.
// Markers: first and last sound above -60 dBFS (as Mixxx does), intro end = first phrase that is neither 'intro' nor 'build', outro start = start of the final run of 'breakdown'/'outro' phrases that ends in an outro.
export const SOUND_FLOOR = 0.001; // -60 dBFS
export function soundBounds(m: TrackMeta): { first: number; last: number } | null {
    const hi = m.hi; if (!hi || !hi.length) return null; let a = -1, z = -1;
    for (let i = 0; i < hi.length; i++) if (hi[i] > SOUND_FLOOR) { if (a < 0) a = i; z = i; }
    return a < 0 ? null : { first: a / 100, last: (z + 1) / 100 };
}
export interface SectionMarks { first: number; last: number; introEndBar: number | null; outroStartBar: number | null; bars: number[] }
export function sectionMarks(m: TrackMeta): SectionMarks | null {
    const sb = soundBounds(m), mp = mapTrack(m); if (!sb || !mp) return null;
    const ph = mp.phrases; let ie: number | null = null, os: number | null = null;
    const k = ph.findIndex((p) => p.section !== 'intro' && p.section !== 'build'); if (k > 0) ie = ph[k].bar;
    let j = ph.length; while (j > 0 && (ph[j - 1].section === 'outro' || ph[j - 1].section === 'breakdown')) j--; if (j < ph.length && ph[ph.length - 1].section === 'outro') os = ph[j].bar; // trailing run of low-energy phrases that ends in an outro
    return { first: sb.first, last: sb.last, introEndBar: ie, outroStartBar: os, bars: mp.bars };
}
export interface SectionBlend { startBeatA: number; bInBeat: number; lengthBeats: number; bars: number; note: string }
/** Line up the end of A's outro (last sound) with the end of B's intro and size the blend from the shorter of the two, snapped down to 4, 8, 16 or 32 bars. null when a marker is missing or there is less than 4 bars to blend. */
export function sectionBlend(a: TrackMeta, b: TrackMeta): SectionBlend | null {
    const A = sectionMarks(a), B = sectionMarks(b); if (!A || !B || A.outroStartBar === null || B.introEndBar === null) return null;
    const barOfA = (t: number) => { let i = 0; while (i + 1 < A.bars.length && A.bars[i + 1] <= t + 0.05) i++; return i; };
    const aEnd = barOfA(A.last), bFirst = (() => { let i = 0; while (i < B.bars.length - 1 && B.bars[i] < B.first - 0.05) i++; return i; })();
    const availA = aEnd - A.outroStartBar, availB = B.introEndBar - bFirst, avail = Math.min(availA, availB);
    const bars = ([32, 16, 8, 4] as const).find((x) => x <= avail); if (!bars) return null;
    const aBar = aEnd - bars, bBar = B.introEndBar - bars;
    const beatOf = (mm: TrackMeta, sec: number) => Math.max(0, (sec - mm.firstBeat) * (mm.bpm || 120) / 60);
    return { startBeatA: beatOf(a, A.bars[aBar]), bInBeat: beatOf(b, B.bars[bBar]), lengthBeats: bars * 4, bars, note: `A's outro (${availA} bars) and B's intro (${availB} bars) end together: ${bars}-bar blend` };
}
