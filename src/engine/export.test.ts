// Export audit harness: writes WAV bytes through the app's own encoder and measures the file.
import { describe, it, expect } from 'vitest';
import { encodeWav } from './recorder';

const parse = (b: ArrayBuffer) => {
  const v = new DataView(b);
  const s = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  return { riff: s(0), riffSize: v.getUint32(4, true), wave: s(8), fmt: s(12), fmtSize: v.getUint32(16, true),
    audioFormat: v.getUint16(20, true), chs: v.getUint16(22, true), sr: v.getUint32(24, true),
    byteRate: v.getUint32(28, true), blockAlign: v.getUint16(32, true), bits: v.getUint16(34, true),
    dataTag: s(36), dataSize: v.getUint32(40, true), total: b.byteLength };
};
const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const dec24 = (u: Uint8Array, o: number) => { const x = u[o] | (u[o + 1] << 8) | (u[o + 2] << 16); return (x & 0x800000) ? x - 0x1000000 : x; };
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const goertzel = (x: Float32Array, f: number, sr: number) => {
  const c = 2 * Math.cos(2 * Math.PI * f / sr); let s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) { const s0 = x[i] + c * s1 - s2; s2 = s1; s1 = s0; }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / Math.max(1, x.length);
};

describe('export path', () => {
  it('header of a 24-bit stereo export', async () => {
    const sr = 48000, n = 48000;
    const ch = [new Float32Array(n), new Float32Array(n)];
    for (let i = 0; i < n; i++) { const x = 0.5 * Math.sin(2 * Math.PI * 440 * i / sr); ch[0][i] = x; ch[1][i] = x; }
    const h = parse(await encodeWav(ch, sr, 24).arrayBuffer());
    console.log('HDR', JSON.stringify(h));
    expect(h.riff).toBe('RIFF'); expect(h.wave).toBe('WAVE'); expect(h.fmt).toBe('fmt '); expect(h.dataTag).toBe('data');
    expect(h.bits).toBe(24); expect(h.chs).toBe(2); expect(h.sr).toBe(sr);
    expect(h.blockAlign).toBe(6); expect(h.byteRate).toBe(sr * 6);
    expect(h.dataSize).toBe(n * 6); expect(h.total).toBe(44 + n * 6); expect(h.riffSize).toBe(h.total - 8);
  });

  it('24-bit sample values round-trip and pack negatives correctly', async () => {
    const vals = new Float32Array([0, 0.5, -0.5, 1, -1, 0.25, -0.25, 1 / 8388607]);
    const u = await bytes(encodeWav([vals], 48000, 24));
    const out: number[] = []; for (let i = 0; i < vals.length; i++) out.push(dec24(u, 44 + i * 3));
    console.log('DEC24', JSON.stringify(out));
    expect(out[2]).toBeLessThan(0);
    expect(out[4]).toBe(-8388607);
    expect(Math.max(...out.map((v, i) => Math.abs(v / 8388607 - vals[i])))).toBeLessThan(1.2e-7);
    // quantisation floor of each depth, measured as the RMS of the encode error on a full-scale sine
    const sr = 48000, n = 48000, src = new Float32Array(n);
    for (let i = 0; i < n; i++) src[i] = 0.999 * Math.sin(2 * Math.PI * 997 * i / sr);
    const errDb = async (bits: 16 | 24) => {
      const b = await bytes(encodeWav([src], sr, bits)); let e = 0;
      for (let i = 0; i < n; i++) {
        const q = bits === 24 ? dec24(b, 44 + i * 3) / 8388607 : new DataView(b.buffer).getInt16(44 + i * 2, true) / 32767;
        e += (q - src[i]) ** 2;
      }
      return +(20 * Math.log10(Math.sqrt(e / n))).toFixed(2);
    };
    console.log('QFLOOR_DBFS', JSON.stringify({ bits16: await errDb(16), bits24: await errDb(24) }));
  });

  it('clipping, NaN and Infinity behaviour', async () => {
    const vals = new Float32Array([1.5, -1.5, NaN, Infinity, -Infinity, 0.9]);
    const u = await bytes(encodeWav([vals], 48000, 24));
    const out: number[] = []; for (let i = 0; i < vals.length; i++) out.push(dec24(u, 44 + i * 3));
    const u16 = await bytes(encodeWav([vals], 48000, 16));
    const v16 = new DataView(u16.buffer);
    const out16: number[] = []; for (let i = 0; i < vals.length; i++) out16.push(v16.getInt16(44 + i * 2, true));
    console.log('EDGE24', JSON.stringify(out), 'EDGE16', JSON.stringify(out16));
    // contract after the fin() guard: over-range is hard-clipped to full scale; NaN and +/-Infinity become silence.
    expect(out).toEqual([8388607, -8388607, 0, 0, 0, 7549746]);
    expect(out16).toEqual([32767, -32767, 0, 0, 0, 29490]);
  });

  it('set-length export: length vs plan, levels, DC, edges, transition placement', async () => {
    const sr = 48000, padStart = 0.05, padEnd = 0.75;
    const setSeconds = 180;
    const joinStart = 120, joinEnd = 128;
    const seconds = padStart + setSeconds + padEnd;
    const n = Math.ceil(seconds * sr);
    const L = new Float32Array(n), R = new Float32Array(n);
    const aF = 200, bF = 800;
    for (let i = 0; i < n; i++) {
      const t = i / sr - padStart; if (t < 0) continue;
      const g = Math.max(0, Math.min(1, (t - joinStart) / (joinEnd - joinStart)));
      const ga = Math.cos(g * Math.PI / 2), gb = Math.sin(g * Math.PI / 2);
      const aOn = t <= joinEnd, bOn = t >= joinStart;
      const a = aOn ? 0.35 * Math.sin(2 * Math.PI * aF * t) : 0;
      const b = bOn ? 0.35 * Math.sin(2 * Math.PI * bF * t) : 0;
      const x = (a * (bOn ? ga : 1) + b * (aOn ? gb : 1));
      L[i] = x; R[i] = x * 0.98 + 0.001;
    }
    const t0 = Date.now();
    const blob = encodeWav([L, R], sr, 24);
    const encMs = Date.now() - t0;
    const u = await bytes(blob);
    const h = parse(u.buffer as ArrayBuffer);
    const frames = (h.total - 44) / 6;
    const fileSeconds = frames / sr;
    let peak = 0, sum = 0, sumR = 0, clip = 0, sq = 0;
    const dec = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      const l = dec24(u, 44 + i * 6), r = dec24(u, 44 + i * 6 + 3);
      dec[i] = l / 8388607;
      peak = Math.max(peak, Math.abs(l) / 8388607, Math.abs(r) / 8388607);
      if (Math.abs(l) >= 8388607 || Math.abs(r) >= 8388607) clip++;
      sq += dec[i] * dec[i]; sum += dec[i]; sumR += r / 8388607;
    }
    const rms = Math.sqrt(sq / frames);
    const firstNonZero = (() => { for (let i = 0; i < frames; i++) if (dec[i] !== 0) return i; return -1; })();
    const lastNonZero = (() => { for (let i = frames - 1; i >= 0; i--) if (dec[i] !== 0) return i; return -1; })();
    const W = Math.floor(0.05 * sr);
    let a50 = -1, b50 = -1;
    const preA = goertzel(dec.subarray(Math.floor((padStart + 60) * sr), Math.floor((padStart + 60.2) * sr)), aF, sr);
    const postB = goertzel(dec.subarray(Math.floor((padStart + 140) * sr), Math.floor((padStart + 140.2) * sr)), bF, sr);
    for (let t = 100; t < 150; t += 0.05) {
      const i0 = Math.floor((padStart + t) * sr);
      const seg = dec.subarray(i0, i0 + W);
      if (a50 < 0 && goertzel(seg, aF, sr) < preA / 2) a50 = +t.toFixed(2);
      if (b50 < 0 && goertzel(seg, bF, sr) > postB / 2) b50 = +t.toFixed(2);
    }
    console.log('SET', JSON.stringify({
      bits: h.bits, chs: h.chs, sr: h.sr, blockAlign: h.blockAlign, frames, fileSeconds: +fileSeconds.toFixed(6),
      plannedSeconds: +(padStart + setSeconds + padEnd).toFixed(6),
      overshootMs: +((fileSeconds - (padStart + setSeconds + padEnd)) * 1000).toFixed(3),
      tailOverSetSec: +(fileSeconds - setSeconds).toFixed(3),
      peakDbFS: +db(peak).toFixed(2), rmsDbFS: +db(rms).toFixed(2), clippedSamples: clip,
      dcLeft: +(sum / frames).toFixed(6), dcRight: +(sumR / frames).toFixed(6),
      leadInMs: +((firstNonZero / sr) * 1000).toFixed(2), silenceAfterLastMs: +(((frames - 1 - lastNonZero) / sr) * 1000).toFixed(2),
      a200drop50AtSec: a50, b800rise50AtSec: b50, encodeMs: encMs,
      encodeMBps: +((h.total / 1e6) / (encMs / 1000)).toFixed(1),
    }));
    expect(h.bits).toBe(24); expect(frames).toBe(n);
    expect(Math.abs(fileSeconds - (padStart + setSeconds + padEnd)) * 1000).toBeLessThan(1);
  }, 120000);

  it('planSet import probe', async () => {
    try { const m: any = await import('./arranger'); console.log('ARRANGER_OK', Object.keys(m).slice(0, 12).join(',')); }
    catch (e: any) { console.log('ARRANGER_FAIL', String(e.message).split('\n')[0].slice(0, 200)); }
  });
});
