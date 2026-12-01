// Engine render test in real Chromium (same engine as Electron). SYNTHETIC tracks, exact known kick times. Needs the dev server: npx next dev -p 3111
// Run: node tests/browser/engine-render.cjs   Prints ENGINE-RESULT lines and exits non-zero when a check fails.
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext(); await ctx.addInitScript(() => { localStorage.setItem('gate31.setup', 'done'); localStorage.setItem('gate31.guide', 'done'); });
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('PAGEERR', e.message));
  await p.goto('http://localhost:3111/', { waitUntil: 'networkidle' }); await p.getByRole('tab', { name: 'STUDIO' }).click(); await p.waitForTimeout(800);
  const rates = [44100, 48000, 96000]; const out = [];
  for (const SR of rates) {
    out.push(await p.evaluate(async (SR) => {
      const S = window.__g31studio, DUR = 150, BEAT = 0.5;
      const meta = (id) => ({ id, name: id, duration: DUR, bpm: 120, firstBeat: 0, key: 'C', camelot: '8B', bpmConf: 1, hi: new Float32Array(10) });
      const mk = (kf, bf) => { const bf2 = new AudioBuffer({ length: SR * DUR, sampleRate: SR, numberOfChannels: 2 }); for (let c = 0; c < 2; c++) { const d = bf2.getChannelData(c); for (let i = 0; i < d.length; i++) { const t = i / SR, ph = t % BEAT; d[i] = 0.4 * Math.sin(2 * Math.PI * kf * ph) * Math.exp(-ph * 22) * Math.min(1, ph * 400) + 0.15 * Math.sin(2 * Math.PI * bf * t); } } return bf2; };
      const A = mk(62, 36), B = mk(110, 46), ma = meta('a'), mb = meta('b');
      let spec = S.defaultSpec(ma, mb); Object.assign(spec, { masterBpm: 120, startBeatA: 8, slideBeats: 0, bInBeat: 0 });
      spec = S.applyPick(spec, 'blend', 256, { a: ma, b: mb }); spec.fx = (spec.fx || []).map((f) => ({ ...f, on: false }));
      const tl = S.timeline(spec, ma, mb), T0 = 0.05 + tl.wallStart;
      const t0 = performance.now(); const r = await S.renderMixWav(SR, { buf: A, meta: ma }, { buf: B, meta: mb }, spec, null); const renderMs = performance.now() - t0;
      const d = r.buffer.getChannelData(0), n = d.length; let peak = 0, bad = 0; for (let i = 0; i < n; i++) { const v = Math.abs(d[i]); if (!(v <= 10)) bad++; if (v > peak) peak = v; }
      const rms = (t0_, t1_) => { const i0 = Math.max(0, Math.floor(t0_ * SR)), i1 = Math.min(n, Math.floor(t1_ * SR)); let s = 0; for (let i = i0; i < i1; i++) s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, i1 - i0)); };
      const bars = []; for (let k = 0; k < 64; k++) bars.push(rms(T0 + k * 4 * BEAT, T0 + (k + 1) * 4 * BEAT));
      const onset = []; for (let k = 0; k < 8; k++) { const t = T0 + k * BEAT, a0 = Math.floor((t - 0.012) * SR), a1 = Math.floor((t - 0.004) * SR); let base = 0; for (let i = a0; i < a1; i++) base = Math.max(base, Math.abs(d[i])); let j = -1; for (let i = Math.floor((t - 0.002) * SR); i < Math.floor((t + 0.06) * SR); i++) if (Math.abs(d[i]) > base + 0.08) { j = i; break; } onset.push(j < 0 ? null : (j / SR - t) * 1000); }
      const r2 = await S.renderMixWav(SR, { buf: A, meta: ma }, { buf: B, meta: mb }, spec, null), d2 = r2.buffer.getChannelData(0); let diff = 0; for (let i = 0; i < n; i += 97) if (d2[i] !== d[i]) diff++;
      return { SR, lengthBeats: spec.lengthBeats, T0, seconds: n / SR, expectedMin: T0 + 256 * BEAT, renderMs: Math.round(renderMs), peak, nonFinite: bad, bars: bars.map((v) => +v.toFixed(4)), onsetMs: onset, determinismDiffs: diff };
    }, SR));
  }
  let fail = 0; const chk = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) fail++; };
  for (const r of out) {
    const ref = r.bars[16], mn = Math.min(...r.bars.slice(16, 62)), dipDb = 20 * Math.log10(mn / ref);
    console.log('ENGINE-RESULT SYNTHETIC ' + JSON.stringify({ SR: r.SR, lengthBeats: r.lengthBeats, seconds: +r.seconds.toFixed(2), renderMs: r.renderMs, peak: +r.peak.toFixed(3), onsetMs: r.onsetMs.map((v) => v == null ? null : +v.toFixed(2)), worstBarDipDbVsBar17: +dipDb.toFixed(2), bar1: r.bars[0], bar17: r.bars[16], bar32: r.bars[31], bar48: r.bars[47], bar64: r.bars[63] }));
    chk(r.lengthBeats === 256, `${r.SR}: transition is 256 beats (64 bars)`);
    chk(r.nonFinite === 0 && r.peak <= 1.0, `${r.SR}: no NaN and peak <= 1.0 (peak ${r.peak.toFixed(3)})`);
    chk(r.seconds >= r.expectedMin, `${r.SR}: render covers the whole transition (${r.seconds.toFixed(1)} s >= ${r.expectedMin.toFixed(1)} s)`);
    chk(dipDb > -3.5, `${r.SR}: real render, worst bar level after bar 17 within 3.5 dB of bar 17 (${dipDb.toFixed(2)} dB)`);
    chk(r.onsetMs.every((v) => v != null && Math.abs(v) < 8), `${r.SR}: first 8 kicks of track A cross the kick threshold within 8 ms after the beat clock (threshold crossing, not true onset) (${r.onsetMs.map((v) => v == null ? 'none' : v.toFixed(1)).join(',')})`);
    chk(r.determinismDiffs === 0, `${r.SR}: two renders are identical (${r.determinismDiffs} differing samples sampled)`);
  }
  const o = out.map((r) => r.onsetMs[2]); chk(Math.max(...o) - Math.min(...o) < 1.5, `kick onset differs by < 1.5 ms across 44.1/48/96 kHz (${o.map((v) => v.toFixed(2)).join(', ')} ms)`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
