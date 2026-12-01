'use strict';
// SYNTHETIC track generator: kick every beat, hat on off-beats, bass line, optional intro silence of drums.
const fs = require('fs');
function gen(bpm, seconds, sr, seed = 1, f0 = 55) {
  const n = Math.floor(sr * seconds), x = new Float32Array(n); let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 * 2 - 1; };
  const bps = bpm / 60;
  for (let i = 0; i < n; i++) {
    const t = i / sr, beat = (t * bps) % 1, off = (t * bps + 0.5) % 1;
    let v = Math.exp(-beat * 14) * Math.sin(2 * Math.PI * (50 + 60 * Math.exp(-beat * 30)) * t) * 0.7;
    v += Math.exp(-off * 40) * rnd() * 0.15; v += 0.12 * Math.sin(2 * Math.PI * f0 * t) * (off < 0.5 ? 1 : 0.4);
    x[i] = Math.max(-1, Math.min(1, v));
  }
  return x;
}
function wav(x, sr) { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(x[i] * 32767), 44 + i * 2); return b; }
module.exports = { gen, wav };
if (require.main === module) {
  fs.writeFileSync(__dirname + '/synth_120bpm_240s_SYNTHETIC.wav', wav(gen(120, 240, 44100, 1, 55), 44100));
  fs.writeFileSync(__dirname + '/synth_124bpm_240s_SYNTHETIC.wav', wav(gen(124, 240, 44100, 7, 65), 44100));
}
