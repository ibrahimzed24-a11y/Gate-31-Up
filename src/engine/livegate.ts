// The gate between the planner and the Live transition runner.
// A pair the 64-bar planner refuses cannot be armed: the refusal sentence is the planner's
// own, never a second copy of the rule. Missing analysis is a refusal with its own sentence,
// so a deck that was restored without audio can never look like an accepted pair.
import { planMix64FromAudio } from './mix/plan';
import type { AnalysisObject } from './core/analysisobject';
import { camelotDistance, candidatesFor, type Candidate } from './position';
import type { TrackMeta } from './engine';

export type GateResult = { ok: true } | { ok: false; reason: string };

/** Harmonic protection, measured on the Camelot wheel. 0 is the same key, 1 is a fifth away or the relative
 *  major/minor (every DJ mixes these without thinking), 2 is two fifths away and still shares enough of the
 *  scale to sit together. From 3 the two keys fight over the same register, and 6 is the tritone, the one
 *  interval that sounds wrong in any key. The live path refuses from 3 rather than letting the DJ find out
 *  in the room; it is a refusal, not a warning, because a key clash cannot be fixed by a fader. */
export const KEY_VETO_DISTANCE = 3;

/** the key relationship in words a DJ would use, not a bare number */
function keyRelation(d: number, a: string, b: string): string {
    if (d >= 6) return `${a} and ${b} are a tritone apart (opposite each other on the wheel)`;
    return `${a} and ${b} are ${d} steps apart on the Camelot wheel, with no shared tonic`;
}
export type Planner = (a: AnalysisObject, b: AnalysisObject, xA: Float32Array, xB: Float32Array) => { ok: boolean; reason?: string };

/** Refuse when the planner would. `planner` is injectable so the gate can be tested without audio. */
export function plannerGate(
    a: AnalysisObject | null, b: AnalysisObject | null,
    xA: Float32Array | null, xB: Float32Array | null,
    planner: Planner = planMix64FromAudio as unknown as Planner,
): GateResult {
    if (!a || !b) return { ok: false, reason: 'The planner needs both tracks analysed, and one of these decks has no analysis yet. Import or re-analyse the track first.' };
    if (!xA || !xB) return { ok: false, reason: 'The planner needs the audio of both tracks, and one of these decks was restored without it. Load the file again.' };
    const ka = a.key?.value?.camelot, kb = b.key?.value?.camelot;
    if (ka && kb) {
        const d = camelotDistance(ka, kb);
        if (d !== null && d >= KEY_VETO_DISTANCE) return { ok: false, reason: `Harmonic protection: deck A is ${ka} and deck B is ${kb}, ${keyRelation(d, ka, kb)}. Mixed on top of each other the two keys fight; the pair is refused rather than warned about.` };
    }
    const r = planner(a, b, xA, xB);
    if (r && r.ok) return { ok: true };
    return { ok: false, reason: (r && r.reason) || 'The planner refused this pair without saying why. That is a bug: report it rather than mixing it.' };
}

/** Arm only when the gate allows it. Returns '' when armed, otherwise the sentence to show. */
export function armThroughGate(gate: () => GateResult, arm: () => string): string {
    const g = gate();
    if (!g.ok) return g.reason;
    return arm();
}

export type LivePick = { ok: true; cand: Candidate; why: string } | { ok: false; reason: string };
/** The Live start comes from the Position Engine, not from the next bar line: the earliest phrase-aligned window that
 *  still lies ahead of deck A's playhead. When there is none the answer is a refusal in words, never a quiet fall back to
 *  "next bar", which would mix at an arbitrary place in the music. */
export function pickLiveCandidate(a: TrackMeta, b: TrackMeta, posSec: number, leadSec = 1.5, cuesA?: number[]): LivePick {
    const all = candidatesFor(a, b, cuesA);
    if (!all.length) return { ok: false, reason: 'No phrase-aligned mixing window can be planned for this pair: both tracks need a trusted bar grid. Fix the grid in the editor, or mix by hand.' };
    const ahead = all.filter((c) => c.aSec >= posSec + leadSec);
    if (!ahead.length) return { ok: false, reason: `Every phrase-aligned mixing window found for this pair starts before deck A's playhead (${posSec.toFixed(0)} s). Seek deck A earlier, or load a different pair.` };
    // Earliest window ahead, not the best-scored one: a person pressing Start on a live mix expects the blend soon, and the
    // planner gate has already refused the pairs it will not mix. Equal start times go to the higher score.
    const c = [...ahead].sort((x, y) => x.aSec - y.aSec || y.score - x.score)[0];
    const later = ahead.length > 1 ? ` (the best-scored window ahead starts at ${[...ahead].sort((x, y) => y.score - x.score)[0].aSec.toFixed(0)} s, too far off for a live start)` : '';
    return { ok: true, cand: c, why: `${c.title}, ${c.bars} bars from ${c.aSec.toFixed(0)} s on deck A (bar ${c.aBar + 1}, a phrase start), the earliest window ahead of the playhead, score ${c.score}${later}: ${c.reasons.join(', ')}.` };
}
