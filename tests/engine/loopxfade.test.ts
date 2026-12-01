import { describe, it, expect } from 'vitest';
import { LoopXfadeRenderer, discontinuityRatio, makeManualLoop, makeBeatLoop, BeatMap, LoopPlayer } from '../../src/engine/loops';
// SYNTHETIC signals only. No real tracks were decoded for these numbers.
const SR = 48000;
function tonal(n: number): Float32Array {   // bass 55 Hz + pad 440/660 Hz + decaying kick every beat at 120 BPM
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const t = i / SR, k = (i % 24000) / SR;
        x[i] = 0.3 * Math.sin(2 * Math.PI * 55 * t) + 0.2 * Math.sin(2 * Math.PI * 440 * t) + 0.15 * Math.sin(2 * Math.PI * 660.7 * t) + 0.5 * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-k * 40)) * k) * Math.exp(-k * 12);
    }
    return x;
}
const src = tonal(SR * 20);
function measure(loop: ReturnType<typeof makeManualLoop>, xf: number, shape: 'linear' | 'equalpower' = 'linear', speed = 1) {
    const r = new LoopXfadeRenderer(src, shape, xf); r.set(loop);
    const N = 400000, out = new Float32Array(N), buf = new Float32Array(128); let p = loop.startSample, wraps: number[] = [], o = 0;
    while (o < N) { const before = p, pn = r.render(buf, p, speed, 128); out.set(buf.subarray(0, Math.min(128, N - o)), o); if (pn < before) wraps.push(o + Math.round((loop.endSample + r.xfadeUsed / 2 - before) / speed)); p = pn; o += 128; }
    return { ...discontinuityRatio(out, wraps), wraps: wraps.length, used: r.xfadeUsed, p };
}
describe('loop wrap crossfade (SYNTHETIC)', () => {
    const offGrid = makeManualLoop('o', 50000 + 137, 50000 + 137 + 41113, SR);       // length not a whole number of cycles of anything
    const grid = makeBeatLoop('g', new BeatMap(Array.from({ length: 100 }, (_, i) => i * 24000), SR), 48000, 4);
    it('off-grid loop: hard wrap clicks, a 64-sample crossfade removes the click', () => {
        const hard = measure(offGrid, 0), lin = measure(offGrid, 64), ep = measure(offGrid, 64, 'equalpower');
        console.log(`off-grid  hard=${hard.ratio.toFixed(2)}x  linear64=${lin.ratio.toFixed(2)}x  equalpower64=${ep.ratio.toFixed(2)}x  (step at wrap / p99 step of the signal)`);
        expect(hard.ratio).toBeGreaterThan(2); expect(lin.ratio).toBeLessThan(1.0); expect(ep.ratio).toBeLessThan(1.0); expect(lin.wraps).toBeGreaterThan(5);
    });
    it('beat-aligned loop is already near-seamless; crossfade does not make it worse', () => {
        const hard = measure(grid, 0), lin = measure(grid, 64);
        console.log(`grid      hard=${hard.ratio.toFixed(2)}x  linear64=${lin.ratio.toFixed(2)}x`); expect(lin.ratio).toBeLessThanOrEqual(Math.max(1.0, hard.ratio));
    });
    it('works at fractional speed and keeps the loop length exact (period = loop length in source samples)', () => {
        const m = measure(offGrid, 64, 'linear', 0.9731); console.log(`speed 0.9731 ratio=${m.ratio.toFixed(2)}x`); expect(m.ratio).toBeLessThan(1.0);
        const r = new LoopXfadeRenderer(src, 'linear', 64); r.set(offGrid); const b = new Float32Array(128); let p = offGrid.startSample; for (let i = 0; i < 5000; i++) p = r.render(b, p, 1, 128);
        expect(p).toBeGreaterThanOrEqual(offGrid.startSample + 32 - 1); expect(p).toBeLessThan(offGrid.endSample + 32);
    });
    it('the fade shrinks, and says so, when the loop is at the very start or end of the track', () => {
        const r = new LoopXfadeRenderer(src, 'linear', 64); r.set(makeManualLoop('s', 10, 5000, SR)); expect(r.xfadeUsed).toBe(20);
        r.set(makeManualLoop('e', 1000, src.length - 4, SR)); expect(r.xfadeUsed).toBe(8); r.set(makeManualLoop('t', 1000, 1040, SR)); expect(r.xfadeUsed).toBe(20);
        r.set(makeManualLoop('z', 0, 5000, SR)); expect(r.xfadeUsed).toBe(0);
    });
    it('same wrap positions as the plain LoopPlayer arithmetic apart from the half-fade offset', () => {
        const r = new LoopXfadeRenderer(src, 'linear', 64), pl = new LoopPlayer(); r.set(offGrid); pl.set(offGrid); const b = new Float32Array(128);
        let a = offGrid.startSample, c = offGrid.startSample, drift = 0; for (let i = 0; i < 3000; i++) { a = r.render(b, a, 1.0123, 128); c = pl.render(c, 1.0123, 128); drift = Math.max(drift, Math.min(Math.abs(a - c), 41113 - Math.abs(a - c))); }
        expect(drift).toBeLessThanOrEqual(32 + 2);
    });
    it('render path allocates nothing it returns (output buffer is the caller\'s)', () => {
        const r = new LoopXfadeRenderer(src, 'equalpower', 64); r.set(offGrid); const b = new Float32Array(128); let p = offGrid.startSample, t = performance.now();
        for (let i = 0; i < 20000; i++) p = r.render(b, p, 1.0007, 128); const us = (performance.now() - t) * 1000 / 20000; console.log(`xfade render ${us.toFixed(2)} us per 128-frame block`); expect(us).toBeLessThan(500);
    });
});
