import { describe, expect, it } from 'vitest';
import { clampParamTimes } from '../src/engine/safeparam';

// QA Nov 30: the single-pair Studio path (buildMix) threw RangeError for negative AudioParam times when seeking (-66, -266). SYNTHETIC fake param.
class FakeParam { calls: [string, number, number][] = []; setValueAtTime(v: number, t: number) { if (t < 0) throw new RangeError('neg'); this.calls.push(['set', v, t]); return this; } linearRampToValueAtTime(v: number, t: number) { if (t < 0) throw new RangeError('neg'); this.calls.push(['ramp', v, t]); return this; } exponentialRampToValueAtTime(v: number, t: number) { if (t < 0) throw new RangeError('neg'); this.calls.push(['exp', v, t]); return this; } setTargetAtTime(v: number, t: number, k: number) { if (t < 0) throw new RangeError('neg'); this.calls.push(['tgt', v, t]); return k; } }
describe('negative AudioParam times (Studio pair path included)', () => {
  it('control: unpatched, a negative time throws', () => { expect(() => new FakeParam().setValueAtTime(1, -66.168)).toThrow(); });
  it('patched: -66 and -266 become 0, order kept, values kept, later times untouched', () => {
    (globalThis as unknown as { AudioParam: unknown }).AudioParam = FakeParam; clampParamTimes();
    const p = new FakeParam(); p.setValueAtTime(0, 0); p.setValueAtTime(0, -266.168); p.linearRampToValueAtTime(1, -66.168); p.linearRampToValueAtTime(0, 12.5);
    expect(p.calls).toEqual([['set', 0, 0], ['set', 0, 0], ['ramp', 1, 0], ['ramp', 0, 12.5]]);
    expect(p.setTargetAtTime(2, -5, 0.3)).toBe(0.3);
  });
});
