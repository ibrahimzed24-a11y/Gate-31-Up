# P4: the AUTO MIX button through the real UI. Needs npm run dev on :3000 and chrome --headless=new --remote-debugging-port=9223.
# python3 tests/browser/auto-mix-gate.py
# Cases: (1) no tracks, (2) tracks with no usable grid (sines), (3) key clash on drum tracks, (4) a drum pair that should arm.
# Reports the text shown next to the control, whether an alert is present, and whether the status says armed.
import importlib.util, json, sys, time, urllib.request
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
time.sleep(2)
js = r"""
(async () => {
  const eng = window.__g31; eng.init(); await new Promise((r) => setTimeout(r, 400));
  const SR = eng.ctx.sampleRate;
  const wav = (pcm) => { const h = new DataView(new ArrayBuffer(44)); const w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0,'RIFF'); h.setUint32(4,36+pcm.byteLength,true); w(8,'WAVE'); w(12,'fmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true); h.setUint32(24,SR,true); h.setUint32(28,SR*2,true); h.setUint16(32,2,true); h.setUint16(34,16,true); w(36,'data'); h.setUint32(40,pcm.byteLength,true);
    return new File([h.buffer, pcm.buffer], 't.wav', { type: 'audio/wav' }); };
  const sine = (secs) => { const n = Math.round(SR * secs), p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(8000 * Math.sin(2 * Math.PI * 220 * i / SR)); return wav(p); };
  const drums = (secs, bpm) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5;
    for (let b = 0; b * beat < secs - 0.2; b++) { const s0 = Math.round(b * beat * SR);
      for (let i = 0; i < SR * 0.2 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.8 * Math.sin(2 * Math.PI * (50 * t + 70 * (1 - Math.exp(-t * 30)) / 30 * 0 + 120 * (1 - Math.exp(-t * 40)) / 40 * -1 + 120 * 0.025)) * Math.exp(-t * 18); }
      const h0 = s0 + Math.round(beat * 0.5 * SR); for (let i = 0; i < SR * 0.04 && h0 + i < n; i++) x[h0 + i] += 0.25 * rnd() * Math.exp(-i / (SR * 0.01)); }
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return wav(p); };
  const alert = () => { const a = document.querySelector('[role=alert].g-warn'); return a ? a.textContent : ''; };
  const status = () => { const s = document.querySelector('.g-status[role=status]'); return s ? s.textContent : ''; };
  const btn = () => [...document.querySelectorAll('button')].find((b) => (b.title || '').startsWith('Arm an automatic transition'));
  const press = async () => { btn().click(); await new Promise((r) => setTimeout(r, 6000)); return { alert: alert(), status: status() }; };
  const load = async (deck, file, name, camelot) => { const buf = await eng.decode(file); const meta = eng.analyse(buf, name); if (camelot) { meta.camelot = camelot; } eng.decks[deck].load(buf, meta); return { bpm: meta.bpm, camelot: meta.camelot, trusted: meta.gridTrust ?? meta.beatgrid?.trust ?? null }; };
  const out = {};
  out.noTracks = await press();
  out.sineA = await load(0, sine(200), 'sine A'); out.sineB = await load(1, sine(200), 'sine B');
  out.sines = await press();
  const dA = await load(0, drums(240, 124), 'drums A', '8A'); const dB = await load(1, drums(240, 124), 'drums B', '2A');
  out.drumLoad = { dA, dB };
  out.keyClash = await press();
  out.armedPlaying = eng.decks.map((d) => d.playing);
  out.dB2 = await load(1, drums(240, 124), 'drums B same key', '9A');
  out.compatible = await press();
  return JSON.stringify(out);
})()
"""
print(c.eval_async(js))
c.close()
