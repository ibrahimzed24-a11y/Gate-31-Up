import { describe, it, expect } from 'vitest';
import { checklist } from '../src/engine/readout';
import type { Candidate } from '../src/engine/position';
const m = (bpm: number, camelot: string) => ({ id: 'x', name: 'x', bpm, camelot, key: 'x', duration: 200, firstBeat: 0, bpmConf: 1, hi: new Float32Array(20000).fill(0.5) }) as never;
const c: Candidate = { kind: 'main-main', title: 't', plugin: 'Bass Swap', bars: 16, aBar: 0, bBar: 0, aSec: 0, bSec: 0, score: 80, reasons: [] };
describe('checklist', () => {
    it('flags a wide tempo gap and a key clash, passes a close pair', () => {
        const bad = checklist(c, m(120, '8A'), m(132, '3B')); const good = checklist(c, m(124, '8A'), m(125, '8B'));
        expect(bad.find((r) => r.label === 'Tempo')?.ok).toBe(false); expect(bad.find((r) => r.label === 'Key')?.ok).toBe(false);
        expect(good.find((r) => r.label === 'Tempo')?.ok).toBe(true); expect(good.find((r) => r.label === 'Key')?.ok).toBe(true);
    });
    it('is deterministic', () => { expect(checklist(c, m(124, '8A'), m(125, '8B'))).toEqual(checklist(c, m(124, '8A'), m(125, '8B'))); });
});
