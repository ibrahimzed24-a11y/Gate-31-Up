// Browser measurement of the seamless main-to-main swap (run with the dev server on :3111: node tests/browser/seamless-swap.cjs).
// SYNTHETIC tracks only: A has a 62 Hz kick on every beat + a 36 Hz bass; B has a 110 Hz kick + a 46 Hz bass (different pitches so each can be measured on its own).
// Renders the 8-bar window offline with the OLD default shape (low EQ lane follows the crossfade) and the NEW shape (shapeFor: bass hand-off),
// then per beat measures how much of each track's kick and bass is present, relative to that track playing alone at full level.
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext(); await ctx.addInitScript(()=>{localStorage.setItem('gate31.setup','done');localStorage.setItem('gate31.guide','done');});
  const p = await ctx.newPage(); p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://localhost:3111/', { waitUntil: 'networkidle' });
  await p.getByRole('tab', { name: 'STUDIO' }).click(); await p.waitForTimeout(800);
  const res = await p.evaluate(async () => {
    const S = window.__g31studio; const SR = 48000, DUR = 40, BEAT = 0.5, L = 32;
    const meta = (id) => ({ id, name: id, duration: DUR, bpm: 120, firstBeat: 0, key: 'C', camelot: '8B', bpmConf: 1, hi: new Float32Array(10) });
    const mk = (kf, bf) => { const bf2 = new AudioBuffer({ length: SR * DUR, sampleRate: SR, numberOfChannels: 2 }); for (let c = 0; c < 2; c++) { const d = bf2.getChannelData(c); for (let i = 0; i < d.length; i++) { const t = i / SR, ph = t % BEAT; d[i] = 0.5 * Math.sin(2 * Math.PI * kf * ph) * Math.exp(-ph * 22) * Math.min(1, ph * 400) + 0.2 * Math.sin(2 * Math.PI * bf * t); } } return bf2; };
    const A = mk(62, 36), B = mk(110, 46), ma = meta('a'), mb = meta('b');
    const gz = (d, f, t0, t1) => { const i0 = Math.floor(t0 * SR), i1 = Math.floor(t1 * SR); let re = 0, im = 0; for (let i = i0; i < i1; i++) { const w = 2 * Math.PI * f * (i - i0) / SR; re += d[i] * Math.cos(w); im += d[i] * Math.sin(w); } return 2 * Math.hypot(re, im) / (i1 - i0); };
    const base = S.defaultSpec(ma, mb); Object.assign(base, { masterBpm: 120, startBeatA: 8, lengthBeats: L, slideBeats: 0, bInBeat: 0 }); base.fx = base.fx.map((f) => ({ ...f, on: false }));
    const tl = S.timeline(base, ma, mb); const T0 = 0.05 + tl.wallStart;
    const render = async (spec, A_, B_) => { const r = await S.renderMixWav(SR, { buf: A_, meta: ma }, { buf: B_, meta: mb }, spec, null); return r.buffer.getChannelData(0); };
    const silent = new AudioBuffer({ length: SR * DUR, sampleRate: SR, numberOfChannels: 2 });
    const solo = (await render({ ...base, curves: { ...base.curves, xfade: S.linearBeats ? base.curves.xfade.map((p) => ({ ...p, v: 0 })) : base.curves.xfade } }, A, silent));
    const refA = { kick: gz(solo, 62, T0 - 4 * BEAT + 0.005, T0 - 4 * BEAT + 0.09), bass: gz(solo, 36, T0 - 4 * BEAT, T0 - 3 * BEAT) };
    const soloB = await render({ ...base, startBeatA: 8, curves: { ...base.curves, xfade: base.curves.xfade.map((p) => ({ ...p, v: 1 })) } }, silent, B);
    const refB = { kick: gz(soloB, 110, T0 + 30 * BEAT + 0.005, T0 + 30 * BEAT + 0.09), bass: gz(soloB, 46, T0 + 30 * BEAT, T0 + 31 * BEAT) };
    const measure = (d) => { const rows = []; for (let k = 0; k < L; k++) { const t = T0 + k * BEAT; rows.push({ k, aK: gz(d, 62, t + 0.005, t + 0.09) / refA.kick, bK: gz(d, 110, t + 0.005, t + 0.09) / refB.kick, aB: gz(d, 36, t + 0.1, t + 0.4) / refA.bass, bB: gz(d, 46, t + 0.1, t + 0.4) / refB.bass }); } return rows; };
    const oldRows = measure(await render(base, A, B));
    const sh = S.shapeFor('main-main', L); const neu = { ...base, curves: sh.curves, bassSwapBeat: sh.bassSwapBeat };
    const newRows = measure(await render(neu, A, B));
    return { refA, refB, swapBeat: sh.bassSwapBeat, oldRows, newRows };
  });
  const sum = (rows) => { const q = (f) => rows.map(f); const mx = (a) => Math.max(...a), mn = (a) => Math.min(...a);
    const bass = q(r => Math.hypot(r.aB, r.bB)), kick = q(r => Math.hypot(r.aK, r.bK)); // power sum: 1.0 = one full track
    const ovB = q(r => Math.min(r.aB, r.bB)), ovK = q(r => Math.min(r.aK, r.bK));
    const mid = rows.filter(r => r.k > 1 && r.k < rows.length - 2);
    return { bassPowerMin: +mn(mid.map(r => Math.hypot(r.aB, r.bB))).toFixed(2), bassPowerMax: +mx(mid.map(r => Math.hypot(r.aB, r.bB))).toFixed(2), kickPowerMin: +mn(mid.map(r => Math.hypot(r.aK, r.bK))).toFixed(2), kickPowerMax: +mx(mid.map(r => Math.hypot(r.aK, r.bK))).toFixed(2), maxBassOverlap: +mx(ovB.slice(2, -2)).toFixed(2), maxKickOverlap: +mx(ovK.slice(2, -2)).toFixed(2) }; };
  console.log('refs', JSON.stringify(res.refA), JSON.stringify(res.refB), 'swap beat', res.swapBeat);
  console.log('OLD default shape', JSON.stringify(sum(res.oldRows)));
  console.log('NEW bass hand-off ', JSON.stringify(sum(res.newRows)));
  console.log('NEW per beat (aK bK aB bB):'); console.log(res.newRows.filter(r => r.k % 2 === 0 || Math.abs(r.k - res.swapBeat) < 2).map(r => [r.k, r.aK, r.bK, r.aB, r.bB].map(v => +v.toFixed(2)).join(' ')).join('\n'));
  await b.close();
})();
