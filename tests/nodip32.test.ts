// R27 no dip in the 32-bar blend. SYNTHETIC audio: A is mid-heavy (1 kHz), B is bass-heavy (60 Hz), the case that went quiet on his pair 3.
import { describe, it, expect } from 'vitest';
import { bandsPerBeat, predictedLevel, worstDipDb, deckCurves32, chooseSwapBeat, DIP_MAX_DB, SWAP_BEAT_32, BEATS_32 } from '../src/engine/transition32';
const SR = 8000, BL = 0.5;
const tone = (hz: number, secs: number, amp = 0.5): AudioBuffer => { const x = new Float32Array(SR * secs); for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * hz * i / SR); return { sampleRate: SR, length: x.length, duration: secs, numberOfChannels: 1, getChannelData: () => x } as unknown as AudioBuffer; };
describe('R27 level never dips', () => {
    const A = bandsPerBeat(tone(1000, 160), 0, BL, BEATS_32), B = bandsPerBeat(tone(60, 160), 0, BL, BEATS_32);
    it('band split is right: bass tone is in low, 1 kHz tone is in rest', () => {
        expect(B.low[10]).toBeGreaterThan(B.mid[10] * 2); expect(A.mid[10]).toBeGreaterThan(A.low[10] * 3);
    });
    it('the plain R25 shape DOES dip on this pair (the bug, reproduced)', () => {
        expect(worstDipDb(predictedLevel(deckCurves32(SWAP_BEAT_32), A, B))).toBeLessThan(-DIP_MAX_DB);
    });
    it('chosen swap beat keeps the summed level within the limit', () => {
        const c = chooseSwapBeat(A, B); expect(c.ok).toBe(true); expect(c.swapBeat).toBeLessThan(SWAP_BEAT_32);
        expect(worstDipDb(predictedLevel(deckCurves32(c.swapBeat, c.closeStart, c.bLiftDb), A, B))).toBeGreaterThanOrEqual(-DIP_MAX_DB);
    });
    it('a pair that never dips keeps the swap on the last beat', () => {
        const same = bandsPerBeat(tone(1000, 160), 0, BL, BEATS_32); const c = chooseSwapBeat(same, same); expect(c.swapBeat).toBe(SWAP_BEAT_32);
    });
});
