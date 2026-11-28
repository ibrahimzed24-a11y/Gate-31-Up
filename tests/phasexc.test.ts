// R26 cross-correlation phase measure. SYNTHETIC audio (generated kick trains), not his tracks.
import { describe, it, expect } from 'vitest';
import { measurePhaseXC } from '../src/engine/phaseoffline';

const SR = 8000;
function kicks(bpm: number, first: number, secs: number, seed = 0): AudioBuffer {
    const x = new Float32Array(SR * secs), T = 60 / bpm; let r = seed + 1;
    for (let t = first; t < secs - 0.2; t += T) for (let i = 0; i < 0.12 * SR; i++) x[Math.floor(t * SR) + i] += Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-i / 300)) * i / SR) * Math.exp(-i / 700);
    if (seed) for (let i = 0; i < x.length; i++) { r = (r * 1103515245 + 12345) & 0x7fffffff; x[i] = (r / 0x7fffffff - 0.5) * 0.6; } // pure noise for the null test
    return { sampleRate: SR, length: x.length, duration: secs, numberOfChannels: 1, getChannelData: () => x } as unknown as AudioBuffer;
}
const tl = { rateA: 1, rateB: 1, tAstart: 0, wallStart: 0, wallEnd: 60, wallB0: 0, tBin: 0 };
describe('measurePhaseXC', () => {
    it('finds a 100 ms late B (beyond the old 40 ms limit)', () => {
        const c = measurePhaseXC(kicks(124, 0.3, 70), kicks(124, 0.4, 70), tl);
        expect(c.pairs).toBeGreaterThan(1); expect(Math.abs(c.offsetMs - 100)).toBeLessThan(10);
    });
    it('finds an early B', () => {
        const c = measurePhaseXC(kicks(124, 0.4, 70), kicks(124, 0.33, 70), tl);
        expect(Math.abs(c.offsetMs + 70)).toBeLessThan(10);
    });
    it('null test: noise against kicks gives no correction', () => {
        const c = measurePhaseXC(kicks(124, 0.3, 70), kicks(124, 0.3, 70, 5), tl);
        expect(c.pairs).toBe(0); expect(c.dBin).toBe(0);
    });
});
