import { describe, expect, it } from 'vitest';
import { encodeWav, joinChunks } from '../src/engine/recorder';
import { PerfStats } from '../src/engine/perf';

describe('WAV encoding', () => {
    it('writes a valid 16-bit PCM stereo WAV header', async () => {
        const sr = 44100, n = 100;
        const l = new Float32Array(n).fill(0.5), r = new Float32Array(n).fill(-0.5);
        const blob = encodeWav([l, r], sr);
        const b = new Uint8Array(await blob.arrayBuffer());
        const s = (o: number, len: number) => String.fromCharCode(...b.slice(o, o + len));
        expect(s(0, 4)).toBe('RIFF');
        expect(s(8, 4)).toBe('WAVE');
        expect(s(36, 4)).toBe('data');
        const dv = new DataView(b.buffer);
        expect(dv.getUint16(22, true)).toBe(2);        // channels
        expect(dv.getUint32(24, true)).toBe(sr);       // sample rate
        expect(dv.getUint16(34, true)).toBe(16);       // bits
        expect(dv.getUint32(40, true)).toBe(n * 4);    // data bytes
        expect(b.length).toBe(44 + n * 4);
        // 0.5 -> 16383/16384-ish, -0.5 negative
        expect(dv.getInt16(44, true)).toBeGreaterThan(16000);
        expect(dv.getInt16(46, true)).toBeLessThan(-16000);
    });
    it('clips out-of-range samples instead of wrapping', async () => {
        const blob = encodeWav([new Float32Array([2, -2])], 44100);
        const dv = new DataView(await blob.arrayBuffer());
        expect(dv.getInt16(44, true)).toBe(32767);
        expect(dv.getInt16(46, true)).toBe(-32767);
    });
    it('joinChunks concatenates in order', () => {
        const out = joinChunks([new Float32Array([1, 2]), new Float32Array([3]), new Float32Array([4, 5])]);
        expect(Array.from(out)).toEqual([1, 2, 3, 4, 5]);
    });
});

describe('perf stats', () => {
    it('records loads, caps at 20, and averages', () => {
        const p = new PerfStats();
        for (let i = 0; i < 25; i++) p.recordLoad({ name: 't' + i, decodeMs: 10, analysisMs: 10, totalMs: 20 });
        expect(p.loads.length).toBe(20);
        expect(p.avgTotal()).toBe(20);
        const s = p.summary();
        expect(s.count).toBe(20);
        expect(s.last?.name).toBe('t24');
    });
});
