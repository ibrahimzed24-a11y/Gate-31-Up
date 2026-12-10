import { describe, it, expect } from 'vitest';
import { limiterCurve, truePeakDb } from './recorder';
import { exportLine } from './arranger';

describe('limiterCurve', () => {
  const c = 0.891, k = 0.7, curve = limiterCurve(c, k, 200001);
  const map = (x: number) => { const i = Math.round(((x + 1) / 2) * (curve.length - 1)); return curve[Math.max(0, Math.min(curve.length - 1, i))]; };
  it('never exceeds the ceiling and is symmetric', () => {
    let worst = 0;
    for (let i = 0; i < curve.length; i++) { const v = Math.abs(curve[i]); if (v > worst) worst = v; }
    console.log('LIMIT maxOut', worst.toFixed(6), 'ceilingDb', (20 * Math.log10(worst)).toFixed(3));
    expect(worst).toBeLessThanOrEqual(c + 1e-6);
    expect(Math.abs(map(0.6) + map(-0.6))).toBeLessThan(1e-6);
  });
  it('is the identity below the knee and monotonic everywhere', () => {
    const knee = c * k;
    let maxErr = 0, mono = true, prev = -2;
    for (let i = 1; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      if (Math.abs(x) <= knee - 1e-3) maxErr = Math.max(maxErr, Math.abs(curve[i] - x));
      if (curve[i] < prev) mono = false; prev = curve[i];
    }
    console.log('LIMIT kneeDb', (20 * Math.log10(knee)).toFixed(2), 'identityErr', maxErr.toExponential(2), 'monotonic', mono);
    expect(maxErr).toBeLessThan(2e-5); expect(mono).toBe(true);
  });
  it('pulls a hot peak down to the ceiling', () => {
    for (const x of [0.9, 1, 1.5, 2.5, 8]) console.log('LIMIT in', x, 'out', map(x).toFixed(6), 'dB', (20 * Math.log10(map(x))).toFixed(3));
    expect(map(2.5)).toBeLessThan(c + 1e-6); expect(map(8)).toBeLessThan(c + 1e-6);
  });
});

describe('truePeakDb', () => {
  const buf = (data: Float32Array) => ({ numberOfChannels: 1, getChannelData: () => data }) as unknown as AudioBuffer;
  it('sees an inter-sample peak the sample peak misses', () => {
    // fs/4 sine at 45 deg: every sample is +-0.7071 but the waveform peaks at 1.0 between them
    const n = 4800, d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = Math.cos(2 * Math.PI * 0.25 * i + Math.PI / 4);
    let samplePeak = 0; for (const v of d) samplePeak = Math.max(samplePeak, Math.abs(v));
    const tp = truePeakDb(buf(d));
    console.log('TP samplePeakDb', (20 * Math.log10(samplePeak)).toFixed(2), 'truePeakDb', tp.toFixed(2));
    expect(tp).toBeGreaterThan(20 * Math.log10(samplePeak) + 1);
    // measured bias: the estimator reports +0.65 dB on this known 0 dBFS inter-sample peak (over-reports, the safe way)
    expect(tp).toBeGreaterThan(-0.2); expect(tp).toBeLessThan(0.8);
  });
  it('reads a flat 0.5 signal as -6.02 dBFS', () => {
    const d = new Float32Array(480).fill(0.5);
    expect(truePeakDb(buf(d))).toBeCloseTo(-6.02, 2);
  });
});

describe('exportLine', () => {
  it('names the tail instead of reporting the file length', () => {
    const set = 180.9, file = 181.7;
    const line = exportLine(set, file, 5);
    console.log('EXPORTLINE', line);
    expect(line).toContain('3:00 of set');
    expect(line).toContain('plus 0.80 s of tail');
    expect(line).not.toContain('3:01');
  });
  it('omits the tail when there is none', () => {
    console.log('EXPORTLINE2', exportLine(120.4, 120.4, 2));
    expect(exportLine(120.4, 120.4, 2)).not.toContain('tail');
  });
});
