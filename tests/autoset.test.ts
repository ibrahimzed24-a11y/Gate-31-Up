import { describe, it, expect } from 'vitest';
import { orderSet, setBpmFromFirst, pairCost, pairReason, targetEnergy, type AsTrack } from '../src/engine/autoset';

const T = (id: string, bpm: number, camelot: string, level: number): AsTrack => ({ id, bpm, camelot, bpmConf: 0.9, level });
describe('autoset ordering', () => {
    it('keeps 0, 1 and 2 tracks as they are', () => {
        expect(orderSet([])).toEqual([]); expect(orderSet([T('a', 120, '8A', 1)])).toEqual([0]);
        expect(orderSet([T('a', 120, '8A', 1), T('b', 125, '9A', 2)]).sort()).toEqual([0, 1]);
    });
    it('returns every track exactly once and chains close tempos together', () => {
        const tr = [T('a', 128, '8A', .5), T('b', 90, '3B', .4), T('c', 129, '9A', .7), T('d', 91, '4B', .6), T('e', 127, '8A', .9)];
        const o = orderSet(tr); expect([...o].sort()).toEqual([0, 1, 2, 3, 4]);
        let jumps = 0; for (let i = 1; i < o.length; i++) if (Math.abs(tr[o[i]].bpm - tr[o[i - 1]].bpm) > 20) jumps++;
        expect(jumps).toBeLessThanOrEqual(1);
    });
    it('is deterministic', () => {
        const tr = Array.from({ length: 12 }, (_, i) => T('t' + i, 118 + (i * 7) % 15, `${1 + (i * 5) % 12}${i % 2 ? 'A' : 'B'}`, (i * 37 % 10) / 10));
        expect(orderSet(tr)).toEqual(orderSet(tr));
    });
    it('honours a fixed opener', () => {
        const tr = [T('a', 128, '8A', .5), T('b', 126, '8A', .4), T('c', 129, '9A', .7)];
        expect(orderSet(tr, { opener: 2 })[0]).toBe(2);
    });
    it('scales to 60 and 300 tracks, each used once, within a few seconds', () => {
        for (const n of [60, 300]) {
            const tr = Array.from({ length: n }, (_, i) => T('t' + i, 100 + (i * 13) % 50, `${1 + (i * 7) % 12}${i % 3 ? 'A' : 'B'}`, ((i * 29) % 100) / 100));
            const t0 = Date.now(); const o = orderSet(tr); const ms = Date.now() - t0;
            expect(new Set(o).size).toBe(n); expect(o.length).toBe(n); console.log(`orderSet ${n} tracks: ${ms} ms`);
            expect(ms).toBeLessThan(20000);
        }
    }, 60000);
    it('beats the input order on total cost for a shuffled set', () => {
        const tr = Array.from({ length: 20 }, (_, i) => T('t' + i, 100 + ((i * 11) % 40), `${1 + (i * 5) % 12}A`, ((i * 17) % 20) / 20));
        const sum = (o: number[]) => o.slice(1).reduce((c, x, k) => c + pairCost(tr[o[k]], tr[x], 0.5, 0.5), 0);
        expect(sum(orderSet(tr))).toBeLessThan(sum(tr.map((_, i) => i)));
    });
    it('sets BPM from the first track when there is no list, one decimal', () => { expect(setBpmFromFirst({ bpm: 124.04 })).toBe(124); expect(setBpmFromFirst({ bpm: 0 })).toBe(120); expect(setBpmFromFirst({ bpm: 128.66 })).toBe(128.7); });
    it('Set BPM is the median of the sure tempos (not the opener, not a fixed number)', () => {
        const all = [{ bpm: 128 }, { bpm: 124 }, { bpm: 126 }, { bpm: 90, bpmSure: false }, { bpm: 140 }];
        expect(setBpmFromFirst(all[0], all)).toBe(127); // sure: 124,126,128,140 -> (126+128)/2
        expect(setBpmFromFirst({ bpm: 124 }, [{ bpm: 124 }, { bpm: 130 }, { bpm: 128 }])).toBe(128);
        expect(setBpmFromFirst({ bpm: 126, bpmSure: false }, [{ bpm: 126, bpmSure: false }])).toBe(126); // nothing sure: the opener value
        const stretch = (b: number, set: number) => Math.abs(set - b);
        const tot = (set: number) => [124, 126, 128, 140].reduce((a, b) => a + stretch(b, set), 0);
        expect(tot(127)).toBeLessThan(tot(140)); expect(tot(127)).toBeLessThan(tot(124)); // control: median stretches less than an end track
    });
    it('energy target rises then eases; reasons are plain', () => {
        expect(targetEnergy(0)).toBeLessThan(targetEnergy(0.8)); expect(targetEnergy(1)).toBeLessThan(targetEnergy(0.8));
        expect(pairReason(T('a', 130, '8A', 1), T('b', 124, '9A', 1))).toMatch(/tempo down 5%.*keys fit/);
    });
});

import { keyGapSemitones, pairReason as pairReasonK } from '../src/engine/autoset';
describe('key gap warning (SYNTHETIC keys)', () => {
    const t = (camelot: string) => ({ id: camelot, bpm: 120, camelot, bpmConf: 1, bpmSure: true, keySure: true } as never);
    it('gap = semitone shift of B that makes the keys compatible (0 when already compatible)', () => {
        expect(keyGapSemitones('8A', '8B')).toBe(0);   // relative major/minor
        expect(keyGapSemitones('8B', '9B')).toBe(0);   // a wheel neighbour
        expect(keyGapSemitones('8B', '10B')).toBe(2);  // D major down 2 = C major
        expect(keyGapSemitones('8B', '2B')).toBe(1);   // F# down 1 = F, a neighbour of C
        expect(keyGapSemitones('8B', '?')).toBeNull();
        expect(keyGapSemitones('?', '8B')).toBeNull();
    });
    it('same mode never needs more than 2 semitones; a mode change can need more; the warning shows only above 2', () => {
        let same = 0, mixed = 0; for (let x = 1; x <= 12; x++) for (let y = 1; y <= 12; y++) { same = Math.max(same, keyGapSemitones(`${x}A`, `${y}A`)!); mixed = Math.max(mixed, keyGapSemitones(`${x}A`, `${y}B`)!); }
        expect(same).toBe(2); expect(mixed).toBe(6);
        const far = Array.from({ length: 12 }, (_, i) => `${i + 1}B`).find((y) => keyGapSemitones('8A', y)! > 2);
        expect(far).toBeDefined(); expect(pairReasonK(t('8A'), t(far!))).toContain(`WARNING key gap ${keyGapSemitones('8A', far!)} semitones`);
        expect(pairReasonK(t('8B'), t('10B'))).not.toMatch(/WARNING/);
    });
});

import { camelotDistance as camD } from '../src/engine/position';
describe('key order (SYNTHETIC keys, same tempo)', () => {
    it('chains tracks along the Camelot wheel: at most one unavoidable jump between two runs', () => {
        const tr = [T('a', 124, '8A', .5), T('b', 124, '2A', .5), T('c', 124, '9A', .5), T('d', 124, '3A', .5), T('e', 124, '10A', .5), T('f', 124, '4A', .5)];
        const o = orderSet(tr, { opener: 0 });
        expect([...o].sort()).toEqual([0, 1, 2, 3, 4, 5]);
        let far = 0; for (let i = 1; i < o.length; i++) if (camD(tr[o[i - 1]].camelot, tr[o[i]].camelot)! > 1) far++;
        expect(far).toBeLessThanOrEqual(1);
    });
});
