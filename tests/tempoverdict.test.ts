import { describe, it, expect } from 'vitest';
import { tempoVerdict } from '../src/analysis/tempoverdict';
const g = (bpm: number, conf: number, drift = 6) => ({ overall_confidence: conf, tempo: { global_bpm: bpm, variable: drift > 40, max_drift_ms: drift } });
describe('tempoVerdict', () => {
    it('sure when both methods agree and the grid is confident', () => { const v = tempoVerdict({ bpm: 128, bpmConf: 1, grid: g(128, 0.92) }); expect(v.label).toBe('sure'); expect(v.bpm).toBe(128); });
    it('not sure when the methods disagree (1.2% apart, as on a wobbling track), and the beat-tracking value wins', () => { const v = tempoVerdict({ bpm: 125.5, bpmConf: 1, grid: g(124.01, 0.88, 116) }); expect(v.label).toBe('not sure'); expect(v.bpm).toBe(124.01); expect(v.reasons.join(' ')).toMatch(/differ/); expect(v.confidence).toBeLessThan(0.6); });
    it('flags a possible half or double outside the usual range instead of claiming sure', () => { const v = tempoVerdict({ bpm: 87.5, bpmConf: 1, grid: g(87.5, 0.96) }); expect(v.label).toBe('check'); expect(v.octaveRisk).toBe(true); expect(v.reasons.join(' ')).toMatch(/half or double/); });
    it('says only one method has run when the grid is missing', () => { expect(tempoVerdict({ bpm: 124, bpmConf: 0.9 }).label).toBe('check'); expect(tempoVerdict({ bpm: 124, bpmConf: 0.2 }).label).toBe('not sure'); });
    it('reports drift as a reason', () => { expect(tempoVerdict({ bpm: 124, bpmConf: 1, grid: g(124, 0.9, 90) }).reasons.join(' ')).toMatch(/90 ms/); });
});
