import { describe, it, expect } from 'vitest';
import { vocalOutLabel } from '../src/components/VocalOutSwitch';
const v = (present: boolean | null) => ({ vocal: { present, confidence: 0.4 } });
describe('vocal out label', () => {
    it('auto is on only when both tracks are estimated vocal, and says why', () => {
        expect(vocalOutLabel('auto', v(true), v(true))).toBe('auto: on, both tracks sound vocal');
        expect(vocalOutLabel('auto', v(true), v(null))).toBe('auto: off, not sure, left alone');
        expect(vocalOutLabel('auto', {}, {})).toBe('auto: off, not sure, left alone');
    });
    it('forced modes read as the mode', () => { expect(vocalOutLabel('on', v(null), v(null))).toBe('on'); expect(vocalOutLabel('off', v(true), v(true))).toBe('off'); });
});
