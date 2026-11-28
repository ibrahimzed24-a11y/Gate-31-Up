// Browser audio check for the transition plugins (run with the dev server on :3111: node tests/browser/plugins-audio.cjs). Renders each plugin offline and measures it against a no-plugin render. Needs playwright-core and Chrome.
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
    const baseTones = await render(tones.A, tones.B, []);
    // filter sweep
    { const d = await render(tones.A, tones.B, [pl('filterSweep', 0, 16, 100, 30)]); out.filterSweep = { hf_base: gz(baseTones, 4000, bt(10), bt(12)), hf_plug: gz(d, 4000, bt(10), bt(12)), lf_base: gz(baseTones, 80, bt(10), bt(12)), lf_plug: gz(d, 80, bt(10), bt(12)) }; }
    // bass swap, 8 beats, swap at 50%
    { const d = await render(tones.A, tones.B, [pl('bassSwap', 0, 8, 100, 50)]);
      out.bassSwap = { A80_before: [gz(baseTones, 80, bt(1), bt(3)), gz(d, 80, bt(1), bt(3))], A80_after: [gz(baseTones, 80, bt(5.5), bt(7.5)), gz(d, 80, bt(5.5), bt(7.5))], B100_before: [gz(baseTones, 100, bt(1), bt(3)), gz(d, 100, bt(1), bt(3))], B100_after: [gz(baseTones, 100, bt(5.5), bt(7.5)), gz(d, 100, bt(5.5), bt(7.5))] }; }
    // echo out: tail after A stops (A stops at beat 16)
    { const d = await render(tones.A, silent, [pl('echoOut', 4, 8, 80, 50)], 1); const b2 = await render(tones.A, silent, [], 1);
      out.echoOut = { tail_base: gz(b2, 4000, bt(16.5), bt(19)), tail_plug: gz(d, 4000, bt(16.5), bt(19)), tail_plug_late: gz(d, 4000, bt(30), bt(33)), tail_early: [gz(b2, 4000, bt(8), bt(10)), gz(d, 4000, bt(8), bt(10))] }; }
    { const corr = (d, t0, t1, lag) => { const i0 = Math.floor(t0 * SR), i1 = Math.floor(t1 * SR), L = Math.round(lag * SR); let s = 0, a = 0, c = 0; for (let i = i0; i < i1; i++) { s += d[i] * d[i - L]; a += d[i] * d[i]; c += d[i - L] * d[i - L]; } return s / Math.sqrt(a * c + 1e-12); };
      const base2 = await render(noiseA, silent, []); const d = await render(noiseA, silent, [pl('beatRepeat', 4, 2, 100, 50)]);
      out.beatRepeat = { corr_base: corr(base2, bt(4.5), bt(5.8), 0.125), corr_plug: corr(d, bt(4.5), bt(5.8), 0.125), corr_after: corr(d, bt(7), bt(8), 0.125) }; }
    // reverb wash: tail after A ends
    { const d = await render(tones.A, silent, [pl('reverbWash', 4, 12, 90, 70)], 1); const b2 = await render(tones.A, silent, [], 1);
      out.reverbWash = { tail_base: gz(b2, 4000, bt(17), bt(19)), tail_plug: gz(d, 4000, bt(17), bt(19)), tail_late: gz(d, 4000, bt(22), bt(24)), early: [gz(b2, 4000, bt(8), bt(10)), gz(d, 4000, bt(8), bt(10))], dry_before: [gz(b2, 80, bt(14), bt(15.5)), gz(d, 80, bt(14), bt(15.5))] }; }
    // tape stop: 1kHz sine, start at beat 4, stop time main 40 => 0.92 s
    { const d = await render(sine1k, silent, [pl('tapeStop', 4, 1, 100, 40)]); const stopT = 0.2 + 0.4 * 1.8;
      const zc = (t0, t1) => { const i0 = Math.floor(t0 * SR), i1 = Math.floor(t1 * SR); let n = 0; for (let i = i0 + 1; i < i1; i++) if (d[i - 1] < 0 && d[i] >= 0) n++; return n / (t1 - t0); };
      const rms = (t0, t1) => { const i0 = Math.floor(t0 * SR), i1 = Math.floor(t1 * SR); let s = 0; for (let i = i0; i < i1; i++) s += d[i] * d[i]; return Math.sqrt(s / (i1 - i0)); };
      out.tapeStop = { stopT, f_before: zc(bt(3), bt(3.8)), f_early: zc(bt(4) + 0.1, bt(4) + 0.3), f_mid: zc(bt(4) + stopT * 0.5, bt(4) + stopT * 0.7), f_late: zc(bt(4) + stopT * 0.78, bt(4) + stopT * 0.9), rms_after: rms(bt(4) + stopT + 0.1, bt(4) + stopT + 0.6), rms_before: rms(bt(3), bt(3.8)) }; }
    return out;
  });
  console.log(JSON.stringify(res, null, 1));
  await b.close();
})();
