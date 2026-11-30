import { describe, expect, it } from 'vitest';
import { xfadeFix } from '../src/engine/xfadefix';

// Bug found Nov 30 (QA, SYNTHETIC tracks): after a handoff the crossfader sits on B (1); a new track on A plays with a running clock and no sound.
describe('PLAY on a deck the crossfader has closed', () => {
  it('A after a handoff (xf 1), B stopped: crossfader goes to A', () => { expect(xfadeFix(1, 0, false).xf).toBe(0); });
  it('B with the crossfader on A (xf 0), A stopped: crossfader goes to B', () => { expect(xfadeFix(0, 1, false).xf).toBe(1); });
  it('other deck is playing: no move, a notice names the reason', () => { const r = xfadeFix(1, 0, true); expect(r.xf).toBeUndefined(); expect(r.notice).toMatch(/silent/); });
  it('control: open side needs nothing', () => { expect(xfadeFix(0, 0, false)).toEqual({}); expect(xfadeFix(1, 1, true)).toEqual({}); expect(xfadeFix(0.5, 0, true)).toEqual({}); });
});

describe('the deck left playing after the other stops', () => {
  it('B stopped while A plays with the crossfader on B (xf 1): move to A', () => { expect(xfadeFix(1, 0, false).xf).toBe(0); });
  it('A stopped while B plays with the crossfader on B: nothing to do', () => { expect(xfadeFix(1, 1, false)).toEqual({}); });
});
