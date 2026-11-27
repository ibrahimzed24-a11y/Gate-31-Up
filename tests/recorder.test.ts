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
    it('writes a valid 24-bit PCM stereo WAV for exports', async () => {
        const sr = 48000, n = 10;
        const l = new Float32Array(n).fill(0.5), r = new Float32Array(n).fill(-1);
        const blob = encodeWav([l, r], sr, 24);
        const b = new Uint8Array(await blob.arrayBuffer());
        const s = (o: number, len: number) => String.fromCharCode(...b.slice(o, o + len));
        expect(s(0, 4)).toBe('RIFF');
        const dv = new DataView(b.buffer);
        expect(dv.getUint16(22, true)).toBe(2);        // channels
        expect(dv.getUint32(24, true)).toBe(sr);       // sample rate
        expect(dv.getUint16(32, true)).toBe(6);        // block align = 2ch * 3 bytes
        expect(dv.getUint16(34, true)).toBe(24);       // bits
        expect(dv.getUint32(40, true)).toBe(n * 6);    // data bytes
        expect(b.length).toBe(44 + n * 6);
        // 0.5 -> round(4194303.5) = 4194304 = 0x400000 (little-endian 3 bytes: 00 00 40)
        expect([b[44], b[45], b[46]]).toEqual([0x00, 0x00, 0x40]);
        // -1 -> -8388607 (little-endian: 01 00 80)
        expect([b[47], b[48], b[49]]).toEqual([0x01, 0x00, 0x80]);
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
