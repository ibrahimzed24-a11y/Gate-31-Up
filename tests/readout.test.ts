import { describe, it, expect } from 'vitest';
import { checklist, tempoRoute } from '../src/engine/readout';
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

describe('tempoRoute', () => {
    it('tiers: blend, warn, bridge, half-time', () => {
        expect(tempoRoute(124, 126).tier).toBe('blend'); expect(tempoRoute(120, 126).tier).toBe('warn');
        expect(tempoRoute(120, 138).tier).toBe('bridge'); expect(tempoRoute(70, 140).tier).toBe('half'); expect(tempoRoute(174, 87).tier).toBe('half');
        expect(tempoRoute(0, 120).tier).toBe('bridge');
    });
});
describe('key line under vocals', () => {
    const mv = (bpm: number, camelot: string) => ({ ...(m(bpm, camelot) as object), vocal: { present: true, confidence: 0.5, regions: [[0, 190]] } }) as never;
    it('is strict only when both vocal maps overlap the window, and says why', () => {
        const bad = checklist(c, mv(120, '8A'), mv(120, '8B')).find((r) => r.label === 'Key')!;
        expect(bad.ok).toBe(false); expect(bad.text).toContain('vocals overlap');
        const good = checklist(c, mv(120, '8A'), mv(120, '9A')).find((r) => r.label === 'Key')!; expect(good.ok).toBe(true);
        const plain = checklist(c, m(120, '8A'), m(120, '8B')).find((r) => r.label === 'Key')!; expect(plain.ok).toBe(true); // no vocals: the normal rule
    });
    it('notes a +2 energy boost', () => { expect(checklist(c, m(124, '8A'), m(124, '10A')).find((r) => r.label === 'Key')!.text).toContain('+2 energy boost'); });
});
