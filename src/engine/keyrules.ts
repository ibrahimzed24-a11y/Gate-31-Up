import { vocalOutActive, type TrackGrid } from './vocalout';
// Key rules for a blend (research item 8). Pure functions on Camelot codes ("8A"). Advice only: the planner / UI decides what to do with it.
const parse = (c: string) => { const m = /^(\d{1,2})([AB])$/i.exec(c || ''); return m ? { n: +m[1], l: m[2].toUpperCase() } : null; };
const ring = (a: number, b: number) => { const d = Math.abs(a - b) % 12; return Math.min(d, 12 - d); };
/** Strict rule while two vocals/melodies overlap: the same code, or one step on the wheel with the SAME letter. A relative major/minor (8A to 8B) is fine for a plain blend but not under a vocal. null = a key is unknown. */
export function keyOkUnderVocal(a: string, b: string): boolean | null { const pa = parse(a), pb = parse(b); if (!pa || !pb) return null; return pa.l === pb.l && ring(pa.n, pb.n) <= 1; }
/** Energy boost: B sits two steps up the wheel from A, same letter (8A to 10A). Mixed In Key says it often lifts the mood; it is not a guarantee. */
export function isEnergyBoost(a: string, b: string): boolean { const pa = parse(a), pb = parse(b); return !!pa && !!pb && pa.l === pb.l && (pb.n - pa.n + 12) % 12 === 2; }
/** the Camelot code a +2 boost from this key lands on, or null */
export function boostKey(a: string): string | null { const p = parse(a); return p ? ((p.n + 1) % 12 + 1) + p.l : null; }
export interface KeyAdvice { strict: boolean; ok: boolean | null; boost: boolean; note: string }
/** Which key rule applies to this blend: strict when both tracks are estimated to sing at the same time in it (vocalOutActive says 'both vocals'), else the normal one. */
export function keyAdvice(spec: { startBeatA: number; lengthBeats: number; slideBeats: number; bInBeat: number }, a: TrackGrid & { camelot: string }, b: TrackGrid & { camelot: string }): KeyAdvice {
    const v = vocalOutActive({ ...spec, vocalOut: 'auto' }, a, b), strict = v.active && v.reason === 'both vocals', okV = keyOkUnderVocal(a.camelot, b.camelot), boost = isEnergyBoost(a.camelot, b.camelot);
    if (okV === null) return { strict, ok: null, boost, note: 'key unknown' };
    return { strict, ok: strict ? okV : true, boost, note: strict ? (okV ? 'vocals overlap and the keys are close enough' : 'vocals overlap and the keys are not the same code or a one-step neighbour: shorten the blend or pick another track') : 'no overlapping vocals (estimate): normal key rule' };
}
