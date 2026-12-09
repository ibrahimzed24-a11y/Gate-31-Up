import { describe, it, expect } from 'vitest';
import { Deck } from '../src/engine/engine';

// Deck shell holding only what setRate touches, with reanchor() booby-trapped so a
// needless stretch reschedule fails loudly instead of costing the latency pipeline.
function shell() {
    const d = Object.create(Deck.prototype) as any;
    let now = 0;
    d.e = { ctx: { get currentTime() { return now; } } };
    d.rate = 1; d.braking = false; d.playing = true; d.src = null;
    d.applyShift = () => {}; d.updateFx = () => {};
    d.reanchor = () => { throw new Error('re-anchored'); };
    return { d, tick: (t: number) => { now = t; } };
}

describe('Deck.setRate', () => {
    it('does not re-anchor when the rate is unchanged (engine.ts setRate guard)', () => {
        const { d, tick } = shell();
        tick(5);
        expect(() => d.setRate(1)).not.toThrow();
        expect(d.rate).toBe(1);
    });

    it('still re-anchors when the rate really changes', () => {
        const { d, tick } = shell();
        tick(5);
        expect(() => d.setRate(1.02)).toThrow('re-anchored');
    });
});
