import { describe, expect, it } from 'vitest';
import { HANDOVER_XFADE, STRETCH_RAMP, handoverPlan } from './handover';

const LAT = 0.175; // STRETCH_INPUT_LATENCY
const plan = (rate: number, now = 10, anchorPos = 30, duration = 240) => handoverPlan(now, LAT / rate, rate, anchorPos, duration);

describe('play-path hand-over', () => {
    it('starts the stretch early enough that it is at full level before the plain player leaves', () => {
        for (const rate of [0.5, 0.8, 0.95, 1, 1.05, 1.2, 1.5]) {
            const p = plan(rate);
            // the crossfade must not begin before the stretch has finished its own ramp
            expect(p.handOver - p.outAt).toBeGreaterThanOrEqual(STRETCH_RAMP);
            expect(p.fadeEnd - p.handOver).toBeCloseTo(HANDOVER_XFADE, 6);
        }
    });

    it('keeps the stretch content aligned with the plain player', () => {
        for (const rate of [0.8, 1.05, 1.5]) {
            const p = plan(rate, 100, 42);
            // the plain player has advanced (outAt - now) * rate of source by the time the stretch starts emitting
            expect(p.input).toBeCloseTo(42 + (p.outAt - 100) * rate, 6);
        }
    });

    it('never schedules the stretch in the past, even at the fastest rate', () => {
        const p = plan(1.5, 0);
        expect(p.outAt).toBeGreaterThan(0);
        expect(p.outAt - 0).toBeGreaterThanOrEqual(0.005);
    });

    it('clamps the input position inside the buffer at the very end of a track', () => {
        const p = plan(1.05, 0, 239.99, 240);
        expect(p.input).toBeLessThanOrEqual(239.999);
    });

    it('is measured against the stretch ramp: a shorter lead would start the crossfade inside it', () => {
        const rate = 1.05, p = plan(rate);
        // with the pre-fix 8 ms fade the hand-over began at plainLead, ~0.046 s before the stretch was at full level
        expect(p.handOver).toBeGreaterThan(10 + LAT / rate);
        expect(p.outAt).toBeLessThan(10 + LAT / rate);
    });
});
