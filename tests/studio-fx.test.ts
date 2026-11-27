import { describe, it, expect } from 'vitest';
import { defaultSpec, applyPreset, timeline, FX_DEFS, MAX_FX_SLOTS, defaultFx, type TransitionSpec } from '../src/engine/studio';
import type { TrackMeta } from '../src/engine/engine';

const meta = (id: string, bpm: number, duration: number, firstBeat = 0.5): TrackMeta => ({
    id, name: id, duration, bpm, firstBeat, key: 'C', camelot: '8B', bpmConf: 0.9, hi: new Float32Array(10),
});

describe('FX slots', () => {
    it('every FX type has a label and two knob labels', () => {
        for (const t of ['filter', 'pumper', 'delay', 'riser', 'reverb', 'gate'] as const) {
            expect(FX_DEFS[t].label).toBeTruthy();
            expect(FX_DEFS[t].k1).toBeTruthy();
            expect(FX_DEFS[t].k2).toBeTruthy();
        }
        expect(MAX_FX_SLOTS).toBe(3);
    });
    it('defaultSpec carries three editable slots, filter on (approved mockup default)', () => {
        const s = defaultSpec(meta('a', 124, 200), meta('b', 128, 200));
        expect(s.fx).toHaveLength(3);
        expect(s.fx[0]).toEqual({ type: 'filter', on: true, k1: 55, k2: 30 });
        expect(s.fx[1].on).toBe(false);
        expect(s.fx[2].on).toBe(false);
    });
    it('applyPreset applies preset FX when present, keeps current FX otherwise', () => {
        const s = defaultSpec(meta('a', 124, 200), meta('b', 128, 200));
        const withFx = applyPreset(s, { name: 'p', lengthBeats: 8, slideBeats: 1, curves: s.curves, fx: defaultFx().map((f) => ({ ...f, on: true })) });
        expect(withFx.fx.every((f) => f.on)).toBe(true);
        const noFx = applyPreset(s, { name: 'old', lengthBeats: 8, slideBeats: 1, curves: s.curves });
        expect(noFx.fx).toEqual(s.fx); // legacy presets without fx keep the spec's slots
    });
    it('FX are pure data: the timeline is identical with or without them', () => {
        const a = meta('a', 124, 200), b = meta('b', 128, 200);
        const s: TransitionSpec = defaultSpec(a, b);
        const t1 = timeline(s, a, b);
        const t2 = timeline({ ...s, fx: [] }, a, b);
        expect(t1).toEqual(t2);
    });
    it('FX edits never mutate the original slots (immutability for React state)', () => {
        const s = defaultSpec(meta('a', 124, 200), meta('b', 128, 200));
        const edited = { ...s, fx: s.fx.map((f, i) => (i === 0 ? { ...f, k1: 90 } : f)) };
        expect(s.fx[0].k1).toBe(55);
        expect(edited.fx[0].k1).toBe(90);
    });
});
