# P5: does a prepared set survive a reload, at mobile width (390x844), real clicks.
# Needs npm run dev on :3000 and headless chrome on 9223.
# python3 tests/browser/studio-set-persist.py -> /downloads/p5-set-after-reload-row.png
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
  for (let i = 0; i < 80; i++) { const done = [...document.querySelectorAll('.g-track')].every((r) => !/analysing/i.test(r.textContent || '')); if (done) break; await sleep(500); }
  window.__h = { eng, sleep };
  return JSON.stringify({ rows: document.querySelectorAll('.g-track').length });
})()"""

JS2 = r"""(async () => {
  const { sleep } = window.__h;
  const out = {};
  const toggle = () => document.querySelector('.g-libtoggle');
  out.toggle = !!toggle();
  toggle().click(); await sleep(800);
  out.drawerOpen = !!document.querySelector('.g-lib.open');
  const adds = [...document.querySelectorAll('button[aria-label^="Add "]')];
  out.addButtons = adds.map((b) => b.getAttribute('aria-label'));
  for (const b of adds) { b.click(); await sleep(1200); }
  for (let i = 0; i < 40 && document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]').length < 2; i++) await sleep(500);
  for (let i = 0; i < 3 && document.querySelector('.g-lib.open'); i++) { toggle().click(); await sleep(700); }
  out.drawerClosed = !document.querySelector('.g-lib.open');
  out.tracks = [...document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]')].map((b) => b.getAttribute('aria-label').replace(/^Drag to re-order |\. Or press Up and Down\.$/g, ''));
  out.transitions = document.querySelectorAll('.g-tl [aria-label^="Transition "]').length;
  out.stored = (() => { try { const v = JSON.parse(localStorage.getItem('gate31.arranger.set.v1') || 'null'); return v ? { trackIds: v.trackIds.length, joins: v.joins.length, name: v.name } : null; } catch { return 'unreadable'; } })();
  return JSON.stringify(out);
})()"""

JS3 = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  location.reload(); await sleep(300); return 'reloading';
})()"""

JS4 = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 100 && !window.__g31; i++) await sleep(250);
  await sleep(2500);
  const tracks = [...document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]')].map((b) => b.getAttribute('aria-label').replace(/^Drag to re-order |\. Or press Up and Down\.$/g, ''));
  return JSON.stringify({ tracks, transitions: document.querySelectorAll('.g-tl [aria-label^="Transition "]').length,
    stored: (() => { try { const v = JSON.parse(localStorage.getItem('gate31.arranger.set.v1') || 'null'); return v ? { trackIds: v.trackIds.length, joins: v.joins.length } : null; } catch { return 'unreadable'; } })(),
    libOpen: !!document.querySelector('.g-lib.open') });
})()"""

def shot(path):
    from PIL import Image
    import io
    r = c.call('Page.captureScreenshot', {'format': 'png'})
    raw = base64.b64decode(r['data'] if isinstance(r, dict) else json.loads(r['data'])['data'])
    im = Image.open(io.BytesIO(raw))
    px = list(im.convert('L').getdata())
    spread = max(px) - min(px)
    assert spread > 40, f'blank capture, contrast {spread}'
    im.save(path)
    print('shot', path, 'contrast', spread)

out = {}
r1 = c.eval_async(JS1); print('SETUP', r1); out['setup'] = json.loads(r1)
r2 = c.eval_async(JS2); print('SET', r2); out['set'] = json.loads(r2)
CLOSE_JS = "(async()=>{const t=document.querySelector('.g-libtoggle'); for(let i=0;i<3 && document.querySelector('.g-lib.open');i++){t.click();await new Promise(r=>setTimeout(r,700));} document.querySelector('.g-tl').scrollIntoView({block:'center'});await new Promise(r=>setTimeout(r,600)); return JSON.stringify({open: !!document.querySelector('.g-lib.open')});})()"
print('close', c.eval_async(CLOSE_JS))
shot('/downloads/p5-set-before-reload-row.png')
c.eval_async(JS3)
time.sleep(2.0)
r4 = c.eval_async(JS4); print('AFTER RELOAD', r4); out['after'] = json.loads(r4)
print('close2', c.eval_async(CLOSE_JS))
shot('/downloads/p5-set-after-reload-row.png')
json.dump(out, open('/tmp/p5-persist.json', 'w'), indent=1)
