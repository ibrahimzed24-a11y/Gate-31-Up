import { describe, expect, it } from 'vitest';
import { Z } from '../src/engine/arranger';

// Bug found Nov 30 (real MP3s, local build): seeking deep into a set put a join window before "now"; AudioParam times were negative,
// buildSet threw ("Time must be a finite non-negative number") and the set stayed silent while the clock ran.
describe('set seek: effect window times are never negative', () => {
  it('a window that ended 177 s before the seek point clamps to 0', () => { expect(Z(-177.256)).toBe(0); });
  it('a time after the seek point is kept (control)', () => { expect(Z(12.5)).toBe(12.5); });
  it('clamping keeps order (monotone), so a window fully in the past ends in its after-state', () => {
    const ts = [-30, -20, -10, 5].map(Z); expect(ts).toEqual([0, 0, 0, 5]);
  });
});
