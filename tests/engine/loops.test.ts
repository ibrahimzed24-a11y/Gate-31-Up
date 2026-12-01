import { describe, it, expect } from 'vitest';
import { BeatMap, makeBeatLoop, makeManualLoop, halveLoop, doubleLoop, moveLoop, convertLoop, validateLoop, LoopPlayer, MAX_SEGMENTS } from '../../src/engine/loops';
// All fixtures are SYNTHETIC beat maps (no audio decoded).
const grid = (bpm: number, sr: number, n = 600) => new BeatMap(Array.from({ length: n }, (_, i) => Math.round(i * 60 * sr / bpm)), sr);

describe('beat map (SYNTHETIC)', () => {
    it('rejects bad grids loudly', () => {
        expect(() => new BeatMap([0], 48000)).toThrow(); expect(() => new BeatMap([0, 10, 10], 48000)).toThrow();
        expect(() => new BeatMap([0, 1.5], 48000)).toThrow(); expect(() => new BeatMap([0, 10], 0)).toThrow();
    });
    it('sampleAtBeat and beatAtSample invert each other, including beyond both ends', () => {
        const m = grid(120, 48000, 10);
        for (const b of [-2, 0, 1.5, 7.25, 9, 12.5]) expect(Math.abs(m.beatAtSample(m.sampleAtBeat(b)) - b)).toBeLessThan(1e-4);
        expect(m.nearestBeatSample(24000 * 3 + 5000)).toBe(24000 * 3);
    });
    it('follows variable tempo', () => {
        const b = [0]; for (let i = 0; i < 20; i++) b.push(b[i] + (i < 10 ? 24000 : 22000));
        const m = new BeatMap(b, 48000); expect(m.bpmAtSample(1000)).toBeCloseTo(120, 3); expect(m.bpmAtSample(b[15] + 1)).toBeCloseTo(130.909, 2);
    });
});

describe('loops (SYNTHETIC)', () => {
    it('a 4-beat loop at 120 BPM / 48k is exactly 96000 samples and starts on the beat', () => {
        const l = makeBeatLoop('a', grid(120, 48000), 24000 * 8 + 3000, 4);
        expect(l.startSample).toBe(24000 * 8); expect(l.endSample - l.startSample).toBe(96000);
    });
    it('same musical loop at 44.1k and 48k; convertLoop keeps its location', () => {
        const a = makeBeatLoop('a', grid(128, 44100), 44100 * 10, 8), b = makeBeatLoop('a', grid(128, 48000), 48000 * 10, 8);
        const c = convertLoop(a, 48000);
        expect(Math.abs(c.startSample - b.startSample)).toBeLessThanOrEqual(1); expect(Math.abs(c.endSample - b.endSample)).toBeLessThanOrEqual(1);
    });
    it('halve, double, move stay on the grid, also on variable tempo', () => {
        const bt = [0]; for (let i = 0; i < 100; i++) bt.push(bt[i] + (i < 50 ? 24000 : 20000)); const m = new BeatMap(bt, 48000);
        const l = makeBeatLoop('a', m, bt[48], 4), h = halveLoop(l, m), d = doubleLoop(l, m);
        expect(h.beats).toBe(2); expect(h.endSample).toBe(bt[50]); expect(d.endSample).toBe(bt[56]);
        const mv = moveLoop(l, 1, m); expect(mv.startSample).toBe(bt[52]); expect(mv.endSample).toBe(bt[56]);
        expect(moveLoop(mv, -1, m).startSample).toBe(l.startSample);
    });
    it('manual loops, snap, and validation', () => {
        const m = grid(120, 48000);
        const l = makeManualLoop('m', 24100, 48000 * 2 - 90, 48000, { map: m, snap: true }); expect([l.startSample, l.endSample]).toEqual([24000, 48000 * 2]);
        expect(() => makeManualLoop('x', 100, 105, 48000)).toThrow(/shorter/);
        expect(validateLoop({ ...l, endSample: 10 ** 9 }, 1000)).toContain('loop ends after the end of the track');
        expect(() => makeBeatLoop('x', m, 0, 0)).toThrow();
    });
});

describe('loop player (SYNTHETIC arithmetic, no audio)', () => {
    const run = (speed: number, blocks: number[], loop = makeBeatLoop('a', grid(120, 48000), 48000, 1), start = 48000) => {
        const p = new LoopPlayer(); p.set(loop); let pos = start; const seen: number[] = [];
        for (const n of blocks) { pos = p.render(pos, speed, n); seen.push(pos); }
        return { pos, p, seen, loop };
    };
    it('speed 1: wraps exactly onto the loop start, sample for sample', () => {
        const { pos, p, loop } = run(1, [24000, 1, 23999, 5]);   // start at 48000, loop [48000,72000)
        expect(p.totalWraps).toBe(2); expect(pos).toBe(loop.startSample + 5);
    });
    it('playhead never leaves the loop and wrap count matches over a long render', () => {
        const blocks = Array(5000).fill(128), { pos, p, loop } = run(1, blocks);   // 640000 frames
        expect(pos).toBeGreaterThanOrEqual(loop.startSample); expect(pos).toBeLessThan(loop.endSample);
        expect(p.totalWraps).toBe(Math.floor(640000 / 24000)); expect(pos).toBe(loop.startSample + 640000 % 24000);
    });
    it('block-size invariance at a fractional speed (1.0345): same end position within 1e-6 samples', () => {
        const a = run(1.0345, Array(1000).fill(256)).pos, b = run(1.0345, [256000]).pos, c = run(1.0345, Array(2000).fill(128)).pos;
        expect(Math.abs(a - b)).toBeLessThan(1e-6); expect(Math.abs(c - b)).toBeLessThan(1e-6);
    });
    it('tempo change mid-loop keeps the loop on its source samples', () => {
        const p = new LoopPlayer(), l = makeBeatLoop('a', grid(120, 48000), 48000, 2); p.set(l); let pos = 48000;
        for (let i = 0; i < 400; i++) { pos = p.render(pos, 0.92 + (i % 20) * 0.01, 128); expect(pos).toBeGreaterThanOrEqual(l.startSample); expect(pos).toBeLessThan(l.endSample); }
    });
    it('segments are contiguous in output frames and cover the whole block', () => {
        const p = new LoopPlayer(); p.set(makeManualLoop('s', 1000, 1300, 48000)); p.render(1200, 1.5, 128);
        let at = 0; for (let i = 0; i < p.result.segments; i++) { expect(p.outFrame[i]).toBe(at); at += p.frames[i]; } expect(at).toBe(128);
        expect(p.result.wraps).toBeGreaterThan(0);
        for (let i = 0; i < p.result.segments; i++) { const last = p.srcStart[i] + (p.frames[i] - 1) * 1.5; expect(last).toBeLessThan(1300); expect(p.srcStart[i]).toBeGreaterThanOrEqual(1000); }
    });
    it('slip mode: leaving the loop jumps to where the track would be', () => {
        const p = new LoopPlayer(), l = makeBeatLoop('a', grid(120, 48000), 48000, 1); p.set(l, true, 48000);
        let pos = 48000; for (let i = 0; i < 10; i++) pos = p.render(pos, 1, 12000);
        expect(p.exit(pos)).toBe(48000 + 120000); expect(p.isActive()).toBe(false);
    });
    it('non-slip exit continues from the current position; render after exit is linear', () => {
        const p = new LoopPlayer(); p.set(makeBeatLoop('a', grid(120, 48000), 48000, 1)); let pos = p.render(48000, 1, 30000); const e = p.exit(pos); expect(e).toBe(pos);
        expect(p.render(pos, 1, 1000)).toBe(pos + 1000);
    });
    it('a playhead already past the loop end is left alone (reloop is explicit)', () => {
        const p = new LoopPlayer(), l = makeBeatLoop('a', grid(120, 48000), 48000, 1); p.set(l);
        expect(p.render(100000, 1, 128)).toBe(100128); expect(p.reloopTarget()).toBe(48000);
    });
    it('reports bad speed and segment overflow instead of failing silently', () => {
        const p = new LoopPlayer(); p.set(makeManualLoop('s', 0, 16, 48000));
        expect(p.render(0, 0, 128)).toBe(0); expect(p.badSpeedBlocks).toBe(1);
        p.render(0, 1, 4096); expect(p.result.overflow).toBe(true); expect(p.overflowBlocks).toBe(1); expect(p.result.segments).toBe(MAX_SEGMENTS);
    });
    it('render path uses preallocated arrays only (same objects before and after, result reused)', () => {
        const p = new LoopPlayer(), arrs = [p.outFrame, p.frames, p.srcStart], res = p.result; p.set(makeBeatLoop('a', grid(120, 48000), 0, 1));
        let pos = 0; for (let i = 0; i < 20000; i++) pos = p.render(pos, 1.01, 128);
        expect([p.outFrame, p.frames, p.srcStart]).toEqual(arrs); expect(p.result).toBe(res); expect(typeof pos).toBe('number');
    });
    it('performance: 1e6 blocks of 128 frames with a short loop (SYNTHETIC, this machine)', () => {
        const p = new LoopPlayer(); p.set(makeBeatLoop('a', grid(174, 48000), 0, 1 / 4)); let pos = 0; const t = performance.now();
        for (let i = 0; i < 1e6; i++) pos = p.render(pos, 1.0007, 128);
        const ms = performance.now() - t, perBlockUs = ms * 1000 / 1e6; console.log(`loop render: ${perBlockUs.toFixed(3)} us/block`); expect(perBlockUs).toBeLessThan(50);
    });
});
