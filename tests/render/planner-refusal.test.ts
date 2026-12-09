import { describe, it, expect } from 'vitest';
import type { AnalysisObject } from '../../src/engine/core/analysisobject';
import { planMix64FromAudio } from '../../src/engine/mix/plan';

// The sentence the AUTO MIX row shows comes from a rendered measurement, not a model: planMix64FromAudio
// renders the six leaving orders over the candidate windows and refuses on the smallest real dip. This
// fixture pins that behaviour and prints the number, so a change in the dip is visible, not silent.
const SR = 8000;
function track(bpm: number, first: number, parts: { kick?: boolean; pad?: boolean; hat?: boolean }, seedOff = 0) {
    const n = SR * 190, x = new Float32Array(n), bl = 60 / bpm; let seed = 12345 + seedOff;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };
    const beats: number[] = []; for (let t = first; t < n / SR - 1; t += bl) beats.push(Math.round(t * SR));
    for (const s0 of beats) {
        if (parts.kick) for (let i = 0; i < 0.18 * SR; i++) if (s0 + i < n) x[s0 + i] += 0.6 * Math.exp(-i / (0.05 * SR)) * Math.sin(2 * Math.PI * 60 * i / SR);
        if (parts.hat) { const h = s0 + Math.round(bl * SR / 2); for (let i = 0; i < 0.03 * SR; i++) if (h + i < n) x[h + i] += 0.2 * rnd() * Math.exp(-i / (0.01 * SR)); }
    }
    if (parts.pad) for (let i = 0; i < n; i++) x[i] += 0.15 * Math.sin(2 * Math.PI * 800 * i / SR);
    const dur = n / SR;
    const o: AnalysisObject = { version: 't', trackId: 't', name: 't', durationSec: dur, sampleRate: SR,
        tempo: { value: { bpm, variable: false, candidates: [bpm], segments: [] }, confidence: 0.95 },
        beatgrid: { value: { beatsSamples: beats, downbeatSamples: beats.filter((_, i) => i % 4 === 0), beatsPerBar: 4, driftMs: null }, confidence: 0.95 },
        key: { value: null, confidence: null }, energy: { value: null, confidence: null }, structure: { value: null, confidence: null }, genre: { value: null, confidence: null },
        mixRegions: { value: { drumSpansSec: [{ from: 0, to: dur }] }, confidence: 0.95 }, notes: [] };
    return { x, o };
}

describe('the planner refusal is a rendered measurement (SYNTHETIC fixtures)', () => {
    const full = (bpm: number, first: number, seed = 0) => track(bpm, first, { kick: true, pad: true, hat: true }, seed);

    it('accepts a pair where B carries every band', () => {
        const A = full(128, 0.5), B = full(124, 0.7, 7);
        const r = planMix64FromAudio(A.o, B.o, A.x, B.x);
        expect(r.ok).toBe(true);
    });

    it('refuses a pair whose best rendered order still dips more than 3 dB, and says the measured number', () => {
        const A = full(128, 0.5), B = track(124, 0.7, { kick: true }, 7);   // B has no pad and no hats, and sits low
        B.x = B.x.map((v) => v * 0.15);
        const r = planMix64FromAudio(A.o, B.o, A.x, B.x);
        expect(r.ok).toBe(false);
        if (!r.ok) {
            console.log(`[REAL-OUTPUT, SYNTHETIC audio] planner refusal: ${r.reason}`);
            expect(r.reason).toMatch(/still dips -?\d+\.\d dB in the rendered output \(limit 3 dB\)/);
            const dip = Number((r.reason.match(/dips (-?\d+\.\d) dB/) ?? [])[1]);
            expect(dip).toBeLessThan(-3);
            expect(r.reason).toMatch(/track B lacks/);
        }
    });
});
