import { describe, it, expect } from 'vitest';
import { prewarmStretch, stretchPoolSize } from '../src/engine/studio';
describe('prewarmStretch', () => {
    it('does nothing on a non-realtime (offline/export) context and without a worklet factory', async () => {
        const before = stretchPoolSize();
        expect(await prewarmStretch({} as BaseAudioContext, {} as AudioBuffer, async () => ({}))).toBe(false);
        expect(await prewarmStretch({} as BaseAudioContext, {} as AudioBuffer, null)).toBe(false);
        expect(stretchPoolSize()).toBe(before);
    });
});
