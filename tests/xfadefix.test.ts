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

import { statusWithPin, PIN_MS } from '../src/engine/xfadefix';
describe('the silence notice is not overwritten by auto-sync (QA, Nov 30)', () => {
  const pin = { text: 'Deck A is silent: the crossfader is on deck B. Move it to hear both.', until: 1000 + PIN_MS };
  it('auto-sync message arriving 300 ms after PLAY keeps the notice first', () => {
    const s = statusWithPin(pin, 1300, 'Auto-sync: matched to 120.0 BPM and snapped to the beat');
    expect(s.startsWith('Deck A is silent')).toBe(true); expect(s).toMatch(/Auto-sync/);
  });
  it('after the pin expires the sync message shows alone (control)', () => { expect(statusWithPin(pin, 1000 + PIN_MS + 1, 'x')).toBe('x'); });
  it('no pin: unchanged (control)', () => { expect(statusWithPin(null, 5, 'x')).toBe('x'); });
});
