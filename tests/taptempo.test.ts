import { describe, it, expect } from 'vitest';
import { TapTempo } from '../src/engine/taptempo';

const run = (gaps: number[], t0 = 1000) => { const tt = new TapTempo(); let t = t0, out: number | null = null; out = tt.tap(t); for (const g of gaps) { t += g; out = tt.tap(t); } return out; };
describe('tap tempo', () => {
    it('reports nothing until 4 taps, then the exact BPM for steady taps', () => {
        const tt = new TapTempo(); expect(tt.tap(0)).toBeNull(); expect(tt.tap(500)).toBeNull(); expect(tt.tap(1000)).toBeNull();
        expect(tt.tap(1500)).toBe(120);
    });
    it('steady 128 BPM gaps (468.75 ms) give 128.0', () => { expect(run(Array(7).fill(468.75))).toBe(128); });
    it('human jitter of +/-20 ms stays within 1 BPM of the truth', () => {
        const jit = [12, -18, 20, -7, 15, -20, 5]; const g = jit.map((j) => 500 + j); const v = run(g)!; expect(Math.abs(v - 120)).toBeLessThan(1);
    });
    it('a missed tap (one double-length gap) does not wreck the result', () => { const v = run([500, 500, 1000, 500, 500, 500, 500])!; expect(Math.abs(v - 120)).toBeLessThan(1); });
    it('a pause longer than 2 s starts a new count', () => { const tt = new TapTempo(); [0, 500, 1000, 1500].forEach((t) => tt.tap(t)); expect(tt.tap(5000)).toBeNull(); expect(tt.count).toBe(1); });
    it('follows a tempo change: only the last 8 taps count', () => { const g = [...Array(10).fill(500), ...Array(8).fill(400)]; expect(run(g)).toBe(150); });
    it('refuses tempos outside 60-200 BPM', () => { expect(run([100, 100, 100, 100])).toBeNull(); expect(run([1500, 1500, 1500, 1500])).toBeNull(); });
});
