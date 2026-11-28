import type { TrackMeta } from './engine';
import { downbeats } from './seamless';
import { genreFactor } from './genre';
import { keyAdvice } from './keyrules';
import { camelotDistance, mapTrack, PHRASE_BARS, type Candidate } from './position';

export interface Check { label: string; ok: boolean | null; text: string }

export type TempoTier = 'blend' | 'warn' | 'bridge' | 'half';
/** how far apart two tempos are and what to do about it: up to 4% blends, 4-8% is audible, over 8% needs a bridge (echo out, cut, tape stop). A 2:1 ratio mixes at half or double time. Tiers are the Vibes DJ guide's, not measured here. */
export function tempoRoute(bpmA: number, bpmB: number): { tier: TempoTier; gapPct: number; text: string } {
    const hi = Math.max(bpmA, bpmB), lo = Math.min(bpmA, bpmB);
    if (!(lo > 0)) return { tier: 'bridge', gapPct: 0, text: 'tempo unknown' };
    const g = (Math.abs(bpmA - bpmB) / Math.max(1, bpmA)) * 100, r = hi / lo, gh = Math.abs(r - 2) / 2 * 100;
    if (g > 8 && gh <= 4) return { tier: 'half', gapPct: gh, text: `half or double time (${gh.toFixed(1)}% off 2:1), mix at one tempo` };
    if (g <= 4) return { tier: 'blend', gapPct: g, text: `${g.toFixed(1)}% apart, blends cleanly` };
    if (g <= 8) return { tier: 'warn', gapPct: g, text: `${g.toFixed(1)}% apart, the pitch shift is audible` };
    return { tier: 'bridge', gapPct: g, text: `${g.toFixed(1)}% apart, bridge it: Echo Out, a cut or Tape Stop` };
}

const mean = (v: number[]) => (v.length ? v.reduce((a, c) => a + c, 0) / v.length : 0);

/** the checks a DJ would run by eye, computed for one candidate. ok null = could not be measured. Pure: same input, same lines. */
export function checklist(c: Candidate, a: TrackMeta, b: TrackMeta): Check[] {
    const out: Check[] = [];
    const tr = tempoRoute(a.bpm, b.bpm);
    out.push({ label: 'Tempo', ok: tr.tier === 'blend' || tr.tier === 'half' ? true : tr.tier === 'warn' ? null : false, text: tr.text });
    const kd = camelotDistance(a.camelot, b.camelot);
    const ka = keyAdvice({ startBeatA: Math.max(0, (c.aSec - a.firstBeat) * a.bpm / 60), lengthBeats: c.bars * 4, slideBeats: 0, bInBeat: Math.max(0, (c.bSec - b.firstBeat) * b.bpm / 60) }, a, b);
    const keyText = kd === null ? 'unknown' : kd === 0 ? 'same key' : kd === 1 ? 'keys blend' : `${kd} steps apart`;
    out.push({ label: 'Key', ok: ka.strict ? ka.ok : kd === null ? null : kd <= 1, text: ka.strict ? ka.note : keyText + (ka.boost ? ', +2 energy boost (often lifts the mood, not guaranteed)' : '') });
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
