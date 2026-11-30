import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// QA Nov 30 on fbdda20: keyboard P stopped deck B while A was muted and left A silent, because the keyboard called Deck.toggle() directly.
// Every user transport entry must go through toggleDeckSafe (button; MIDI play calls the button handler).
const src = readFileSync('src/components/App.tsx', 'utf8');
describe('one transport path', () => {
  it('no direct deck toggle outside toggleDeckSafe', () => {
    const direct = src.match(/decks\[[01]\]\.toggle\(\)/g) || [];
    expect(direct.length).toBe(0);
    expect((src.match(/\bx\.toggle\(\)/g) || []).length).toBe(1); // the one inside toggleDeckSafe
  });
  it('the button, key Q and key P call toggleDeckSafe', () => {
    expect(src).toMatch(/engine\.init\(\); toggleDeckSafe\(idx, setStatus\)/);
  });
  it('item 38 (keyboard shortcuts Q/P) stays removed, and MIDI has no actions for removed loop, slip and brake', () => {
    expect(src).not.toMatch(/k === 'q'/); expect(src).not.toMatch(/<kbd>Q<\/kbd>/);
    for (const a of ['brake:', 'slip:', 'loop4:', 'loophalf:', 'loopdouble:']) expect(src).not.toMatch(new RegExp('\\n\\s+' + a + ' \\(v\\)'));
    expect(src).toMatch(/play: \(v\) =>/); // control: the kept MIDI play action is still registered
  });
  it('control: the helper contains the crossfader fix', () => {
    expect(src).toMatch(/function toggleDeckSafe[\s\S]*xfadeFix[\s\S]*x\.toggle\(\)/);
  });
});
