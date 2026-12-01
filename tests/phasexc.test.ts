// R26 cross-correlation phase measure. SYNTHETIC audio (generated kick trains), not his tracks.
import { describe, it, expect } from 'vitest';
import { measurePhaseXC, measurePhaseWindows } from '../src/engine/phaseoffline';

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

import { phaseReport } from '../src/engine/phaseoffline';
describe('phaseReport kick offset before/after (SYNTHETIC click tracks)', () => {
    it('a 100 ms late B: before about 100 ms, after within 10 ms, fix applied', () => {
        const r = phaseReport(kicks(124, 0.3, 70), kicks(124, 0.4, 70), tl);
        expect(r.measured).toBe(true); expect(Math.abs(r.beforeMs! - 100)).toBeLessThan(10);
        expect(Math.abs(r.afterMs!)).toBeLessThanOrEqual(10); expect(r.within10).toBe(true); expect(r.applied).toBe(true);
    });
    it('an early B (70 ms): same, after within 10 ms', () => {
        const r = phaseReport(kicks(124, 0.4, 70), kicks(124, 0.33, 70), tl);
        expect(Math.abs(r.beforeMs! + 70)).toBeLessThan(10); expect(Math.abs(r.afterMs!)).toBeLessThanOrEqual(10);
    });
    it('already aligned: never worse than before', () => {
        const r = phaseReport(kicks(124, 0.3, 70), kicks(124, 0.3, 70), tl);
        expect(Math.abs(r.afterMs ?? 0)).toBeLessThanOrEqual(Math.abs(r.beforeMs ?? 0) + 1e-9);
    });
    it('noise B: not measured, no correction', () => {
        const r = phaseReport(kicks(124, 0.3, 70), kicks(124, 0.3, 70, 5), tl);
        expect(r.measured).toBe(false); expect(r.corr.dBin).toBe(0);
    });
});

function mixed(first: number, secs: number, seed: number, kickWins: number[]): AudioBuffer {
    const x = new Float32Array(SR * secs), T = 60 / 124; let r = seed;
    for (let i = 0; i < x.length; i++) { r = (r * 1103515245 + 12345) & 0x7fffffff; x[i] = (r / 0x7fffffff - 0.5) * 0.5; } // unrelated noise bed
    for (const w of kickWins) for (let t = w * 8 + first; t < (w + 1) * 8 && t < secs - 0.2; t += T) for (let i = 0; i < 0.12 * SR; i++) x[Math.floor(t * SR) + i] += 2 * Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-i / 300)) * i / SR) * Math.exp(-i / 700);
    return { sampleRate: SR, length: x.length, duration: secs, numberOfChannels: 1, getChannelData: () => x } as unknown as AudioBuffer;
}
describe('measurePhaseWindows long blends (SYNTHETIC)', () => {
    const tl64 = { rateA: 1, rateB: 1, tAstart: 0, wallStart: 0, wallEnd: 64, wallB0: 0, tBin: 0 };
    it('finds a 60 ms late B over 64 s of steady kicks', () => {
        const c = measurePhaseWindows(kicks(124, 0.3, 70), kicks(124, 0.36, 70), tl64);
        expect(c.pairs).toBeGreaterThanOrEqual(3); expect(Math.abs(c.offsetMs - 60)).toBeLessThan(10);
    });
    it('finds it when only 3 of 8 windows have kicks (the rest is unrelated noise)', () => {
        const c = measurePhaseWindows(mixed(0.3, 70, 3, [1, 4, 6]), mixed(0.36, 70, 9, [1, 4, 6]), tl64);
        expect(c.pairs).toBeGreaterThanOrEqual(3); expect(Math.abs(c.offsetMs - 60)).toBeLessThan(12);
    });
    it('null: noise only stays NOT measured, no correction', () => {
        const c = measurePhaseWindows(mixed(0.3, 70, 3, []), mixed(0.3, 70, 9, []), tl64);
        expect(c.pairs).toBe(0); expect(c.dBin).toBe(0);
    });
    it('too short to vote (under 3 windows): not measured', () => {
        expect(measurePhaseWindows(kicks(124, 0.3, 70), kicks(124, 0.36, 70), { ...tl64, wallEnd: 20 }).pairs).toBe(0);
    });
});

describe('short blends (7-8 s) are measured, not skipped', () => {
    const tl8 = { rateA: 1, rateB: 1, tAstart: 0, wallStart: 0, wallEnd: 7.6, wallB0: 0, tBin: 0 };
    it('a 60 ms late B over a 7.6 s blend is measured', () => {
        const c = measurePhaseXC(kicks(124, 0.3, 70), kicks(124, 0.36, 70), tl8);
        expect(c.pairs).toBeGreaterThanOrEqual(2);
        expect(Math.abs(c.offsetMs - 60)).toBeLessThan(15);
    });
    it('null: noise against kicks over 7.6 s stays not measured', () => {
        const c = measurePhaseXC(kicks(124, 0.3, 70), kicks(124, 0.3, 70, 5), tl8);
        expect(c.pairs).toBe(0); expect(c.dBin).toBe(0);
    });
    it('under 6 s is still refused', () => {
        expect(measurePhaseXC(kicks(124, 0.3, 70), kicks(124, 0.36, 70), { ...tl8, wallEnd: 5 }).pairs).toBe(0);
    });
});

describe('drift between the two grids (SYNTHETIC kick trains, R26 windowed line fit)', () => {
    it('a constant 0.2% rate error is measured as a slope, not refused as disagreement', () => {
        const c = measurePhaseXC(kicks(124, 0.3, 70), kicks(124 * 1.002, 0.3, 70), tl);
        expect(c.pairs).toBeGreaterThanOrEqual(2);
        expect(Math.abs(c.slopePpm + 2000)).toBeLessThan(600); // B runs fast: the fix slows it
    });
    it('a 30 ms late B drifting 0.2%: after the fix the offset is within 10 ms', () => {
        const r = phaseReport(kicks(124, 0.3, 70), kicks(124 * 1.002, 0.33, 70), tl);
        expect(r.measured).toBe(true);
        expect(Math.abs(r.afterMs!)).toBeLessThanOrEqual(10);
    });
    it('a 2% rate error stays refused: windows cannot lock and no line is guessed', () => {
        const c = measurePhaseXC(kicks(124, 0.3, 70), kicks(124 * 1.02, 0.3, 70), tl);
        expect(c.pairs).toBe(0);
    });
    it('windowed fit measures a within-cap slope (0.2%)', () => {
        const c = measurePhaseWindows(kicks(124, 0.3, 70), kicks(124 * 1.002, 0.3, 70), tl);
        expect(c.pairs).toBeGreaterThanOrEqual(3);
        expect(Math.abs(c.slopePpm + 2000)).toBeLessThan(600);
    });
    it('windowed fit measures a within-cap slope at the widened 0.35% cap (0.33%)', () => {
        const c = measurePhaseWindows(kicks(124, 0.3, 70), kicks(124 * 1.0033, 0.3, 70), tl);
        expect(c.pairs).toBeGreaterThanOrEqual(3);
        expect(Math.abs(c.slopePpm + 3300)).toBeLessThan(700);
    });
    it('windowed fit refuses a beyond-cap slope (0.40%): never clamps', () => {
        const c = measurePhaseWindows(kicks(124, 0.3, 70), kicks(124 * 1.004, 0.3, 70), tl);
        expect(c.pairs).toBe(0);
        expect(c.rateMul).toBe(1); expect(c.dBin).toBe(0);
    });
});

describe('measured-shift cap widened to 200 ms (his call, Dec 1)', () => {
    const tl64 = { rateA: 1, rateB: 1, tAstart: 0, wallStart: 0, wallEnd: 64, wallB0: 0, tBin: 0 };
    it('a 180 ms late B is measured (beyond the old 130 ms cap, inside the new one)', () => {
        const c = measurePhaseWindows(kicks(124, 0.3, 70), kicks(124, 0.48, 70), tl64);
        expect(c.pairs).toBeGreaterThanOrEqual(3);
        expect(Math.abs(c.offsetMs - 180)).toBeLessThan(15);
    });
    it('a 215 ms late B is refused, not squeezed to 200 ms', () => {
        const c = measurePhaseWindows(kicks(124, 0.3, 70), kicks(124, 0.515, 70), tl64);
        expect(c.pairs).toBe(0);
        expect(c.dBin).toBe(0); expect(c.rateMul).toBe(1);
    });
});
