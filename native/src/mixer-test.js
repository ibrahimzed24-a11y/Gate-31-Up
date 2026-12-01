'use strict';
const out = document.getElementById('out'), OUT = 48000, SR = 44100;
function clicks(bpm, seconds, first = 0) { const a = new Float32Array(Math.ceil(SR * seconds)); const sp = SR * 60 / bpm; for (let t = first; t < a.length - 2; t += sp) { const i = Math.floor(t), f = t - i; a[i] += 1 - f; a[i + 1] += f; } return a; }
function centroids(buf, thr = 0.25) { const r = []; for (let i = 2; i < buf.length - 3; i++) if (buf[i] > thr && buf[i] >= buf[i - 1] && buf[i] > buf[i + 1]) { let s = 0, w = 0; for (let k = -2; k <= 2; k++) { const v = Math.max(0, buf[i + k]); s += v * (i + k); w += v; } r.push(s / w); i += 20; } return r; }
async function run(seconds, setup) {
  const ctx = new OfflineAudioContext(2, OUT * seconds, OUT); const m = new G31Mixer(ctx); await m.init('engine/mixer-worklet.js'); m.setSplit(true); setup(m); await m.sync();
  const b = await ctx.startRendering(); return { A: b.getChannelData(0), B: b.getChannelData(1) };
}
function phaseSeries(A, B) { // at each master click, signed offset (ms) to the nearest slave click
  const a = centroids(A), b = centroids(B); const r = [];
  for (const t of a) { let best = null; for (const u of b) { const d = u - t; if (best === null || Math.abs(d) < Math.abs(best)) best = d; } r.push({ t: t / OUT, ms: best / OUT * 1000 }); }
  return r;
}
function goertzel(x, f, s, n) { let re = 0, im = 0; const w = 2 * Math.PI * f / OUT; for (let i = 0; i < n; i++) { const v = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))); re += v * Math.cos(w * i); im -= v * Math.sin(w * i); } return 2 * Math.hypot(re, im) / n; }
function tone(freqs, seconds, amps) { const a = new Float32Array(SR * seconds); freqs.forEach((f, j) => { for (let i = 0; i < a.length; i++) a[i] += amps[j] * Math.sin(2 * Math.PI * f * i / SR); }); return a; }
(async () => {
  const res = [], D = 30, base = SR * 60 / 126, start = 0.3 * base;
  const setupClicks = (sync, slaveBpmActual, kP) => (m) => {
    m.load(0, clicks(120, D + 2), SR, 120, 0); m.load(1, clicks(slaveBpmActual, D + 2), SR, 126, 0);
    m.play(0, 1, 0); m.play(1, 1, start); m.setSync(sync, 0, kP ? { kP } : {});
  };
  const report = (name, ser) => {
    const at = (s) => { const p = ser.reduce((b, x) => Math.abs(x.t - s) < Math.abs(b.t - s) ? x : b); return p.ms.toFixed(2); };
    let conv = null; for (let i = 0; i < ser.length; i++) if (ser.slice(i).every((x) => Math.abs(x.ms) < 1)) { conv = ser[i].t; break; }
    const tail = ser.filter((x) => x.t > 15).map((x) => Math.abs(x.ms)); const mx = tail.length ? Math.max(...tail) : NaN;
    res.push(`${name}: offset ms at 1s/5s/10s/20s/29s = ${[1, 5, 10, 20, 29].map(at).join(' / ')}; converged(<1 ms) at ${conv === null ? 'never' : conv.toFixed(1) + ' s'}; max |offset| after 15 s = ${mx.toFixed(3)} ms`);
  };
  let r;
  r = await run(D, setupClicks(false, 126)); report('S1 open loop, slave 126 BPM exact, start phase +0.3 beat, no sync', phaseSeries(r.A, r.B));
  r = await run(D, setupClicks(true, 126)); report('S2 closed loop, same start', phaseSeries(r.A, r.B));
  r = await run(D, setupClicks(false, 126.05)); report('S3 open loop, slave declared 126.000 but really 126.050 (analyzer error)', phaseSeries(r.A, r.B));
  r = await run(D, setupClicks(true, 126.05)); report('S4 closed loop, same analyzer error', phaseSeries(r.A, r.B));
  // S5: master played at speed 1.04 (tempo change on master), slave must follow
  r = await run(D, (m) => { m.load(0, clicks(120, D * 1.1), SR, 120, 0); m.load(1, clicks(126, D * 1.1), SR, 126, 0); m.play(0, 1.04, 0); m.play(1, 1, start); m.setSync(true, 0); });
  report('S5 closed loop, master at speed 1.04', phaseSeries(r.A, r.B));
  // U1: static EQ isolation, single tone through deck 0, lane value 0 on the cut band, others 1. dB relative to the same tone with EQ flat.
  const amp = async (f, lane) => { const rr = await run(4, (m) => { m.load(0, tone([f], 6, [0.5]), SR, 120, 0); m.play(0, 1, 0); if (lane) m.setLane(0, lane, [0], [0]); }); return goertzel(rr.A, f, OUT, OUT * 2); };
  const db = (x, ref) => (x > 0 ? 20 * Math.log10(x / ref) : -Infinity).toFixed(1);
  for (const [f, lane] of [[80, 'low'], [5000, 'high'], [1000, 'mid']]) { const ref = await amp(f, null); const cut = await amp(f, lane); res.push(`U1 ${f} Hz: flat ${db(ref, 0.5)} dB vs unity, with ${lane} cut ${db(cut, ref)} dB`); }
  for (const [f, lane] of [[80, 'mid'], [80, 'high'], [5000, 'low'], [5000, 'mid']]) { const ref = await amp(f, null); const cut = await amp(f, lane); res.push(`U1 ${f} Hz with ${lane} cut (other band, should stay near 0): ${db(cut, ref)} dB`); }
  // T1: 64-bar bass-swap transition at 120 BPM: A = 50 Hz + 5 kHz, B = 80 Hz + 4 kHz
  const bars = 64, T = Math.ceil(bars * 2 + 20 + 10);
  r = await run(T, (m) => {
    m.load(0, tone([50, 5000], T + 2, [0.4, 0.4]), SR, 120, 0); m.load(1, tone([80, 4000], T + 2, [0.4, 0.4]), SR, 120, 0); m.play(0, 1, 0); m.play(1, 1, 0);
    m.applyTransition({ startFrame: OUT * 10, bars, outDeck: 0, inDeck: 1, bpm: 120 }, OUT);
  });
  const sF = 10, eF = sF + bars * 2, mid = sF + bars;
  const row = (label, t) => { const s = Math.round(t * OUT), n = OUT; return `${label} t=${t}s: A bass ${goertzel(r.A, 50, s, n).toFixed(3)} A high ${goertzel(r.A, 5000, s, n).toFixed(3)} | B bass ${goertzel(r.B, 80, s, n).toFixed(3)} B high ${goertzel(r.B, 4000, s, n).toFixed(3)}`; };
  res.push('T1 64-bar (128 s) bass swap, band amplitudes (1 s windows, 0.4 = full):');
  [[ 'before start', 5], ['near start', sF + 1], ['just before midpoint', mid - 3], ['just after midpoint', mid + 2], ['before end', eF - 3], ['after end', eF + 3]].forEach(([l, t]) => res.push('  ' + row(l, t)));
  out.textContent = res.join('\n'); document.title = 'done';
})().catch((e) => { out.textContent = 'ERROR ' + (e && e.stack || e); document.title = 'done'; });
