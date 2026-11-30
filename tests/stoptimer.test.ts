import { describe, expect, it } from 'vitest';
import { stopDelayMs } from '../src/engine/studio';

// SYNTHETIC numbers. Bug found Nov 30: the stop timer used the playing length counted from NOW, not from the track's start time.
describe('stretch stop timer (later tracks of a long set must not be stopped early)', () => {
  it('a track that starts 800 s into the set and plays 360 s is stopped at 1160 s of context time, not 360 s', () => {
    const d = stopDelayMs(9, 800, 1160, 1e9) / 1000;
    expect(d).toBeCloseTo(1151.1, 1);
  });
  it('the first track (starts now) keeps the old behaviour', () => {
    expect(stopDelayMs(0.05, 0.05, 360.05, 1e9)).toBeCloseTo(360100, -1);
  });
  it('stops when the source runs out first', () => {
    expect(stopDelayMs(10, 20, 500, 100) / 1000).toBeCloseTo(110.1, 1);
  });
  it('never negative when already past', () => { expect(stopDelayMs(50, 0, 10, 1e9)).toBe(100); });
  it('old formula would have stopped the 800 s track 800 s too early (control)', () => {
    const oldMs = Math.max(0, Math.min(1160 - 800, 1e9)) * 1000 + 100; // counted from build time (ctx 9 s)
    expect(9 + oldMs / 1000).toBeLessThan(800); // fired before the track even began
  });
});
