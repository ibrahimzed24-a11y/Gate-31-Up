# HQ stretch accuracy, measured on exact samples from the live graph in headless Chrome.
# Needs: npx next dev on :3000, chrome --headless=new --remote-debugging-port=9223, then: python3 tests/browser/hq-bass-measure.py
# It taps the stretch node with a tiny worklet and analyses 4 s of samples (resolution ~3-6 cents at 110 Hz),
# which is how the bass figures in docs/TEST_STRATEGY.md were produced. Results: see that file.
# The socket timeout has to be raised past the client's 60 s default for a full sweep; the eval blocks until it finishes.
import importlib.util, json, time, urllib.request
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
c = CDPClient(wait_page(9223)); c.sock.settimeout(240); c.call('Page.enable'); c.call('Runtime.enable')
c.call('Page.navigate', {'url':'http://localhost:3000/'})
for _ in range(160):
    if c.eval_async("document.readyState")=='complete': break
    time.sleep(0.25)
time.sleep(1)
js = r"""
(async () => {
  const SR = 48000, ctx = new AudioContext({ sampleRate: SR }); await ctx.resume();
  await ctx.audioWorklet.addModule('/vendor/SignalsmithStretch.mjs');
  const tapCode = "class Tap extends AudioWorkletProcessor { process(i){ this.port.postMessage(i[0][0].slice(0)); return true } } registerProcessor('tap', Tap)";
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([tapCode], { type: 'application/javascript' })));
  const mod = await import('/vendor/SignalsmithStretch.mjs');
  const st = await mod.default(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
  const tap = new AudioWorkletNode(ctx, 'tap');
  const quiet = ctx.createGain(); quiet.gain.value = 0.0001;
  st.connect(tap); st.connect(quiet); quiet.connect(ctx.destination);
  let chunks = []; tap.port.onmessage = (e) => chunks.push(e.data);
  const dftAt = (x, f) => { const n = x.length; let re = 0, im = 0; const k = 2 * Math.PI * f / SR; for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)); re += x[i] * w * Math.cos(k * i); im -= x[i] * w * Math.sin(k * i); } return Math.hypot(re, im); };
  const dft = (x, lo, hi) => {
    const mag = (f) => dftAt(x, f);
    let best = lo, bm = -1;
    for (let f = lo; f <= hi; f += 0.5) { const m = mag(f); if (m > bm) { bm = m; best = f; } }
    let fb = best, bm2 = -1;
    for (let f = best - 0.6; f <= best + 0.6; f += 0.02) { const m = mag(f); if (m > bm2) { bm2 = m; fb = f; } }
    const a = mag(fb - 0.02), b = mag(fb), c2 = mag(fb + 0.02);
    return fb + 0.02 * (0.5 * (a - c2) / (a - 2 * b + c2 || 1));
  };
  const rows = [];
  for (const [f0, s] of [[110,-6],[110,-3],[110,3],[110,6],[440,6]]) {
    const L = new Float32Array(SR * 7), R = new Float32Array(SR * 7);
    for (let i = 0; i < L.length; i++) { L[i] = 0.5 * Math.sin(2 * Math.PI * f0 * i / SR); R[i] = L[i]; }
    await st.dropBuffers(); await st.addBuffers([L, R], [L.buffer, R.buffer]);
    chunks = [];
    st.schedule({ output: ctx.currentTime + 0.05, active: true, input: 0, rate: 1, semitones: s, tonalityHz: 14000, loopStart: 0, loopEnd: 0 });
    await new Promise((r) => setTimeout(r, 5200));
    const n = chunks.reduce((a, ch) => a + ch.length, 0);
    const buf = new Float32Array(n); let o = 0; for (const ch of chunks) { buf.set(ch, o); o += ch.length; }
    const seg = buf.subarray(Math.floor(n * 0.15), Math.floor(n * 0.15) + Math.min(4 * SR, Math.floor(n * 0.85)));
    const target = f0 * Math.pow(2, s / 12);
    const hz = dft(seg, target * 0.9, target * 1.1);
    const resHz = 1 / (seg.length / SR), resC = 1200 * Math.log2(1 + resHz / target);
    rows.push({ f0, s, hz: +hz.toFixed(3), c: +(1200 * Math.log2(hz / target)).toFixed(1), secs: +(seg.length / SR).toFixed(2), resC: +resC.toFixed(1) });
  }
  await ctx.close(); return JSON.stringify(rows);
})()
"""
print(c.eval_async(js))
c.close()
