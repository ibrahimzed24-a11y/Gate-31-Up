# P5: does a join run the transition the set shows, and does editing it change the render by the same amount?
# Method: two synthetic decks, each carrying a steady tone in the HIGH EQ band (6 kHz on A, 9 kHz on B) plus a
# kick-only beat grid for the analyser. The join's spec is written into the saved set (the same place the Studio
# editor writes it), the set is exported, and the exported WAV is measured with a Goertzel per 0.125 s frame at
# both tone frequencies. The designed high-band law is swapCut(x) for A and swapCut(1-x) for B (studio.ts:219).
# Run twice with two different xfade curves: the second answers "editing a join changes the rendered set by the
# same amount".
# Needs npm run dev on :3000 and headless chrome on 9223.
# python3 tests/browser/p5-join-curve.py -> /tmp/p5-join.json, /downloads/p5-join-*.png
import importlib.util, json, time, urllib.request, base64, math
spec = importlib.util.spec_from_file_location('lanes', '/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient

def wait_page(port, t=40):
    for _ in range(t * 4):
        try:
            d = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list'))
            for p in d:
                if p.get('type') == 'page': return p['webSocketDebuggerUrl']
        except Exception: pass
        time.sleep(0.25)
    raise SystemExit('no page')

c = CDPClient(wait_page(9223)); c.sock.settimeout(300)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 2, 'mobile': True})

def load(url='http://localhost:3000/'):
    c.call('Page.navigate', {'url': url})
    for _ in range(200):
        if c.eval_async("document.readyState") == 'complete': break
        time.sleep(0.25)
    time.sleep(2)

JS_SETUP = r"""(async () => {
  const eng = window.__g31; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  eng.init(); await sleep(500);
  const SR = eng.ctx.sampleRate;
  const wav = (pcm) => { const h = new DataView(new ArrayBuffer(44)); const w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0,'RIFF'); h.setUint32(4,36+pcm.byteLength,true); w(8,'WAVE'); w(12,'fmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true); h.setUint32(24,SR,true); h.setUint32(28,SR*2,true); h.setUint16(32,2,true); h.setUint16(34,16,true); w(36,'data'); h.setUint32(40,pcm.byteLength,true);
    return [h.buffer, pcm.buffer]; };
  // kick only (for the beat grid) + one steady tone in the high EQ band. No hats: nothing else up there.
  const deck = (secs, bpm, name, hz) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm;
    for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR);
      for (let i = 0; i < SR * 0.22 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.7 * Math.sin(2 * Math.PI * (50 * t + 70 * (1 - Math.exp(-40 * t)) / 40)) * Math.exp(-t * 14); } }
    for (let i = 0; i < n; i++) x[i] += 0.25 * Math.sin(2 * Math.PI * hz * i / SR);
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(deck(100, 124, 'JoinA.wav', 6000)); dt.items.add(deck(100, 124, 'JoinB.wav', 9000));
  const rowsBefore = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 200 && document.querySelectorAll('.g-track').length < rowsBefore + 2; i++) await sleep(500);
  for (let i = 0; i < 100; i++) { const done = [...document.querySelectorAll('.g-track')].every((r) => !/analysing/i.test(r.textContent || '')); if (done) break; await sleep(500); }
  const toggle = () => document.querySelector('.g-libtoggle');
  toggle().click(); await sleep(900);
  const adds = [...document.querySelectorAll('button[aria-label^="Add "]')];
  for (const b of adds) { b.click(); await sleep(1500); }
  for (let i = 0; i < 60 && document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]').length < 2; i++) await sleep(500);
  for (let i = 0; i < 3 && document.querySelector('.g-lib.open'); i++) { toggle().click(); await sleep(700); }
  return JSON.stringify({ rows: document.querySelectorAll('.g-track').length, adds: adds.length,
    tlTracks: document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]').length,
    transitions: document.querySelectorAll('.g-tl [aria-label^="Transition "]').length,
    set: JSON.parse(localStorage.getItem('gate31.arranger.set.v1') || 'null') });
})()"""

# write the join spec we want to test, then reload so the arranger plans from it
JS_WRITE_SPEC = r"""((CURVE) => {
  const s = JSON.parse(localStorage.getItem('gate31.arranger.set.v1') || 'null');
  if (!s) return JSON.stringify({ error: 'no saved set' });
  const L = 16, lin = (n) => Array.from({ length: n + 1 }, (_, i) => ({ beat: i, v: i / n }));
  const x = CURVE === 'linear' ? lin(L) : [{ beat: 0, v: 0 }, { beat: 4, v: 0.05 }, { beat: 12, v: 0.75 }, { beat: 16, v: 1 }];
  const cp = (pts) => pts.map((p) => ({ ...p }));
  if (s.trackIds.length > 2) s.trackIds = s.trackIds.slice(-2);
  const j = { ...s.joins[0] };
  j.aTrackId = s.trackIds[0]; j.bTrackId = s.trackIds[1];
  j.masterBpm = 124; j.startBeatA = 64; j.lengthBeats = L; j.slideBeats = 0; j.bInBeat = 0; j.locked = false;
  j.name = 'P5 join ' + CURVE;
  j.curves = { xfade: cp(x), eqLow: cp(x), eqMid: cp(x), eqHigh: cp(x), filter: [{ beat: 0, v: 0 }, { beat: L, v: 0 }] };
  j.fx = []; j.plugins = []; j.vocalOut = 'off'; j.loudnessMatch = false; j.eqRecipe = false;
  delete j.bassSwapBeat; delete j.indep; delete j.shape32; delete j.echoChecks; delete j.loopExtend;
  s.joins = [j];
  localStorage.setItem('gate31.arranger.set.v1', JSON.stringify(s));
  return JSON.stringify({ wrote: j.name, xfade: x, trackIds: s.trackIds });
})(CURVEARG)"""

JS_EXPORT_MEASURE = r"""((CFG) => (async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  for (let i = 0; i < 60 && document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]').length < 2; i++) await sleep(500);
  out.tlTracks = document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]').length;
  out.transitionLabel = (document.querySelector('.g-tl [aria-label^="Transition "]') || {}).getAttribute
    ? document.querySelector('.g-tl [aria-label^="Transition "]').getAttribute('aria-label') : null;
  const txt = document.body.textContent || '';
  const m = txt.match(/(\d+:\d\d)\s*\/\s*(\d+:\d\d)/);
  out.timelineShown = m ? m[0] : null;
  const btn = document.querySelector('button[aria-label^="Export the whole set"]');
  if (!btn) return JSON.stringify({ error: 'no export button' });
  let grabbed = null;
  const orig = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b) => { if (b && b.size) grabbed = b; return orig(b); };
  btn.click();
  for (let i = 0; i < 120 && !grabbed; i++) await sleep(1000);
  if (!grabbed) return JSON.stringify({ error: 'export produced no blob', tlTracks: out.tlTracks });
  const ab = await grabbed.arrayBuffer();
  const dv = new DataView(ab); let p = 12, sr = 0, ch = 0, bits = 0, dataOff = 0, dataLen = 0;
  while (p + 8 <= ab.byteLength) {
    const id = String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3));
    const sz = dv.getUint32(p + 4, true);
    if (id === 'fmt ') { ch = dv.getUint16(p + 10, true); sr = dv.getUint32(p + 12, true); bits = dv.getUint16(p + 22, true); }
    if (id === 'data') { dataOff = p + 8; dataLen = sz; break; }
    p += 8 + sz + (sz % 2);
  }
  out.file = { bytes: ab.byteLength, sampleRate: sr, channels: ch, bits: bits, seconds: +(dataLen / (ch * (bits / 8) * sr)).toFixed(3) };
  // channel 0 as float
  const frames = Math.floor(dataLen / (ch * (bits / 8)));
  const bps = bits / 8, x = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const o = dataOff + i * ch * bps;
    let v;
    if (bits === 24) { const b0 = dv.getUint8(o), b1 = dv.getUint8(o + 1), b2 = dv.getUint8(o + 2); v = ((b2 << 16) | (b1 << 8) | b0) << 8 >> 8; v /= 8388608; }
    else if (bits === 16) v = dv.getInt16(o, true) / 32768;
    else v = dv.getFloat32(o, true);
    x[i] = v;
  }
  const goertzel = (sig, off, N, f, sr) => {
    const w = 2 * Math.PI * f / sr, cw = Math.cos(w), coeff = 2 * cw; let s0 = 0, s1 = 0, s2 = 0;
    for (let i = 0; i < N; i++) { s0 = sig[off + i] + coeff * s1 - s2; s2 = s1; s1 = s0; }
    const re = s1 - s2 * cw, im = s2 * Math.sin(w);
    return 2 * Math.sqrt(re * re + im * im) / N;
  };
  const FR = 0.125, N = Math.round(sr * FR);
  const t0 = CFG.t0, t1 = Math.min(CFG.t1, out.file.seconds - FR - 0.1);
  const series = [];
  for (let t = t0; t + FR < t1; t += FR) {
    const off = Math.round(t * sr);
    series.push([+t.toFixed(3), goertzel(x, off, N, 6000, sr), goertzel(x, off, N, 9000, sr)]);
  }
  out.series = series;
  out.dt = FR;
  return JSON.stringify(out);
})())(CFGARG)"""

def shot(path):
    from PIL import Image
    import io
    r = c.call('Page.captureScreenshot', {'format': 'png'})
    raw = base64.b64decode(r['data'] if isinstance(r, dict) else json.loads(r['data'])['data'])
    im = Image.open(io.BytesIO(raw))
    px = list(im.convert('L').getdata())
    spread = max(px) - min(px)
    im.save(path)
    print('shot', path, 'contrast', spread)

def swap_cut(s):
    c_ = min(1.0, max(0.0, s)); u = min(1.0, max(0.0, (c_ - 0.85) / 0.15))
    return -24 * (c_ ** 3) - 16 * u * u

def eval_curve(pts, beat):
    s = sorted(pts, key=lambda p: p['beat'])
    if beat <= s[0]['beat']: return s[0]['v']
    if beat >= s[-1]['beat']: return s[-1]['v']
    for a, b in zip(s, s[1:]):
        if a['beat'] <= beat <= b['beat']:
            k = (beat - a['beat']) / (b['beat'] - a['beat']) if b['beat'] > a['beat'] else 0
            return a['v'] + (b['v'] - a['v']) * k
    return s[-1]['v']

results = {}
load()
print('CLEAR', c.eval_async("(() => { localStorage.clear(); return 'cleared'; })()"))
load()
r = c.eval_async(JS_SETUP); print('SETUP', r[:400])
setup = json.loads(r)
results['setup'] = {k: setup[k] for k in ('rows', 'adds', 'tlTracks', 'transitions')}

for label in ('linear', 'curved'):
    w = json.loads(c.eval_async(JS_WRITE_SPEC.replace('CURVEARG', '"%s"' % label)))
    print('SPEC', label, w.get('wrote'), 'joins ok')
    load()  # reload so the arranger plans from the spec we wrote
    m = json.loads(c.eval_async(JS_EXPORT_MEASURE.replace('CFGARG', '(%s)' % json.dumps({'t0': 20.0, 't1': 55.0}))))
    if 'error' in m:
        print('ERR', label, m); results[label] = m; continue
    file_ = m['file']; series = m['series']
    beat_s = 60.0 / 124
    # designed window: A's blend starts at startBeatA beats into A, B enters with it, 16 beats long
    win_start = 0.05 + 64 * beat_s          # renderSetWav pads 0.05 s at the front
    win_end = win_start + 16 * beat_s
    # plateaus: A before the blend, B well after it
    pre = [s for s in series if win_start - 6 <= s[0] <= win_start - 1]
    post = [s for s in series if win_end + 4 <= s[0] <= win_end + 9]
    refA = sorted([s[1] for s in pre])[len(pre) // 2]
    refB = sorted([s[2] for s in post])[len(post) // 2]
    rows = []
    for t, aA, aB in series:
        if not (win_start - 0.6 <= t <= win_end + 0.6): continue
        x = max(0.0, min(1.0, (t - win_start) / (win_end - win_start)))
        designA = swap_cut(eval_curve(w['xfade'], x * 16))
        designB = swap_cut(1 - eval_curve(w['xfade'], x * 16))
        measA = 20 * math.log10(max(aA, 1e-12) / refA)
        measB = 20 * math.log10(max(aB, 1e-12) / refB)
        rows.append({'t': t, 'x': round(x, 3), 'designA': round(designA, 2), 'measA': round(measA, 2),
                     'designB': round(designB, 2), 'measB': round(measB, 2),
                     'errA': round(measA - designA, 2), 'errB': round(measB - designB, 2)})
    errA = [abs(r_['errA']) for r_ in rows]; errB = [abs(r_['errB']) for r_ in rows]
    results[label] = {'file': file_, 'timelineShown': m.get('timelineShown'), 'transitionLabel': m.get('transitionLabel'),
                      'win': [round(win_start, 2), round(win_end, 2)], 'refA': refA, 'refB': refB,
                      'xfade': w['xfade'],
                      'maxErrA': max(errA), 'maxErrB': max(errB),
                      'rmsErrA': round(math.sqrt(sum(e * e for e in errA) / len(errA)), 2),
                      'rmsErrB': round(math.sqrt(sum(e * e for e in errB) / len(errB)), 2),
                      'firstA_move': next((r_['t'] for r_ in rows if abs(r_['measA']) > 0.5), None),
                      'samples': rows[::4]}
    print(label, 'file', file_, 'maxErrA', max(errA), 'maxErrB', max(errB), 'first move', results[label]['firstA_move'])

json.dump(results, open('/tmp/p5-join.json', 'w'), indent=1)
print('WROTE /tmp/p5-join.json')
