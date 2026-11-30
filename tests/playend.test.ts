import { describe, expect, it } from 'vitest';
import { playStartPos } from '../src/engine/playpos';

// SYNTHETIC 90 s track. Bug found by QA Nov 30: a deck restored at the end of its track showed PAUSE but started no source.
describe('PLAY at the end of a track restarts from 0', () => {
  it('pos 90 of 90 restarts at 0', () => { expect(playStartPos(90, 90)).toBe(0); });
  it('pos 89.9 (the restore clamp, duration - 0.1) restarts at 0', () => { expect(playStartPos(89.9, 90)).toBe(0); });
  it('pos NaN restarts at 0', () => { expect(playStartPos(NaN, 90)).toBe(0); });
  it('control: pos 10.19 stays', () => { expect(playStartPos(10.19, 90)).toBe(10.19); });
  it('control: pos 89.4 (0.6 s left) stays', () => { expect(playStartPos(89.4, 90)).toBe(89.4); });
});
