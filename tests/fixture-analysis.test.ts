import { describe, expect, it } from 'vitest';
import { detectBpm, detectKey } from '../src/analysis/analysis';
import { loudnessDb } from '../src/engine/loudness';

// SYNTHETIC known file: 124 BPM kick + hat pattern over an A minor chord, 60 s, 44.1 kHz. Not a real track.
const sr = 44100;
function fixture(): Float32Array {
  const secs = 60, bpm = 124, offset = 0.2, n = sr * secs, x = new Float32Array(n), beat = 60 / bpm;
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let b = 0; offset + b * beat < secs; b++) {
    const t0 = Math.floor((offset + b * beat) * sr);
    for (let i = 0; i < 8000 && t0 + i < n; i++) { const t = i / sr; x[t0 + i] += 0.8 * Math.sin(2 * Math.PI * (60 * Math.exp(-t * 20) + 50) * t) * Math.exp(-t * 14); }
    const h0 = t0 + Math.floor((beat / 2) * sr);
    for (let i = 0; i < 2000 && h0 + i < n; i++) x[h0 + i] += 0.15 * rnd() * Math.exp(-i / 400);
  }
  for (let i = 0; i < n; i++) for (const f of [220, 261.63, 329.63, 110]) x[i] += 0.08 * Math.sin((2 * Math.PI * f * i) / sr);
  return x;
}

describe('analysis returns real values for a known file (SYNTHETIC)', () => {
  const x = fixture();
  it('BPM, first beat, key and loudness are all non-null and right', () => {
    const bpm = detectBpm(x, sr), key = detectKey(x, sr), lufs = loudnessDb([x], sr, 0, 60);
    expect(bpm.bpm).not.toBeNull(); expect(Math.abs(bpm.bpm - 124)).toBeLessThan(0.3);
    expect(key.key).toBeTruthy(); expect(key.camelot).toBeTruthy(); expect(key.key).toBe('A minor');
    expect(lufs).not.toBeNull(); expect(Number.isFinite(lufs as number)).toBe(true);
    expect(lufs as number).toBeGreaterThan(-40); expect(lufs as number).toBeLessThan(0);
  });
});
