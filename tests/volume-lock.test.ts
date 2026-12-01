import { describe, it, expect } from 'vitest';
import { lockedVolume, volumeLaneModule } from '../src/engine/lanes/volume';
describe('volume lane lock (SYNTHETIC)', () => {
    it('any lane value is played as 1, so a drawn fade cannot dip a deck', () => { for (const v of [0, 0.2, 0.5, 0.99, 1, -3, 7]) expect(lockedVolume(v)).toBe(1); });
    it('the default volume shape is flat 1 for both decks', () => { for (const d of ['A', 'B'] as const) expect(volumeLaneModule.defaultShape!(64, d).every((p) => p.value === 1)).toBe(true); });
});
