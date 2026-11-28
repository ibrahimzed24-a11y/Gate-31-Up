import { describe, it, expect } from 'vitest';
import { helperOn, getHelpers, setHelpers, resetHelpers, HELPER_FACTORY } from '../src/engine/helpers';
import { vocalOutActive, gradualBassOn } from '../src/engine/vocalout';
describe('mix helper defaults (Settings)', () => {
    it('start from the factory defaults: echo checks and loop outro on, loudness match and EQ recipe off', () => {
        resetHelpers(); expect(getHelpers()).toEqual(HELPER_FACTORY);
        expect(helperOn(undefined, 'loudnessMatch')).toBe(false); expect(helperOn(undefined, 'echoChecks')).toBe(true); expect(helperOn(undefined, 'loopExtend')).toBe(true); expect(helperOn(undefined, 'eqRecipe')).toBe(false);
    });
    it("a transition's own value wins over the default", () => {
        resetHelpers(); expect(helperOn(false, 'loudnessMatch')).toBe(false); expect(helperOn(true, 'eqRecipe')).toBe(true);
    });
    it('changing a default changes what transitions without their own value do', () => {
        setHelpers({ loudnessMatch: false, vocalOut: 'off', gradualBass: 'off' });
        expect(helperOn(undefined, 'loudnessMatch')).toBe(false);
        expect(vocalOutActive({}).reason).toBe('forced off');
        expect(gradualBassOn({ startBeatA: 0, lengthBeats: 16 })).toBe(false);
        resetHelpers();
    });
});
