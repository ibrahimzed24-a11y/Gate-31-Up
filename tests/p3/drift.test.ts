import { describe, it, expect } from 'vitest';
import { Deck, Engine } from '../../src/engine/engine';

// P3 drift riding, measured: two decks whose tempos are a hair apart walk out of phase over a long mix.
// The harness steps the audio clock in 250 ms ticks (the same cadence as the app's monitor) and records the
// worst phase error over 64 bars, with and without the correction. All synthetic: two sine-free decks on a
// perfect grid, so this measures the control loop, not a track.
const BAR_TICKS = 8;                       // 250 ms ticks per bar at 120 BPM (2 s)
function pair(offsetRate: number) {
    const mk = (bpm: number, at: number) => {
        const d = Object.create(Deck.prototype) as any;
        d.meta = { id: 'd', name: 'd', duration: 1000, bpm, firstBeat: 0, bpmConf: 1, hi: new Float32Array(0) };
        d.rate = 1; d.playing = true; d.anchorPos = at; d.anchorTime = 0; d.braking = false; d.buffer = { duration: 1000 }; d.loop = { on: false, start: 0, end: 0 };
        d.setRate = (r: number) => { d.anchorPos = d.pos(); d.anchorTime = d.e.ctx.currentTime; d.rate = r; };
        return d;
    };
    const clock = { t: 0 };
    const A = mk(120, 0), B = mk(120, 0);
    A.e = { ctx: { get currentTime() { return clock.t; } } };
    B.e = A.e;
    B.rate = 1 + offsetRate;               // the follower is a hair off, as a 0.1 BPM detection error would leave it
    const e = Object.create(Engine.prototype) as any;
    e.decks = [A, B]; e.armed = { master: 0, follower: 1 }; e.riding = false;
    e.driftState = { integral: 0, trim: 0, status: 'locked' }; e.driftBase = 1 + offsetRate; e.driftApplied = 0; e.driftRephases = 0;
    return { e, clock, A, B };
}

function worstOver64Bars(ride: boolean, offsetRate: number) {
    const { e, clock, A, B } = pair(offsetRate);
    let worst = 0;
    for (let tick = 0; tick < 64 * BAR_TICKS; tick++) {
        clock.t += 0.25;
        if (ride) e.rideDrift(0, 1);
        worst = Math.max(worst, Math.abs(B.phaseError(A)) * 1000);
    }
    return { worst, followerRate: B.rate, trim: e.driftApplied, rephases: e.driftRephases };
}

describe('drift riding (measured over 64 bars at 120 BPM)', () => {
    it('holds the pair together when the follower starts 0.1% out, both directions', () => {
        const off = worstOver64Bars(false, 0.001);
        const on = worstOver64Bars(true, 0.001);
        const slow = worstOver64Bars(true, -0.001);
        console.log(`[DRIFT] 0.1% tempo error: without riding worst ${off.worst.toFixed(1)} ms, with riding ${on.worst.toFixed(1)} ms (fast) / ${slow.worst.toFixed(1)} ms (slow); trim ${(on.trim * 100).toFixed(3)}% / ${(slow.trim * 100).toFixed(3)}%`);
        expect(off.worst).toBeGreaterThan(100);      // the control: this is what SYNC alone leaves you with
        expect(on.worst).toBeLessThan(25);           // inaudible, and it is held for the whole mix
        expect(slow.worst).toBeLessThan(25);
        expect(Math.abs(on.followerRate - 1)).toBeLessThan(0.006);   // the nudge is a nudge: under the 0.5% trim limit
    });

    it('does nothing at all when the pair is already together', () => {
        const { e, clock, B } = pair(0);
        clock.t += 0.25;
        expect(e.rideDrift(0, 1)).toBe('locked');
        expect(B.rate).toBe(1);
    });

    it('puts the rate back when a deck stops', () => {
        const { e, clock, A, B } = pair(0.001);
        for (let i = 0; i < 200; i++) { clock.t += 0.25; e.rideDrift(0, 1); }
        expect(B.rate).not.toBeCloseTo(1.001, 6);     // mid-correction: the trim is on
        A.playing = false;
        expect(e.rideDrift(0, 1)).toBe('idle');
        expect(B.rate).toBeCloseTo(1.001, 6);         // and it comes off when the pair breaks
    });
});

describe('drift riding only touches a pair SYNC put together', () => {
    it('leaves two tracks alone when the DJ never pressed SYNC', () => {
        const { e, clock, B } = pair(0.001);
        e.armed = null;
        for (let i = 0; i < 40; i++) { clock.t += 0.25; expect(e.rideDrift()).toBe('idle'); }
        expect(B.rate).toBe(1.001);              // untouched: a DJ who left the tracks apart meant it
    });

    it('a hand on the pitch fader ends the ride', () => {
        const { e, clock } = pair(0.001);
        for (let i = 0; i < 200; i++) { clock.t += 0.25; e.rideDrift(0, 1); }
        e.disarmDrift();
        expect(e.armed).toBe(null);
        expect(e.rideDrift()).toBe('idle');
    });
});
