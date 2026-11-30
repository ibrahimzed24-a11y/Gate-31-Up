import { describe, expect, it } from 'vitest';
import { applyEvents } from '../src/engine/arranger';

// SYNTHETIC. QA Nov 30: after a seek past a join, later tracks were 36 to 50 dB down. The gain lane starts at 0 (silent) for every track but the opener;
// join events before the seek point have negative times. Fake AudioParam records the calls; value() replays them like Web Audio does.
function fake() {
  const calls: { k: 'set' | 'ramp'; v: number; t: number }[] = [];
  const p = { setValueAtTime: (v: number, t: number) => { if (t < 0) throw new RangeError('negative'); calls.push({ k: 'set', v, t }); }, linearRampToValueAtTime: (v: number, t: number) => { if (t < 0) throw new RangeError('negative'); calls.push({ k: 'ramp', v, t }); } } as unknown as AudioParam;
  const value = (at: number) => { let cur = 0, ct = 0; for (const c of calls) { if (c.t > at) { if (c.k === 'ramp') return cur + (c.v - cur) * (at - ct) / (c.t - ct); break; } cur = c.v; ct = c.t; } return cur; };
  return { p, value };
}
describe('gain lane after a seek', () => {
  it('track 2 whose entrance ended 50 s before the seek point is at full gain (was 0)', () => {
    const f = fake(); applyEvents(f.p, [{ t: 0, v: 0 }, { t: -60, v: 0 }, { t: -50, v: 1 }]); expect(f.value(1)).toBe(1);
  });
  it('a track whose exit ended before the seek is silent again', () => {
    const f = fake(); applyEvents(f.p, [{ t: 0, v: 0 }, { t: -90, v: 0 }, { t: -80, v: 1 }, { t: -20, v: 1 }, { t: -10, v: 0 }]); expect(f.value(1)).toBe(0);
  });
  it('control, no seek: opener is 1, later track starts silent and ramps in', () => {
    const a = fake(); applyEvents(a.p, [{ t: 0, v: 1 }, { t: 100, v: 1 }, { t: 110, v: 0 }]); expect(a.value(5)).toBe(1);
    const b = fake(); applyEvents(b.p, [{ t: 0, v: 0 }, { t: 100, v: 0 }, { t: 110, v: 1 }]); expect(b.value(50)).toBe(0); expect(b.value(115)).toBe(1);
  });
});
