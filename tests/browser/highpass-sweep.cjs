// Browser check: Filter Sweep in high-pass mode thins the lows of A and leaves the highs, and the chain bass-swap hand-off. Run with the dev server on :3111.
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext(); await ctx.addInitScript(()=>{localStorage.setItem('gate31.setup','done');localStorage.setItem('gate31.guide','done');});
  const p = await ctx.newPage(); p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => { if (m.type()==='error') console.log('CERR', m.text().slice(0,200)); });
  await p.goto('http://localhost:3111/', { waitUntil: 'networkidle' });
  await p.getByRole('tab', { name: 'STUDIO' }).click(); await p.waitForTimeout(800);
  const res = await p.evaluate(async () => {
    const S = window.__g31studio; const SR = 48000, DUR = 40;
    const meta = (id) => ({ id, name: id, duration: DUR, bpm: 120, firstBeat: 0, key: 'C', camelot: '8B', bpmConf: 1, hi: new Float32Array(10) });
    const mk = (fn) => { const bf = new AudioBuffer({ length: SR * DUR, sampleRate: SR, numberOfChannels: 2 }); for (let c = 0; c < 2; c++) { const d = bf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = fn(i / SR, i); } return bf; };
    const sin = (f, t) => Math.sin(2 * Math.PI * f * t);
    let seed = 1; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
    const tones = { A: mk((t) => 0.2 * sin(80, t) + 0.2 * sin(4000, t)), B: mk((t) => 0.2 * sin(100, t) + 0.2 * sin(3000, t)) };
    const noiseA = mk(() => 0.2 * rnd()); const sine1k = mk((t) => 0.3 * sin(1000, t)); const silent = mk(() => 0);
    const ma = meta('a'), mb = meta('b');
    const base = S.defaultSpec(ma, mb); base.masterBpm = 120; base.startBeatA = 8; base.lengthBeats = 16; base.slideBeats = 0; base.bInBeat = 0; base.fx = base.fx.map((f) => ({ ...f, on: false })); const cut = JSON.parse(JSON.stringify(base.curves.xfade)); const hardCut = [{ beat: 0, v: 0 }, { beat: 15, v: 0 }, { beat: 16, v: 1 }];
    const tl = S.timeline(base, ma, mb); const T0 = 0.05 + tl.wallStart, beat = 0.5;
    const render = async (A, B, plugins, hc) => { const spec = { ...base, plugins }; if (hc) spec.curves = { ...base.curves, xfade: hardCut }; const r = await S.renderMixWav(SR, { buf: A, meta: ma }, { buf: B, meta: mb }, spec, null); return r.buffer.getChannelData(0); };
    const pl = (plugin, startBeat, lengthBeats, amount, main, extra = {}) => ({ id: 'x', plugin, on: true, startBeat, lengthBeats, amount, main, sync: 'beat', curve: 'lin', trigger: 'auto', ...extra });
    const gz = (d, f, t0, t1) => { const i0 = Math.floor(t0 * SR), i1 = Math.floor(t1 * SR); let re = 0, im = 0; for (let i = i0; i < i1; i++) { const w = 2 * Math.PI * f * i / SR; re += d[i] * Math.cos(w); im += d[i] * Math.sin(w); } return 2 * Math.hypot(re, im) / (i1 - i0); };
    const bt = (k) => T0 + k * beat; const out = {};
    const baseTones = await render(tones.A, tones.B, []); const baseTones2 = baseTones;
    { const d = await render(tones.A, tones.B, [pl('filterSweep', 0, 16, 100, 100, { mode: 'hp' })]);
      out.highpass = { lf_base_early: gz(baseTones2, 80, bt(0.5), bt(2)), lf_hp_early: gz(d, 80, bt(0.5), bt(2)), lf_base_late: gz(baseTones2, 80, bt(12), bt(15)), lf_hp_late: gz(d, 80, bt(12), bt(15)), hf_base_late: gz(baseTones2, 4000, bt(12), bt(15)), hf_hp_late: gz(d, 4000, bt(12), bt(15)) };
      const lp = await render(tones.A, tones.B, [pl('filterSweep', 0, 16, 100, 30)]);
      out.lowpass_unchanged = { hf_lp_late: gz(lp, 4000, bt(12), bt(15)), hf_base_late: gz(baseTones2, 4000, bt(12), bt(15)) }; }
    { const d = await render(tones.A, tones.B, [pl('filterSweep', 0, 16, 100, 100, { mode: 'hp', target: 'B' })]);
      out.highpass_on_B = { B100_base: gz(baseTones2, 100, bt(12), bt(15)), B100_hp: gz(d, 100, bt(12), bt(15)), B3000_base: gz(baseTones2, 3000, bt(12), bt(15)), B3000_hp: gz(d, 3000, bt(12), bt(15)), A80_base: gz(baseTones2, 80, bt(2), bt(4)), A80_with: gz(d, 80, bt(2), bt(4)) }; }
    return out;
  });
  console.log(JSON.stringify(res, null, 1));
  await b.close();
})();
