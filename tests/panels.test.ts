import { describe, it, expect } from 'vitest';
import { genreView, gridView, cuesFromMeta, cueRow, convertSamples, latencyView, snapshotFromContext, planView } from '../src/components/panels/model';
import { buildAnalysisObject } from '../src/engine/core/analysisobject';
import { defaultSpec } from '../src/engine/studio';
const meta = (id: string, over: any = {}): any => ({ id, name: id, bpm: 120, firstBeat: 0.1, duration: 300, key: 'A minor', camelot: '8A', bpmConf: 1, hi: new Float32Array(100 * 300).fill(0.5), ...over });
describe('panels', () => {
    it('missing analysis says so and invents nothing', () => {
        const o = buildAnalysisObject(meta('a'), 48000);
        const g = genreView(o); expect(g.primary).toBeNull(); expect(g.note).toMatch(/not available/);
        const gr = gridView(o); expect(gr.status).toBe('unavailable');
    });
    it('genre from a tag: primary, no secondary invented', () => {
        const o = buildAnalysisObject(meta('a', { genre: { name: 'Techno', source: 'tag', confidence: 1 } }), 48000), g = genreView(o);
        expect(g.primary).toBe('Techno'); expect(g.secondary).toMatch(/not available/); expect(g.note).toMatch(/file tag/);
    });
    it('cues are integer samples, keep the beat and bar, and convert exactly between rates', () => {
        const c = cuesFromMeta(meta('a', { hotcues: { 0: 0.1 + 64 * 0.5, 1: null, 2: 10 } }), 44100);
        expect(c).toHaveLength(2); expect(c[0].samplePosition).toBe(Math.round(10 * 44100)); expect(Number.isInteger(c[1].samplePosition)).toBe(true);
        const d = c.find((x) => x.cueId === 'hot_0')!; expect(d.beatPosition).toBe(64); expect(d.barPosition).toBe(17);
        expect(convertSamples(44100, 44100, 48000)).toBe(48000); expect(convertSamples(4823040, 48000, 44100)).toBe(Math.round(4823040 * 44100 / 48000));
        expect(cueRow(d, 48000)).toMatch(/at 48000 Hz/);
    });
    it('latency arithmetic matches LatencyModel: measured replaces the estimate, offset always added', () => {
        const base = snapshotFromContext({ sampleRate: 48000, baseLatency: 0.005, outputLatency: 0.02 }, 'Speakers', 3);
        const v = latencyView({ ...base, processingMs: 4 }); expect(v.compensationMs).toBeCloseTo(25 + 4 + 3); expect(v.status).toMatch(/not calibrated/);
        const m = latencyView({ ...base, processingMs: 4, measuredEndToEndMs: 40 }); expect(m.compensationMs).toBeCloseTo(43); expect(m.status).toMatch(/measured/);
        expect(v.rows.find((r) => r[0] === 'Underruns')![1]).toMatch(/not counted/);
    });
    it('plan lists every spec field and a weak or missing confidence is shown as such', () => {
        const a = meta('a'), b = meta('b'), s = defaultSpec(a, b), p = planView(s, buildAnalysisObject(a), buildAnalysisObject(b));
        const keys = p.fields.map((f) => f[0]);
        for (const k of ['From deck', 'To deck', 'Start cue', 'Target phrase', 'Duration', 'Type', 'EQ and filter strategy', 'Bass swap', 'Confidence', 'Why']) expect(keys).toContain(k);
        expect(p.fields.find((f) => f[0] === 'Duration')![1]).toMatch(/64 bars/); expect(p.confidence).toBeNull();
    });
});
import { mixPlanView } from '../src/components/panels/model';
describe('mix plan view', () => {
    it('shows every mix-engine v4 plan field; unscored parts say so', () => {
        const v = mixPlanView({ sync: { startBarA: 90, startBarB: 1, bpmA: 124, bpmB: 126, rateB: 0.9841, maxBeatErrorMs: 3.2, meanBeatErrorMs: 1.1, windowOnDrumsA: true, windowOnDrumsB: null }, order: ['high', 'mid', 'low'], predictedWorstDipDb: null, warnings: ['key clash'],
            compat: { key: { score: 0.4, confidence: 0.8, why: 'keys differ' }, energy: { score: null, confidence: null, why: 'no energy' }, score: 0.4 }, confidence: 0.82, bassSwap: { beat: 190, bar: 48.5, sampleA: 123456 }, explanation: ['64 bars'] }, 'A', 'B');
        const k = Object.fromEntries(v.fields);
        expect(k['Window on drums']).toBe('A: yes, B: unknown'); expect(k['Energy']).toMatch(/not scored/); expect(k['Predicted worst level dip']).toMatch(/not predicted/); expect(k['Confidence']).toMatch(/82%/); expect(v.warnings).toEqual(['key clash']);
    });
});
