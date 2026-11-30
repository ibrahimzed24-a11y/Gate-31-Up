import { describe, it, expect } from 'vitest';
import { applyPick, lengthsFor, lengthFits, lengthLabel, PICK_KINDS } from '../src/engine/picker';
import { defaultSpec, timeline } from '../src/engine/studio';
import type { TrackMeta } from '../src/engine/engine';

const meta = (id: string, bpm: number, duration: number): TrackMeta => ({ id, name: id, duration, bpm, firstBeat: 0.5, key: 'C', camelot: '8B', bpmConf: 0.9, hi: new Float32Array(10) });
describe('transition picker (SYNTHETIC tracks)', () => {
    it('offers 8/16/32 beats for every shape and 16/32 bars only for Blend and Bass swap', () => {
        for (const k of PICK_KINDS) expect(lengthsFor(k).slice(0, 3)).toEqual([8, 16, 32]);
        expect(lengthsFor('blend')).toEqual([8, 16, 32, 64, 128]); expect(lengthsFor('bassSwap')).toEqual([8, 16, 32, 64, 128]);
        for (const k of ['filterBlend', 'echoOut', 'loopBuild'] as const) expect(lengthsFor(k)).toEqual([8, 16, 32]);
        expect(lengthLabel(64)).toBe('16 bars'); expect(lengthLabel(128)).toBe('32 bars'); expect(lengthLabel(16)).toBe('16 beats');
    });
    it('every shape and length builds lanes that end on the last beat, volumes cross, and the length is applied', () => {
        const a = meta('a', 124, 400), b = meta('b', 124, 400), base = defaultSpec(a, b);
        for (const k of PICK_KINDS) for (const L of lengthsFor(k)) {
            const s = applyPick(base, k, L);
            expect(s.lengthBeats).toBe(L); expect(s.lanes!.length).toBeGreaterThan(0); expect(s.pickKind).toBe(k);
            const last = Math.max(...s.lanes!.flatMap((l) => l.points.map((p) => p.beat))); expect(last).toBeLessThanOrEqual(L + 1e-9);
            const volA = s.lanes!.find((l) => l.control === 'volume' && l.deck === 'A'), volB = s.lanes!.find((l) => l.control === 'volume' && l.deck === 'B');
            if (k !== 'echoOut' && k !== 'loopBuild') { expect(volA!.points[0].value).toBeGreaterThan(0.99); expect(volB!.points[0].value).toBeLessThan(0.01); expect(volB!.points.at(-1)!.value).toBeGreaterThan(0.99); }
        }
    });
    it('the timeline of a 64 and 128 beat blend lasts that many beats at the master tempo (engine limit check)', () => {
        const a = meta('a', 124, 500), b = meta('b', 124, 500), base = defaultSpec(a, b);
        for (const L of [64, 128]) {
            const s = applyPick(base, 'blend', L), tl = timeline(s, a, b), beatSec = 60 / s.masterBpm;
            expect(tl.wallEnd - tl.wallB0).toBeGreaterThan(L * beatSec * 0.95); expect(tl.wallEnd - tl.wallB0).toBeLessThan(L * beatSec * 1.05 + 1);
        }
    });
    it('refuses a length the tracks cannot hold and rejects a bar length on Echo out', () => {
        expect(lengthFits(128, 100, 0, 200, 400).ok).toBe(false); expect(lengthFits(128, 0, 300, 400, 400).ok).toBe(false); expect(lengthFits(64, 0, 0, 400, 400).ok).toBe(true);
        const a = meta('a', 124, 400); expect(() => applyPick(defaultSpec(a, a), 'echoOut', 64)).toThrow();
    });
});

import { shownKind } from '../src/engine/picker';
describe('one combined Blend (Ibrahim 11:01 PM)', () => {
    it('the picker lists 4 shapes, no duplicate Bass swap, and an old Bass swap spec shows as Blend', () => {
        expect(PICK_KINDS).toEqual(['blend', 'filterBlend', 'echoOut', 'loopBuild']);
        expect(shownKind('bassSwap')).toBe('blend'); expect(shownKind('echoOut')).toBe('echoOut'); expect(shownKind(undefined)).toBeNull();
    });
});
