import { describe, expect, it } from 'vitest';
import { detectBpm } from '../src/analysis/analysis';
import { analyseBeatgrid } from '../src/engine/beatgrid';
const sr = 44100;
// beat times: constant tempo, or a linear ramp b0 -> b1 over the track
function beatsAt(bpm0: number, bpm1: number, offset: number, secs: number) { const out: number[] = []; let t = offset; while (t < secs - 0.3) { out.push(t); const frac = Math.min(1, t / secs); t += 60 / (bpm0 + (bpm1 - bpm0) * frac); } return out; }
function render(beats: number[], secs: number, swing = 0) {
  const n = sr * secs, x = new Float32Array(n); let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  beats.forEach((bt, k) => { const t0 = Math.floor(bt * sr); const amp = k % 4 === 0 ? 1 : 0.7;
    for (let i = 0; i < 8000 && t0 + i < n; i++) { const t = i / sr; x[t0 + i] += amp * 0.8 * Math.sin(2 * Math.PI * (60 * Math.exp(-t * 20) + 50) * t) * Math.exp(-t * 14); }
    const nxt = beats[k + 1] ?? bt + 0.47, h0 = Math.floor((bt + (nxt - bt) * (0.5 + swing)) * sr);
    for (let i = 0; i < 2000 && h0 + i < n; i++) x[h0 + i] += 0.15 * rnd() * Math.exp(-i / 400); });
  for (let i = 0; i < n; i++) x[i] += 0.05 * Math.sin(2 * Math.PI * 220 * i / sr);
  return x;
}
function err(grid: ReturnType<typeof analyseBeatgrid>, truth: number[]) {
  const ev = grid.beat_events.map((b) => b.time_seconds); if (!ev.length) return { n: 0, med: NaN, p95: NaN, max: NaN };
  const d = ev.map((t) => { let m = Infinity; for (const u of truth) if (Math.abs(u - t) < Math.abs(m)) m = t - u; return m * 1000; }).filter((v) => Math.abs(v) < 100).sort((a, b) => a - b);
  return { n: d.length, med: +d[Math.floor(d.length / 2)].toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1), max: +d[d.length - 1].toFixed(1) };
}
const cases: [string, number, number, number, number][] = [['steady 124', 124, 124, 0.20, 0], ['steady 128 off .37', 128, 128, 0.37, 0], ['steady 90', 90, 90, 0.10, 0], ['steady 140', 140, 140, 0.05, 0], ['swing 120', 120, 120, 0.15, 0.08], ['ramp 114-136', 114, 136, 0.2, 0], ['ramp 120-124', 120, 124, 0.2, 0]];
describe('quantize probe', () => {
  for (const [name, b0, b1, off, sw] of cases) it(name, () => {
    const secs = 90, truth = beatsAt(b0, b1, off, secs), x = render(truth, secs, sw);
    const g = analyseBeatgrid(x, sr), c = detectBpm(x, sr);
    const e = err(g, truth); const db = g.beat_events.find((b) => b.beat_in_bar === 1);
    const ramp = b0 !== b1;
    expect(g.tempo.variable).toBe(ramp);
    expect(Math.abs(e.med)).toBeLessThan(8); expect(e.p95).toBeLessThan(14);
    expect(Math.abs(g.beat_events[0].time_seconds - off) % (60 / g.tempo.global_bpm)).toBeLessThan(0.02);
    console.log(`PROBE ${name}: gridBpm=${g.tempo.global_bpm} variable=${g.tempo.variable} conf=${g.overall_confidence} cheapBpm=${c.bpm.toFixed(2)} cheapFirst=${c.firstBeat.toFixed(3)} gridFirst=${g.beat_events[0]?.time_seconds} trueFirst=${off} err(ms) med=${e.med} p95=${e.p95} max=${e.max} downbeat@${db?.time_seconds} reasons=[${g.low_confidence_reasons.join('; ')}]`);
  }, 120000);
});
