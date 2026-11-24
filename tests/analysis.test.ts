import { describe, expect, it } from 'vitest';
import { detectBpm, detectKey } from '../src/analysis/analysis';

const sr = 44100;
function synth(bpm: number, offset: number, secs: number, chord: number[]) {
  const n = sr * secs, x = new Float32Array(n), beat = 60 / bpm;
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let b = 0; offset + b * beat < secs; b++) {
    const t0 = Math.floor((offset + b * beat) * sr);
    for (let i = 0; i < 8000 && t0 + i < n; i++) { const t = i / sr; x[t0 + i] += 0.8 * Math.sin(2 * Math.PI * (60 * Math.exp(-t * 20) + 50) * t) * Math.exp(-t * 14); }
    const h0 = t0 + Math.floor((beat / 2) * sr);
    for (let i = 0; i < 2000 && h0 + i < n; i++) x[h0 + i] += 0.15 * rnd() * Math.exp(-i / 400);
  }
  for (let i = 0; i < n; i++) for (const f of chord) x[i] += 0.08 * Math.sin((2 * Math.PI * f * i) / sr);
  return x;
}
const Am = [220, 261.63, 329.63, 110], C = [261.63, 329.63, 392, 130.81];

describe('BPM detection', () => {
  for (const bpm of [98, 124, 126.5, 128, 140]) {
    it(`finds ${bpm} BPM and the first beat`, () => {
      const r = detectBpm(synth(bpm, 0.2, 90, Am), sr);
      expect(Math.abs(r.bpm - bpm)).toBeLessThan(0.3);
      const beat = 60 / bpm; let d = Math.abs(r.firstBeat - 0.2); d = Math.min(d, beat - d);
      expect(d).toBeLessThan(0.03);
    });
  }
});

describe('Key detection', () => {
  it('A minor chord bed', () => { expect(detectKey(synth(124, 0, 60, Am), sr).camelot).toBe('8A'); });
  it('C major chord bed', () => { expect(detectKey(synth(128, 0, 60, C), sr).camelot).toBe('8B'); });
});
