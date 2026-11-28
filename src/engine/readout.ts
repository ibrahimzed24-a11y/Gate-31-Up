import type { TrackMeta } from './engine';
import { downbeats } from './seamless';
import { genreFactor } from './genre';
import { camelotDistance, mapTrack, PHRASE_BARS, type Candidate } from './position';

export interface Check { label: string; ok: boolean | null; text: string }

const mean = (v: number[]) => (v.length ? v.reduce((a, c) => a + c, 0) / v.length : 0);

/** the checks a DJ would run by eye, computed for one candidate. ok null = could not be measured. Pure: same input, same lines. */
export function checklist(c: Candidate, a: TrackMeta, b: TrackMeta): Check[] {
    const out: Check[] = [];
    const gap = Math.abs(a.bpm - b.bpm) / Math.max(1, a.bpm) * 100;
    out.push({ label: 'Tempo', ok: gap <= 4, text: `${gap.toFixed(1)}% apart` + (gap > 4 ? ', the pitch will shift noticeably' : '') });
    const kd = camelotDistance(a.camelot, b.camelot);
    out.push({ label: 'Key', ok: kd === null ? null : kd <= 1, text: kd === null ? 'unknown' : kd === 0 ? 'same key' : kd === 1 ? 'keys blend' : `${kd} steps apart` });
    const sure = downbeats(a).sure && downbeats(b).sure;
    out.push({ label: 'Bar line', ok: sure, text: sure ? 'measured on both' : 'a guess on one track, listen first' });
    const A = mapTrack(a), B = mapTrack(b);
    if (A && B) {
        const aEnd = mean(A.energy.slice(c.aBar + c.bars - PHRASE_BARS, c.aBar + c.bars)), bStart = mean(B.energy.slice(c.bBar, c.bBar + PHRASE_BARS));
        if (c.kind === 'breakdown-drop' || c.kind === 'cue-cut' || c.kind === 'mashup') out.push({ label: 'Energy', ok: null, text: 'a change of level is the point of this one' });
        else { const j = Math.abs(aEnd - bStart); out.push({ label: 'Energy', ok: j <= 0.3, text: j <= 0.3 ? 'levels match' : 'a big jump between the two' }); }
        const drops = (T: typeof A, bar: number) => T.phrases.slice(Math.floor(bar / PHRASE_BARS), Math.ceil((bar + c.bars) / PHRASE_BARS)).some((p) => p.section === 'drop');
        const both = drops(A, c.aBar) && drops(B, c.bBar) && c.kind !== 'cue-cut' && c.kind !== 'mashup';
        out.push({ label: 'Drops', ok: !both, text: both ? 'two drops overlap' : 'no clash' });
    }
    const g = genreFactor(a.genre, b.genre);
    if (g.note) out.push({ label: 'Genre', ok: g.factor >= 1 ? true : false, text: g.note });
    return out;
}
