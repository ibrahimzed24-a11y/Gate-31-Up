import { describe, it, expect } from 'vitest';
import { candidatesFor, PHRASE_BARS } from '../../src/engine/position';
import { shapeFor } from '../../src/engine/seamless';
import { buildLanes, evalEvents } from '../../src/engine/livetrans';
import type { TrackMeta } from '../../src/engine/engine';

// SYNTHETIC tracks: energy per bar written by hand (same construction as tests/position.test.ts). Not real music.
const track = (name: string, bpm: number, camelot: string, levels: [number, number][]): TrackMeta => {
    const barS = 4 * 60 / bpm, bars = levels.reduce((a, l) => a + l[0], 0), dur = bars * barS;
    const hi = new Float32Array(Math.floor(dur * 100)); let bar = 0;
    for (const [n, lv] of levels) { hi.fill(lv, Math.floor(bar * barS * 100), Math.floor((bar + n) * barS * 100)); bar += n; }
    return { id: name, name, duration: dur, bpm, firstBeat: 0, key: '', camelot, bpmConf: 0.9, hi } as TrackMeta;
};
const full: [number, number][] = [[16, 0.25], [16, 0.5], [16, 0.7], [16, 1], [16, 0.35], [16, 0.95], [16, 0.3]];
const A = track('a', 124, '8A', full), B = track('b', 124, '9A', full);

describe('echo-out transition', () => {
    it('is offered as a candidate window, on a phrase boundary of A', () => {
        const c = candidatesFor(A, B).find((x) => x.kind === 'echo-out');
        expect(c).toBeTruthy();
        expect(c!.aBar % PHRASE_BARS).toBe(0);
        expect(c!.aBar + c!.bars).toBeLessThanOrEqual(144);
        expect(c!.title).toBe('Echo out');
    });
    it('cuts A bands before B arrives, leaving a gap where only the echo is left', () => {
        const sh = shapeFor('echo-out', 32);
        const firstAbove = (pts: { v: number }[]) => pts.findIndex((p) => p.v > 0.5);
        const cutBeat = firstAbove(sh.curves.eqLow), inBeat = firstAbove(sh.curves.xfade);
        expect(cutBeat).toBeGreaterThan(0);
        expect(cutBeat).toBeLessThan(inBeat);
        expect(inBeat - cutBeat).toBeGreaterThanOrEqual(2); // two beats of echo alone, by construction
        expect(firstAbove(sh.curves.eqMid)).toBe(cutBeat);
        expect(firstAbove(sh.curves.eqHigh)).toBe(cutBeat);
    });
    it('cuts A low with the other two bands, so the gap is really A gone (measured on the built lanes)', () => {
        const L = 32, beatSec = 0.484;
        const sh = shapeFor('echo-out', L);
        const lanes = buildLanes({ name: 't', lengthBeats: L, slideBeats: 0, curves: sh.curves, builtin: false, fxIgnored: false, seamless: { swapBeat: sh.bassSwapBeat } } as never, beatSec);
        const gap = 15.5 * beatSec; // inside the echo gap: A's bands are cut at beat 14, B does not arrive until 16
        const low = evalEvents(lanes.eqA.low, gap), mid = evalEvents(lanes.eqA.mid, gap), high = evalEvents(lanes.eqA.high, gap);
        expect(mid).toBeLessThan(-35); expect(high).toBeLessThan(-35); // the other two bands are down 100 ms after the cut
        expect(low).toBeLessThan(-35); // and so is the low band: no kick or bass of A left in the echo gap
        expect(evalEvents(lanes.eqA.low, 12 * beatSec)).toBeGreaterThan(-1); // A low was open before the cut
    });
    it('keeps the bass hand-off inside the blend', () => {
        const sh = shapeFor('echo-out', 32);
        expect(sh.bassSwapBeat).toBeGreaterThan(0);
        expect(sh.bassSwapBeat).toBeLessThan(32);
    });
});
