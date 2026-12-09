# Direct-drive: the Signalsmith node alone (no deck, no engine graph, no limiter), same tone, same ctx rate, same window.
# Phase-slope estimator on a single tone (hq-node-phase.py). Validates the estimator offline first. Variant of the grid harness. Earlier: bit-exact zero-shift null test and a configure() sweep.
# python3 tests/browser/hq-node-grid.py '<shifts>' <f0> <win> '<configure json or {}>'
# (original usage) python3 tests/browser/hq-direct-drive.py "1,2,3" 110 5.4
import importlib.util, json, sys, time, urllib.request
A_ROOTS=[8,3,10,5,0,7,2,9,4,11,6,1]
shifts=[int(x) for x in sys.argv[1].split(",")]
F0=float(sys.argv[2]) if len(sys.argv)>2 else 110.0
WIN=float(sys.argv[3]) if len(sys.argv)>3 else 5.4
CFG=json.dumps({"shifts":shifts,"f0":F0,"win":WIN,"conf":json.loads(sys.argv[4]) if len(sys.argv)>4 else {}})
spec = importlib.util.spec_from_file_location('lanes','/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient
def wait_page(port, t=30):
    for _ in range(t*4):
        try:
            d=json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list'))
            for p in d:
                if p.get('type')=='page': return p['webSocketDebuggerUrl']
        except Exception: pass
        time.sleep(0.25)
    raise SystemExit('no page')
c = CDPClient(wait_page(9223)); c.sock.settimeout(240)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Page.navigate', {'url':'http://localhost:3000/'})
for _ in range(160):
    if c.eval_async("document.readyState")=='complete': break
    time.sleep(0.25)
time.sleep(1.5)
js = r"""
(async () => {
  const CFG = %s;
  const ctx = new AudioContext(); await ctx.resume();
  const SR = ctx.sampleRate, f0 = CFG.f0, WIN = CFG.win;
  await ctx.audioWorklet.addModule('/vendor/SignalsmithStretch.mjs');
  const mod = await import('/vendor/SignalsmithStretch.mjs');
  const st = await mod.default(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  const code = "class AppTap extends AudioWorkletProcessor { constructor(){super(); this.i=0; this.port.onmessage=()=>{this.i=0;};} process(inputs){ const ch=inputs[0]&&inputs[0][0]; if(ch){ this.port.postMessage({i:this.i,d:ch.slice(0)}); this.i+=ch.length; } return true } } registerProcessor('apptap', AppTap)";
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })));
  const tap = new AudioWorkletNode(ctx, 'apptap');
  const quiet = ctx.createGain(); quiet.gain.value = 0.0001;
  st.connect(tap); tap.connect(quiet); quiet.connect(ctx.destination);
  let chunks = []; tap.port.onmessage = (e) => chunks.push(e.data);
  const peak = (x, lo, hi) => {
    const n = x.length, w = new Float32Array(n);
    for (let i = 0; i < n; i++) w[i] = x[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
    const mag = (f) => { let re = 0, im = 0; const k = 2 * Math.PI * f / SR; for (let i = 0; i < n; i++) { re += w[i] * Math.cos(k * i); im -= w[i] * Math.sin(k * i); } return Math.hypot(re, im); };
    let best = lo, bm = -1;
    for (let f = lo; f <= hi; f += 0.5) { const m = mag(f); if (m > bm) { bm = m; best = f; } }
    let fb = best, bm2 = -1;
    for (let f = best - 0.6; f <= best + 0.6; f += 0.02) { const m = mag(f); if (m > bm2) { bm2 = m; fb = f; } }
    const a = mag(fb - 0.02), b = mag(fb), c2 = mag(fb + 0.02);
    return fb + 0.02 * (0.5 * (a - c2) / (a - 2 * b + c2 || 1));
  };
  const windowOf = (want) => {
    const Q = 128, need = Math.ceil(want * SR / Q);
    const runs = []; let cur = null;
    for (const ch of chunks) { if (ch.d.length !== Q) continue; if (cur && ch.i === cur.end) { cur.end += Q; cur.parts.push(ch.d); } else { cur = { start: ch.i, end: ch.i + Q, parts: [ch.d] }; runs.push(cur); } }
    runs.sort((a, b) => (b.end - b.start) - (a.end - a.start));
    const r = runs[0]; if (!r) return null;
    const skip = Math.ceil(1.5 * SR / Q);
    const parts = r.parts.slice(skip, skip + Math.min(need, r.parts.length - skip));
    if (parts.length < need) return null;
    const out = new Float32Array(parts.length * Q); let o = 0; for (const p of parts) { out.set(p, o); o += Q; }
    out.off = skip * Q; return out;
  };
  const phaseEst = (x, fref) => {
    const B = Math.round(SR * 13.75 / fref), m = Math.floor(x.length / B), ph = [], tt = [];
    for (let b = 0; b < m; b++) { let re = 0, im = 0; for (let i = b * B; i < (b + 1) * B; i++) { const a = 2 * Math.PI * fref * i / SR; re += x[i] * Math.cos(a); im -= x[i] * Math.sin(a); } ph.push(Math.atan2(im, re)); tt.push((b + 0.5) * B / SR); }
    for (let b = 1; b < m; b++) { while (ph[b] - ph[b-1] > Math.PI) ph[b] -= 2 * Math.PI; while (ph[b] - ph[b-1] < -Math.PI) ph[b] += 2 * Math.PI; }
    let st_ = 0, sp = 0; for (let b = 0; b < m; b++) { st_ += tt[b]; sp += ph[b]; } const mt = st_ / m, mp = sp / m;
    let sxx = 0, sxy = 0; for (let b = 0; b < m; b++) { sxx += (tt[b]-mt)**2; sxy += (tt[b]-mt)*(ph[b]-mp); }
    const slope = sxy / sxx; let rss = 0; for (let b = 0; b < m; b++) { const r = ph[b] - mp - slope * (tt[b]-mt); rss += r*r; }
    const se = Math.sqrt(rss / (m - 2) / sxx), hz = fref + slope / (2 * Math.PI), seHz = se / (2 * Math.PI);
    return { hz, c2sig: 1200 * Math.log2(1 + 2 * seHz / hz), blocks: m };
  };
  const validate = () => { const out = []; for (const c of [0, 5, 17, 30, -17]) { const f = f0 * Math.pow(2, c / 1200), n = Math.round(8 * SR), x = new Float32Array(n); for (let i = 0; i < n; i++) x[i] = 0.5 * Math.sin(2 * Math.PI * f * i / SR + 0.3) + 0.02 * (Math.random() - 0.5); const r = phaseEst(x, f0); out.push({ knownC: c, readC: +(1200 * Math.log2(r.hz / f0)).toFixed(3), plusMinus2sigC: +r.c2sig.toFixed(3) }); } return out; };
  if (Object.keys(CFG.conf).length) st.configure(CFG.conf);
  let nullRes = null;
  const measure = async (sem) => {
    const N = SR * 40, L = new Float32Array(N), R = new Float32Array(N);
    for (let i = 0; i < N; i++) { L[i] = 0.5 * Math.sin(2 * Math.PI * f0 * i / SR); R[i] = L[i]; }
    const SRC = L.slice();
    await st.dropBuffers(); await st.addBuffers([L, R], [L.buffer, R.buffer]);
    chunks = []; tap.port.postMessage({ reset: true });
    st.schedule({ output: ctx.currentTime + 0.05, active: true, input: 0, rate: 1, semitones: sem, tonalityHz: 14000, loopStart: 0, loopEnd: 0 });
    await new Promise((r) => setTimeout(r, Math.ceil((WIN + 3) * 1000)));
    st.schedule({ output: ctx.currentTime, active: false });
    const w = windowOf(WIN); if (!w) return { err: 'no window' };
    const target = f0 * Math.pow(2, sem / 12);
    const pe = phaseEst(w, target), hz = pe.hz;
    return { blocks: pe.blocks, semitones: sem, ctxSR: SR, secs: +(w.length / SR).toFixed(2), hz: +hz.toFixed(4), cents: +(1200 * Math.log2(hz / target)).toFixed(2), resC: +pe.c2sig.toFixed(2) };
  };
  const valid = validate();
  const out = { valid, chain: 'Signalsmith node alone -> tap', conf: CFG.conf, rows: [] };
  out.rows.push(await measure(0));
  for (const k of CFG.shifts) out.rows.push(await measure(k));
  await ctx.close();
  return JSON.stringify(out);
})()
""" % CFG
print(c.eval_async(js))
c.close()
