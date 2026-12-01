import { describe, it, expect } from 'vitest';
import { applyPick, lengthsFor, lengthFits, lengthLabel, PICK_KINDS } from '../src/engine/picker';
import { defaultSpec, timeline } from '../src/engine/studio';
import type { TrackMeta } from '../src/engine/engine';

const meta = (id: string, bpm: number, duration: number): TrackMeta => ({ id, name: id, duration, bpm, firstBeat: 0.5, key: 'C', camelot: '8B', bpmConf: 0.9, hi: new Float32Array(10) });
describe('transition picker (SYNTHETIC tracks)', () => {
    it('only one length exists: 64 bars = 256 beats, for every shape (Ibrahim 8:11 PM)', () => {
        for (const k of PICK_KINDS) expect(lengthsFor(k)).toEqual([256]);
        expect(lengthLabel(256)).toBe('64 bars');
    });
    it('every shape builds lanes ending on beat 256, and NO volume lane ever moves (flat 1)', () => {
        const a = meta('a', 124, 400), b = meta('b', 124, 400), base = defaultSpec(a, b);
        for (const k of PICK_KINDS) {
            const s = applyPick(base, k, 256);
            expect(s.lengthBeats).toBe(256); expect(s.pickKind).toBe(k);
            const last = Math.max(...s.lanes!.flatMap((l) => l.points.map((p) => p.beat))); expect(last).toBeLessThanOrEqual(256 + 1e-9);
            for (const l of s.lanes!.filter((x) => x.control === 'volume')) for (const p of l.points) expect(p.value).toBe(1);
            for (const c of (k === 'loopBuild' ? ['midEQ'] : ['midEQ', 'highEQ']) as ('midEQ' | 'highEQ')[]) { const ln = s.lanes!.find((l) => l.deck === 'A' && l.control === c); expect(ln).toBeTruthy(); expect(ln!.points.at(-1)!.value).toBe(-40); }
        }
    });
    it('the timeline of the 64-bar blend lasts 256 beats at the master tempo', () => {
        const a = meta('a', 124, 500), b = meta('b', 124, 500), base = defaultSpec(a, b);
        const s = applyPick(base, 'blend', 256), tl = timeline(s, a, b), beatSec = 60 / s.masterBpm;
        expect(tl.wallEnd - tl.wallB0).toBeGreaterThan(256 * beatSec * 0.95); expect(tl.wallEnd - tl.wallB0).toBeLessThan(256 * beatSec * 1.05 + 1);
    });
    it('refuses a length the tracks cannot hold and rejects a bar length on Echo out', () => {
        expect(lengthFits(128, 100, 0, 200, 400).ok).toBe(false); expect(lengthFits(128, 0, 300, 400, 400).ok).toBe(false); expect(lengthFits(64, 0, 0, 400, 400).ok).toBe(true);
        const a = meta('a', 124, 400); expect(() => applyPick(defaultSpec(a, a), 'echoOut', 64)).toThrow(); expect(() => applyPick(defaultSpec(a, a), 'blend', 32)).toThrow();
    });
});

import { shownKind } from '../src/engine/picker';
describe('one combined Blend (Ibrahim 11:01 PM)', () => {
    it('the picker lists 4 shapes, no duplicate Bass swap, and an old Bass swap spec shows as Blend', () => {
        expect(PICK_KINDS).toEqual(['blend', 'filterBlend', 'echoOut', 'loopBuild']);
        expect(shownKind('bassSwap')).toBe('blend'); expect(shownKind('echoOut')).toBe('echoOut'); expect(shownKind(undefined)).toBeNull();
    });
});
