import { describe, it, expect } from 'vitest';
import { planSync } from '../../src/engine/mix/sync';
import { buildAnalysisObject } from '../../src/engine/core/analysisobject';

// P4: a refusal sentence must read once, not repeat itself ("no beat grid (no beat grid yet)")
describe('refusal wording', () => {
    it('a track with no grid is refused with one clean sentence naming the track', () => {
        const m = { id: 'x', name: 'Sine', duration: 100, bpm: 120 } as never;
        const o = buildAnalysisObject(m, 44100);
        const r = planSync(o, o) as { ok: false; reason: string };
        expect(r.ok).toBe(false);
        expect(r.reason).toBe('track A: no beat grid yet');
        expect((r.reason.match(/no beat grid/gi) || []).length).toBe(1);
    });
});
