// Mix recording: the master output (after the safety limiter) is captured by the
// 'gate-recorder' worklet and encoded here as a 16-bit PCM WAV file.

/** AudioWorklet source: copies incoming frames to the main thread while recording is on. */
export const RECORDER_SRC = `
class Rec extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.port.onmessage = (e) => { this.on = !!(e.data && e.data.on); }; }
  process(inputs) {
    const inp = inputs[0];
    if (this.on && inp && inp[0] && inp[0].length) {
      const l = inp[0].slice(0), r = (inp[1] || inp[0]).slice(0);
      this.port.postMessage({ l, r });
    }
    return true;
  }
}
registerProcessor('gate-recorder', Rec);`;

/** Encode interleaved channel data as a PCM WAV blob (16-bit default, 24-bit for exports; pure; unit-tested). */
const fin = (x: number) => (Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0); // non-finite samples become silence, not full scale

export function encodeWav(channels: Float32Array[], sampleRate: number, bitDepth: 16 | 24 = 16): Blob {
    const chs = Math.max(1, Math.min(2, channels.length));
    const frames = channels[0] ? channels[0].length : 0;
    const bytesPerSample = bitDepth / 8, blockAlign = chs * bytesPerSample;
    const dataSize = frames * blockAlign;
    const buf = new ArrayBuffer(44 + dataSize);
    const v = new DataView(buf);
    const ws = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); v.setUint32(4, 36 + dataSize, true); ws(8, 'WAVE');
    ws(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, chs, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * blockAlign, true); v.setUint16(32, blockAlign, true); v.setUint16(34, bitDepth, true);
    ws(36, 'data'); v.setUint32(40, dataSize, true);
    let o = 44;
    const l = channels[0], r = channels[chs - 1];
    for (let i = 0; i < frames; i++) {
        if (bitDepth === 24) {
            const x = Math.round(fin(l[i]) * 8388607);
            v.setUint8(o, x & 0xff); v.setUint8(o + 1, (x >> 8) & 0xff); v.setUint8(o + 2, (x >> 16) & 0xff); o += 3;
            if (chs === 2) { const y = Math.round(fin(r[i]) * 8388607); v.setUint8(o, y & 0xff); v.setUint8(o + 1, (y >> 8) & 0xff); v.setUint8(o + 2, (y >> 16) & 0xff); o += 3; }
        } else {
            const x = fin(l[i]); v.setInt16(o, Math.round(x * 32767), true); o += 2;
            if (chs === 2) { const y = fin(r[i]); v.setInt16(o, Math.round(y * 32767), true); o += 2; }
        }
    }
    return new Blob([buf], { type: 'audio/wav' });
}

/** Join posted worklet chunks into one Float32Array per channel (pure; unit-tested). */
export function joinChunks(chunks: Float32Array[]): Float32Array {
    let n = 0; for (const c of chunks) n += c.length;
    const out = new Float32Array(n); let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
}
