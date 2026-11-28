// Rule audit: checks a finished set (tracks, Set BPM, transitions) against the coded DJ rules and lists every violation in plain words.
// Run after AUTO SET (and usable on hand-made sets); see src/knowledge/rules.ts and docs/knowledge/DJ-RULES.md.
import type { TrackMeta } from '../engine/engine';
import type { TransitionSpec } from '../engine/studio';
import { blendSpans, bigStretches, MAX_STRETCH_PCT } from '../engine/autoset';
import { inTrusted } from '../analysis/beattrust';

export interface Violation { rule: string; where: string; text: string }
export function auditSet(metas: TrackMeta[], joins: TransitionSpec[], setBpm: number, nameOf: (m: TrackMeta) => string = (m) => m.name): Violation[] {
    const out: Violation[] = [];
    for (const m of metas) {
        if (m.keyConf === undefined) out.push({ rule: 'R2-analysis-first', where: nameOf(m), text: 'key not checked yet' });
        if (!m.grid && !m.gridFailed) out.push({ rule: 'R2-analysis-first', where: nameOf(m), text: 'beat analysis not finished' });
        else if (m.grid && !m.grid.drum_spans) out.push({ rule: 'R1-golden-drums', where: nameOf(m), text: 'drum check not done (older analysis)' });
    }
    for (const x of bigStretches(metas.map((m) => ({ name: nameOf(m), bpm: m.bpm, bpmSure: m.bpmConf >= 0.5 || m.grid !== undefined })), setBpm)) out.push({ rule: 'R6-stretch-limit', where: x.name, text: `stretched ${x.pct.toFixed(0)}% (limit ${MAX_STRETCH_PCT}%)` });
    joins.forEach((j, k) => {
        const a = metas[k], b = metas[k + 1]; if (!a || !b) return;
        const sa = blendSpans(a), sb = blendSpans(b), where = `${nameOf(a)} to ${nameOf(b)}`;
        if (!sa || !sb) { out.push({ rule: 'R1-golden-drums', where, text: 'no beat grid, drums cannot be checked' }); return; }
        const la = j.lengthBeats * 60 / (a.bpm || 120), lb = j.lengthBeats * 60 / (b.bpm || 120);
        const aS = a.firstBeat + j.startBeatA * 60 / (a.bpm || 120), bS = b.firstBeat + Math.max(0, j.bInBeat) * 60 / (b.bpm || 120);
        if (!inTrusted(sa.spans, aS, aS + la)) out.push({ rule: 'R1-golden-drums', where, text: `the blend leaves the drum-backed part of ${nameOf(a)}` });
        if (!inTrusted(sb.spans, bS, bS + lb)) out.push({ rule: 'R1-golden-drums', where, text: `the blend starts outside the drum-backed part of ${nameOf(b)}` });
    });
    return out;
}
