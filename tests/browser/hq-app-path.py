# Key-shift accuracy measured through the app's own graph (decode -> engine -> output), not by driving the
# vendor node by hand. Needs: npx next dev on :3000, chrome --headless=new --remote-debugging-port=9223,
# then: python3 tests/browser/hq-app-path.py "1,2,3"  (semitones, mapped to Camelot keys for a track in 8A).
# A generated 110 Hz + 137.3 Hz track is decoded, analysed, loaded on deck A, the set key is applied, deck A plays,
# and the master output is tapped with a worklet that posts whole quanta. The control row (no set key) must read
# 0.00 cents before any shifted row is believed. Results: docs/TEST_STRATEGY.md.
import importlib.util, json, sys, time, urllib.request
A_ROOTS=[8,3,10,5,0,7,2,9,4,11,6,1]
shifts=[int(x) for x in sys.argv[1].split(",")]
keys=[f"{A_ROOTS.index((9+s)%12)+1}A" for s in shifts]
CFG=json.dumps({"keys":keys})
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
  const g = window.__g31 || {};
  const eng = g.engine || (g.decks ? g : null);
  if (!eng || !eng.init) return JSON.stringify({ err: 'no engine on window.__g31', keys: Object.keys(g) });
  eng.init();
  await new Promise((r) => setTimeout(r, 400));
  const SR = eng.ctx.sampleRate, f0 = 110;   // measure at the context's own rate, not an assumed one
  // a two-tone test track: 110 Hz plus an incommensurate 137.3 Hz, 20 s, 16-bit WAV
  const N = SR * 20, pcm = new Int16Array(N);
  for (let i = 0; i < N; i++) pcm[i] = Math.max(-32767, Math.min(32767, Math.round(32767 * (0.30 * Math.sin(2 * Math.PI * f0 * i / SR) + 0.20 * Math.sin(2 * Math.PI * 137.3 * i / SR + 0.7)))));
  const hdr = new DataView(new ArrayBuffer(44));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) hdr.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); hdr.setUint32(4, 36 + pcm.byteLength, true); w(8, 'WAVE'); w(12, 'fmt ');
  hdr.setUint32(16, 16, true); hdr.setUint16(20, 1, true); hdr.setUint16(22, 1, true);
  hdr.setUint32(24, SR, true); hdr.setUint32(28, SR * 2, true); hdr.setUint16(32, 2, true); hdr.setUint16(34, 16, true);
  w(36, 'data'); hdr.setUint32(40, pcm.byteLength, true);
  const file = new File([hdr.buffer, pcm.buffer], 'tone110.wav', { type: 'audio/wav' });
  const buf = await eng.decode(file);
  const meta = eng.analyse(buf, 'Tone 110 + 137.3');
  meta.camelot = '8A'; meta.key = 'A minor';
  // tap the app's master output with a worklet that posts whole quanta, reset per run
  const code = "class AppTap extends AudioWorkletProcessor { constructor(){super(); this.i=0; this.port.onmessage=()=>{this.i=0;};} process(inputs){ const ch=inputs[0]&&inputs[0][0]; if(ch){ this.port.postMessage({i:this.i,d:ch.slice(0)}); this.i+=ch.length; } return true } } registerProcessor('apptap', AppTap)";
  await eng.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })));
  const tap = new AudioWorkletNode(eng.ctx, 'apptap');
  const quiet = eng.ctx.createGain(); quiet.gain.value = 0.0001;
  eng.post.connect(tap); tap.connect(quiet); quiet.connect(eng.ctx.destination);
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
    return out;
  };
  const measure = async (setKey) => {
    const d = eng.decks[0];
    eng.setSetKey(setKey || null);
    chunks = []; tap.port.postMessage({ reset: true });
    if (d.playing) d.toggle();
    d.load(buf, meta);
    d.setRate(1);
    d.play();
    await new Promise((r) => setTimeout(r, 8000));
    const w = windowOf(5.4);
    if (d.playing) d.toggle();
    if (!w) return { err: 'no window' };
    const target = f0 * Math.pow(2, (eng.decks[0].keySemis ? eng.decks[0].keySemis() : 0) / 12);
    const hz = peak(w, target * 0.94, target * 1.06);
    return { deckRate: +d.rate.toFixed(5), bpmNow: +(d.bpmNow || 0).toFixed(2), metaBpm: +(meta.bpm || 0).toFixed(2), ctxSR: eng.ctx.sampleRate, bufSR: buf.sampleRate, setKey: setKey || 'off', keySemis: eng.decks[0].keySemis ? eng.decks[0].keySemis() : null, secs: +(w.length / SR).toFixed(2), hz: +hz.toFixed(4), cents: +(1200 * Math.log2(hz / target)).toFixed(2), resC: +(1200 * Math.log2(1 + 1 / (w.length / SR) / target)).toFixed(2) };
  };
  const out = { engine: 'app graph (engine.post)', hqActive: eng.hqActive(), stretchOk: eng.stretchOk, rows: [] };
  out.rows.push(await measure(null));       // control: no shift, must read 0 cents
  for (const k of CFG.keys) out.rows.push(await measure(k));
  await eng.ctx.close();
  return JSON.stringify(out);
})()
""" % CFG
print(c.eval_async(js))
c.close()
