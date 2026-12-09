# P5: does PLAY THE WHOLE SET put audio on the master for a two-track set, at mobile width (390x844), real clicks.
# Needs npm run dev on :3000 and headless chrome on 9223.
# python3 tests/browser/studio-play-set.py -> /downloads/p5-play-set-row.png
import importlib.util, json, time, urllib.request, base64
spec = importlib.util.spec_from_file_location('lanes', '/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient
def wait_page(port, t=30):
    for _ in range(t*4):
        try:
            d = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list'))
            for p in d:
                if p.get('type') == 'page': return p['webSocketDebuggerUrl']
        except Exception: pass
        time.sleep(0.25)
    raise SystemExit('no page')
c = CDPClient(wait_page(9223)); c.sock.settimeout(240)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 2, 'mobile': True})
c.call('Page.navigate', {'url': 'http://localhost:3000/'})
for _ in range(160):
    if c.eval_async("document.readyState") == 'complete': break
    time.sleep(0.25)
time.sleep(2)

JS1 = r"""(async () => {
  const eng = window.__g31;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  eng.init(); await sleep(400);
  const SR = eng.ctx.sampleRate;
  const wav = (pcm) => { const h = new DataView(new ArrayBuffer(44)); const w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0,'RIFF'); h.setUint32(4,36+pcm.byteLength,true); w(8,'WAVE'); w(12,'fmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true); h.setUint32(24,SR,true); h.setUint32(28,SR*2,true); h.setUint16(32,2,true); h.setUint16(34,16,true); w(36,'data'); h.setUint32(40,pcm.byteLength,true);
    return [h.buffer, pcm.buffer]; };
  const drums = (secs, bpm, name, hz) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5;
    for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR);
      for (let i = 0; i < SR * 0.25 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.8 * Math.sin(2 * Math.PI * (50 * t + 70 * (1 - Math.exp(-40 * t)) / 40)) * Math.exp(-t * 14); }
      const h0 = s0 + Math.round(beat * 0.5 * SR); for (let i = 0; i < SR * 0.05 && h0 + i < n; i++) x[h0 + i] += 0.3 * rnd() * Math.exp(-i / (SR * 0.012)); }
    for (let i = 0; i < n; i++) x[i] += 0.12 * Math.sin(2 * Math.PI * hz * i / SR);
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(drums(150, 124, 'SetA.wav', 1760)); dt.items.add(drums(150, 124, 'SetB.wav', 1320));
  const rowsBefore = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 160 && document.querySelectorAll('.g-track').length < rowsBefore + 2; i++) await sleep(500);
  for (let i = 0; i < 80; i++) { const done = [...document.querySelectorAll('.g-track')].every((r) => !/analysing|Analysing/i.test(r.textContent || '')); if (done) break; await sleep(500); }
  window.__h = { eng, sleep };
  return JSON.stringify({ rows: document.querySelectorAll('.g-track').length, names: [...document.querySelectorAll('.g-track .g-tt b')].map((b) => b.textContent.trim()) });
})()"""

JS2 = r"""(async () => {
  const { sleep } = window.__h;
  const clickBy = (label) => { const b = [...document.querySelectorAll('button')].find((x) => (x.getAttribute('aria-label') || x.textContent || '').trim() === label); if (b) b.click(); return !!b; };
  const out = {};
  out.libraryBtn = clickBy('LIBRARY');
  await sleep(800);
  const adds = () => [...document.querySelectorAll('button[aria-label^="Add "]')];
  out.addButtons = adds().map((b) => b.getAttribute('aria-label'));
  for (const b of adds()) { b.click(); await sleep(1200); }
  for (let i = 0; i < 40 && document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]').length < 2; i++) await sleep(500);
  out.setTracks = [...document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]')].map((b) => b.getAttribute('aria-label'));
  out.transitions = document.querySelectorAll('.g-tl [aria-label^="Transition "]').length;
  out.playBtn = !!document.querySelector('button[aria-label^="Play the whole set"]');
  out.libraryClosed = clickBy('LIBRARY'); // close the drawer so the set timeline is what the screenshot shows
  await sleep(700);
  out.timelineVisible = (() => { const el = document.querySelector('.g-tl'); if (!el) return false; const b = el.getBoundingClientRect(); return b.height > 40 && b.top < window.innerHeight && b.bottom > 0; })();
  return JSON.stringify(out);
})()"""

JS3 = r"""(async () => {
  const { eng, sleep } = window.__h;
  const an = eng.ctx.createAnalyser(); an.fftSize = 2048; eng.master.connect(an);
  const z = eng.ctx.createGain(); z.gain.value = 0.0001; an.connect(z); z.connect(eng.ctx.destination);
  const buf = new Float32Array(2048);
  const rms = () => { an.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return 20 * Math.log10(Math.sqrt(s / buf.length) + 1e-9); };
  const before = +rms().toFixed(1);
  const b = document.querySelector('button[aria-label^="Play the whole set"]');
  if (!b) return JSON.stringify({ error: 'no play-set button', before });
  b.click();
  const series = []; let t = 0;
  for (let k = 0; k < 24; k++) { await sleep(500); t += 0.5; series.push([+t.toFixed(1), +rms().toFixed(1)]); }
  const stop = document.querySelector('button[aria-label^="Stop the set preview"]');
  const stopSeen = !!stop; if (stop) stop.click();
  await sleep(700);
  return JSON.stringify({ before, series, stopSeen, after: +rms().toFixed(1), playLabelBack: !!document.querySelector('button[aria-label^="Play the whole set"]') });
})()"""

RECT_JS = r"""(async () => {
  const el = document.querySelector('.g-tl') || document.body;
  el.scrollIntoView({ block: 'center' });
  await new Promise((r) => setTimeout(r, 500));
  const b = el.getBoundingClientRect();
  return JSON.stringify({ top: b.top, left: b.left, h: b.height });
})()"""

def clip(tag):
    from PIL import Image
    import io
    box = json.loads(c.eval_async(RECT_JS))
    r = c.call('Page.captureScreenshot', {'format': 'png'})
    raw = base64.b64decode(r['data'] if isinstance(r, dict) else json.loads(r['data'])['data'])
    im = Image.open(io.BytesIO(raw))
    crop = im  # the whole 390x844 viewport: the set timeline sits inside a fixed-header layout, so a crop of its rect caught the header instead
    px = list(crop.convert('L').getdata())
    spread = max(px) - min(px)
    assert spread > 40, f'{tag}: blank capture, contrast {spread}'
    crop.save(f'/downloads/p5-{tag}-row.png')
    print('shot', tag, 'contrast', spread)

out = {}
r1 = c.eval_async(JS1); print('SETUP', r1); out['setup'] = json.loads(r1)
r2 = c.eval_async(JS2); print('SET', r2); out['set'] = json.loads(r2)
clip('play-set')
r3 = c.eval_async(JS3); print('PLAYSET', r3); out['play'] = json.loads(r3)
json.dump(out, open('/tmp/p5-out.json', 'w'), indent=1)
