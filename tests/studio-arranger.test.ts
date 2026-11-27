import { describe, it, expect } from 'vitest';
import { planSet, loadSet, saveSet, clearSet } from '../src/engine/arranger';
import { defaultSpec, timeline, type TransitionSpec } from '../src/engine/studio';
import type { TrackMeta } from '../src/engine/engine';

const meta = (id: string, bpm: number, duration: number, firstBeat = 0.5): TrackMeta => ({
    id, name: id, duration, bpm, firstBeat, key: 'C', camelot: '8B', bpmConf: 0.9, hi: new Float32Array(10),
});

const threeTracks = () => [meta('a', 120, 60), meta('b', 126, 60), meta('c', 120, 60)];
const twoJoins = (m: TrackMeta[]): TransitionSpec[] => [
    { ...defaultSpec(m[0], m[1]), masterBpm: 120, startBeatA: 8, lengthBeats: 16, slideBeats: 0, bInBeat: 0 },
    { ...defaultSpec(m[1], m[2]), masterBpm: 126, startBeatA: 4, lengthBeats: 8, slideBeats: 2, bInBeat: 4 },
];

describe('Arranger planSet', () => {
    it('rejects bad shapes', () => {
        const m = threeTracks();
        expect(() => planSet([], m)).toThrow();
        expect(() => planSet(twoJoins(m).slice(0, 1), m)).toThrow(); // 3 tracks, 1 join
    });
    it('uses one set master BPM (joins[0]) for every join timeline', () => {
        const m = threeTracks();
        const plan = planSet(twoJoins(m), m);
        expect(plan.masterBpm).toBe(120);
        // join 1 was authored at 126 but the set runs at 120
        expect(plan.tls[1].beatLenMaster).toBeCloseTo(0.5, 6);
        expect(plan.tls[1].rateA).toBeCloseTo(120 / 126, 6);
    });
    it('chains track starts through wallB0 offsets', () => {
        const m = threeTracks();
        const plan = planSet(twoJoins(m), m);
        expect(plan.starts[0]).toBe(0);
        // track B starts when join 0 places it
        expect(plan.starts[1]).toBeCloseTo(plan.tls[0].wallB0, 9);
        // track C starts when join 1 places it, relative to B's start
        expect(plan.starts[2]).toBeCloseTo(plan.tls[0].wallB0 + plan.tls[1].wallB0, 9);
    });
    it('join windows land at starts[i] + wallStart/wallEnd of the join timeline', () => {
        const m = threeTracks();
        const plan = planSet(twoJoins(m), m);
        for (let i = 0; i < 2; i++) {
            expect(plan.joinStart[i]).toBeCloseTo(plan.starts[i] + plan.tls[i].wallStart, 9);
            expect(plan.joinEnd[i]).toBeCloseTo(plan.starts[i] + plan.tls[i].wallEnd, 9);
        }
    });
    it('duration covers the last track playing out to its end', () => {
        const m = threeTracks();
        const plan = planSet(twoJoins(m), m);
        const lastTl = plan.tls[1];
        const expected = plan.starts[2] + (m[2].duration - lastTl.tBin) / lastTl.rateB;
        expect(plan.duration).toBeCloseTo(expected, 9);
        expect(plan.duration).toBeGreaterThan(plan.joinEnd[1]);
    });
    it('middle track stops at its out-join wallAStop, not before', () => {
        const m = threeTracks();
        const plan = planSet(twoJoins(m), m);
        expect(plan.trackStop[1]).toBeCloseTo(plan.starts[1] + plan.tls[1].wallAStop, 9);
        expect(plan.trackStop[1]).toBeGreaterThanOrEqual(plan.joinEnd[1] - 1e-9);
    });
    it('FX slots on joins do not change the plan (pure data)', () => {
        const m = threeTracks();
        const j = twoJoins(m);
        const p1 = planSet(j, m);
        j[0] = { ...j[0], fx: [{ type: 'pumper', on: true, k1: 80, k2: 50 }] };
        const p2 = planSet(j, m);
        expect(p1.tls).toEqual(p2.tls);
        expect(p1.starts).toEqual(p2.starts);
    });
});

describe('Arranger set persistence', () => {
    it('round-trips and rejects corrupt shapes', () => {
        // node env: stub localStorage (the engine guards all access, so this tests the real paths)
        const mem = new Map<string, string>();
        (globalThis as { localStorage?: Storage }).localStorage = {
            getItem: (k: string) => mem.get(k) ?? null,
            setItem: (k: string, v: string) => void mem.set(k, v),
            removeItem: (k: string) => void mem.delete(k),
        } as Storage;
        clearSet();
        expect(loadSet()).toBeNull();
        const m = threeTracks();
        const set = { name: 'Friday', trackIds: ['a', 'b', 'c'], joins: twoJoins(m) };
        saveSet(set);
        const back = loadSet();
        expect(back?.name).toBe('Friday');
        expect(back?.trackIds).toEqual(['a', 'b', 'c']);
        expect(back?.joins).toHaveLength(2);
        saveSet({ name: 'bad', trackIds: ['a', 'b', 'c'], joins: [] as unknown as TransitionSpec[] });
        expect(loadSet()).toBeNull(); // 3 tracks but 0 joins -> rejected
        clearSet();
        expect(loadSet()).toBeNull();
        delete (globalThis as { localStorage?: Storage }).localStorage;
    });
});

describe('Arranger vs Studio timeline equivalence', () => {
    it('join 0 of a 2-track set matches the Studio timeline for the same spec', () => {
        const m = [meta('a', 120, 60), meta('b', 126, 60)];
        const spec = { ...defaultSpec(m[0], m[1]), masterBpm: 122, startBeatA: 8, lengthBeats: 16 };
        const plan = planSet([spec], m);
        const studioTl = timeline(spec, m[0], m[1]);
        expect(plan.tls[0]).toEqual(studioTl);
        expect(plan.duration).toBeCloseTo(studioTl.duration, 9);
    });
});
