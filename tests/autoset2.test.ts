import { describe, it, expect } from 'vitest';
import { analysisGate, openerChoices, bigStretches, plainOnDrums, blendSpans, pairTransition } from '../src/engine/autoset';
import { defaultSpec } from '../src/engine/studio';
const meta = (id: string, bpm: number, spans?: { from: number; to: number }[], dur = 300): any => ({ id, name: id, duration: dur, bpm, firstBeat: 0.1, bpmConf: 1, keyConf: 0.9, key: 'A', camelot: '8A', bands: undefined, hi: new Float32Array(1), grid: spans ? { analysis_version: 'beatgrid-v4', duration_seconds: dur, sample_rate: 44100, tempo: { global_bpm: bpm, candidates_bpm: [bpm], variable: false, max_drift_ms: 2 }, beat_events: [], tempo_segments: [], meter: { numerator: 4, denominator: 4, downbeat_confidence: 0 }, overall_confidence: 0.9, low_confidence_reasons: [], user_corrections: [], drum_spans: spans } : undefined });
describe('AUTO SET tempo and drum rule', () => {
    it('an outlier tempo cannot open the set (SYNTHETIC numbers like the 5-track case)', () => {
        const t = [142, 127, 123, 124, 126].map((b) => ({ bpm: b, bpmSure: true })); const ok = openerChoices(t); expect(ok).not.toContain(0); expect(ok.length).toBe(4);
    });
    it('big stretches are listed above 8%', () => {
        const r = bigStretches([{ name: 'a', bpm: 142 }, { name: 'b', bpm: 124 }, { name: 'c', bpm: 127 }], 124); expect(r.map((x) => x.name)).toEqual(['a']); expect(Math.round(r[0].pct)).toBe(13);
    });
    it('plain crossfade is placed inside drum spans of both tracks', () => {
        const a = meta('a', 120, [{ from: 10, to: 100 }, { from: 200, to: 260 }]), b = meta('b', 120, [{ from: 30, to: 90 }]);
        const sp = plainOnDrums(a, b, { ...defaultSpec(a, b), lengthBeats: 16 }); expect(sp).not.toBeNull();
        const aS = 0.1 + sp!.startBeatA * 0.5, bS = 0.1 + sp!.bInBeat * 0.5; expect(aS).toBeGreaterThanOrEqual(200); expect(aS + 8).toBeLessThanOrEqual(260.01); expect(bS).toBeGreaterThanOrEqual(30); expect(bS + 8).toBeLessThanOrEqual(90.01);
    });
    it('no shared drum spot: says so instead of pretending', () => {
        const a = meta('a', 120, [{ from: 10, to: 14 }]), b = meta('b', 120, [{ from: 30, to: 90 }]);
        const r = pairTransition(a, b, 120); expect(r.onDrums).toBe(false); expect(r.what).toContain('NOT on drums');
    });
    it('a grid without a drum check is reported as beat check only', () => {
        const a = meta('a', 120, [{ from: 0, to: 100 }]); delete a.grid.drum_spans; a.grid.beat_events = []; expect(blendSpans(a)!.drums).toBe(false);
    });
});
import { auditSet } from '../src/knowledge/audit';
describe('rule audit', () => {
    it('flags a blend outside the drum spans and a missing key (SYNTHETIC)', () => {
        const a = meta('a', 120, [{ from: 10, to: 100 }]), b = meta('b', 120, [{ from: 30, to: 90 }]); b.keyConf = undefined;
        const good = plainOnDrums(a, b, { ...defaultSpec(a, b), lengthBeats: 16 }); expect(good).not.toBeNull();
        const v0 = auditSet([a, b], [good!], 120).map((x) => x.rule); expect(v0).toEqual(['R2-analysis-first']);
        const bad = { ...good!, startBeatA: 0 }; const v1 = auditSet([a, b], [bad], 120); expect(v1.some((x) => x.rule === 'R1-golden-drums')).toBe(true);
    });
});
import { trust as trustOf } from '../src/engine/autoset';
describe('beats not sure when the pulse repair was refused (R23)', () => {
    it('SYNTHETIC: rejected repair means beatsSure false, applied or missing means true', () => {
        const m = meta('x', 124, [{ from: 0, to: 100 }]);
        expect(trustOf(m).beatsSure).toBe(true);
        m.grid.pulse_repair = { status: 'rejected', reason: 'x', windows: 10, agree: 0.5, replaced: 0 }; expect(trustOf(m).beatsSure).toBe(false);
        m.grid.pulse_repair = { status: 'applied', reason: 'x', windows: 90, agree: 1, replaced: 5 }; expect(trustOf(m).beatsSure).toBe(true);
    });
});

describe('AUTO SET gate: what blocks it and what it can run without', () => {
    const grid = { drum_spans: [[0, 4]] };
    it('blocks on a track whose beat analysis has not finished', () => {
        expect(analysisGate([{ keyConf: 0.9 }, { keyConf: 0.9, grid }])).toEqual({ pendingBeats: 1, noKey: 0 });
    });
    it('does not block on a grid that was tried and failed', () => {
        expect(analysisGate([{ keyConf: 0.9, gridFailed: true }, { keyConf: 0.9, grid }])).toEqual({ pendingBeats: 0, noKey: 0 });
    });
    it('blocks on a grid whose drum check is still out', () => {
        expect(analysisGate([{ keyConf: 0.9, grid: {} }])).toEqual({ pendingBeats: 1, noKey: 0 });
    });
    it('does not block on a track with no detected key, and counts it', () => {
        expect(analysisGate([{ gridFailed: true }, { keyConf: 0.9, grid }])).toEqual({ pendingBeats: 0, noKey: 1 });
    });
    it('counts a key of 0 as a key that was checked and rejected, not as missing', () => {
        expect(analysisGate([{ keyConf: 0, gridFailed: true }])).toEqual({ pendingBeats: 0, noKey: 0 });
    });
});
