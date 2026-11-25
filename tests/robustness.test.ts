import { describe, expect, it } from 'vitest';
import { detectBpm, detectKey, downmix, peaks } from '../src/analysis/analysis';
import { analyseBeatgrid } from '../src/engine/beatgrid';

const sr = 44100;
function clicks(bpm: number, secs: number) {
  const n = sr * secs, x = new Float32Array(n), beat = 60 / bpm;
  for (let b = 0; b * beat < secs; b++) { const t0 = Math.floor(b * beat * sr); for (let i = 0; i < 3000 && t0 + i < n; i++) x[t0 + i] = 0.9 * Math.sin(2 * Math.PI * 80 * (i / sr)) * Math.exp(-i / 500); }
  return x;
}

describe('helpers', () => {
  it('downmix averages channels and passes mono through', () => {
    const a = Float32Array.of(1, 0, -1), b = Float32Array.of(0, 1, -1);
    expect(Array.from(downmix([a, b]))).toEqual([0.5, 0.5, -1]);
    expect(downmix([a])).toBe(a);
  });
  it('peaks returns the max per bucket and the requested length', () => {
    const p = peaks(Float32Array.of(0.1, -0.5, 0.2, 0.9), 2);
    expect(p.length).toBe(2); expect(p[0]).toBeCloseTo(0.5); expect(p[1]).toBeCloseTo(0.9);
  });
});

describe('edge inputs do not throw', () => {
  it('silence', () => { const x = new Float32Array(sr * 20); expect(() => detectBpm(x, sr)).not.toThrow(); expect(() => detectKey(x, sr)).not.toThrow(); });
  it('very short clip', () => { const x = new Float32Array(sr / 2).fill(0.1); expect(() => detectBpm(x, sr)).not.toThrow(); expect(() => detectKey(x, sr)).not.toThrow(); });
  it('other sample rates', () => { for (const r of [22050, 48000]) { const x = new Float32Array(r * 20); for (let i = 0; i < x.length; i++) x[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / r); expect(() => detectKey(x, r)).not.toThrow(); } });
});

describe('beatgrid', () => {
  it('finds a steady 120 BPM click track and returns ordered beats', () => {
    const g = analyseBeatgrid(clicks(120, 40), sr);
    expect(g.beat_events.length).toBeGreaterThan(40);
    expect(g.tempo_segments[0].start_bpm).toBeGreaterThan(119); expect(g.tempo_segments[0].start_bpm).toBeLessThan(121);
    for (let i = 1; i < g.beat_events.length; i++) expect(g.beat_events[i].time_seconds).toBeGreaterThan(g.beat_events[i - 1].time_seconds);
  });
});
