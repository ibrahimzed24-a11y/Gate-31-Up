// The gate between the planner and the Live transition runner.
// A pair the 64-bar planner refuses cannot be armed: the refusal sentence is the planner's
// own, never a second copy of the rule. Missing analysis is a refusal with its own sentence,
// so a deck that was restored without audio can never look like an accepted pair.
import { planMix64FromAudio } from './mix/plan';
import type { AnalysisObject } from './core/analysisobject';

export type GateResult = { ok: true } | { ok: false; reason: string };
export type Planner = (a: AnalysisObject, b: AnalysisObject, xA: Float32Array, xB: Float32Array) => { ok: boolean; reason?: string };

/** Refuse when the planner would. `planner` is injectable so the gate can be tested without audio. */
export function plannerGate(
    a: AnalysisObject | null, b: AnalysisObject | null,
    xA: Float32Array | null, xB: Float32Array | null,
    planner: Planner = planMix64FromAudio as unknown as Planner,
): GateResult {
    if (!a || !b) return { ok: false, reason: 'The planner needs both tracks analysed, and one of these decks has no analysis yet. Import or re-analyse the track first.' };
    if (!xA || !xB) return { ok: false, reason: 'The planner needs the audio of both tracks, and one of these decks was restored without it. Load the file again.' };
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
