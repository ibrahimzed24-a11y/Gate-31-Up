# P4/P5: a saved transition can be removed, from Live and from Studio, at mobile width (390x844), real clicks.
# No audio needed: the store and the two lists are the subject.
# Needs npm run dev on :3000 and headless chrome on 9223.
# python3 tests/browser/live-preset-delete.py -> /downloads/live-preset-delete-row.png, /downloads/studio-preset-list.png
import importlib.util, json, time, urllib.request, base64
spec = importlib.util.spec_from_file_location('lanes', '/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient

def wait_page(port, t=30):
    for _ in range(t * 4):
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

JS_LIVE = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  localStorage.removeItem('gate31.studio.presets.v1');
  location.reload(); await sleep(300); return 'reload';
})()"""

JS_SAVE_TWO = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 80 && !window.__g31; i++) await sleep(250);
  await sleep(1200);
  const row = document.querySelector('select[aria-label="Transition shape (live)"]').closest('.g-sync');
  const shapeSel = row.querySelector('select[aria-label="Transition shape (live)"]');
  const setSel = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const btn = (t) => [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
  const status = () => (document.querySelector('.g-status[role=status]') || {}).textContent || '';
  const out = { saves: [] };
  for (const [name, kind] of [['First saved', 'kind:echo-out'], ['Second saved', 'kind:main-main']]) {
    window.prompt = () => name;
    setSel(shapeSel, kind); await sleep(200);
    btn('Save…').click(); await sleep(700);
    out.saves.push({ name, status: status(), stored: JSON.parse(localStorage.getItem('gate31.studio.presets.v1') || '[]').map((p) => p.name) });
  }
  out.optionsAfterSave = [...shapeSel.options].map((o) => o.textContent.trim());
  out.selectedAfterSave = shapeSel.options[shapeSel.selectedIndex].textContent.trim();
  out.deleteButton = !!btn('Delete');
  row.scrollIntoView({ block: 'center' }); await sleep(400);
  const b = row.getBoundingClientRect();
  out.row = { w: Math.round(b.width), scrollW: Math.round(row.scrollWidth), h: Math.round(b.height) };
  window.__h = { row, shapeSel, btn, status, sleep };
  return JSON.stringify(out);
})()"""

JS_DELETE = r"""(async () => {
  const { row, shapeSel, btn, status, sleep } = window.__h;
  const setSel = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const out = {};
  // select the first saved one, then delete it
  setSel(shapeSel, 'First saved'); await sleep(250);
  out.deleteVisibleForSaved = !!btn('Delete');
  let asked = '';
  window.confirm = (msg) => { asked = String(msg); return true; };
  btn('Delete').click(); await sleep(700);
  out.confirmAsked = asked;
  out.statusAfterDelete = status();
  out.storedAfterDelete = JSON.parse(localStorage.getItem('gate31.studio.presets.v1') || '[]').map((p) => p.name);
  out.optionsAfterDelete = [...shapeSel.options].map((o) => o.textContent.trim());
  out.selectedAfterDelete = shapeSel.options[shapeSel.selectedIndex].textContent.trim();
  out.deleteHiddenOnAuto = !btn('Delete');
  // declining the question must keep it
  setSel(shapeSel, 'Second saved'); await sleep(250);
  window.confirm = () => false;
  const b = btn('Delete'); if (b) { b.click(); await sleep(500); }
  out.storedAfterDecline = JSON.parse(localStorage.getItem('gate31.studio.presets.v1') || '[]').map((p) => p.name);
  out.optionsAfterDecline = [...shapeSel.options].map((o) => o.textContent.trim());
  window.confirm = () => true;
  setSel(shapeSel, 'auto'); await sleep(200);
  row.scrollIntoView({ block: 'center' }); await sleep(300);
  return JSON.stringify(out);
})()"""

JS_STUDIO = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const eng = window.__g31; eng.init(); await sleep(400);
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
  const dt = new DataTransfer(); dt.items.add(drums(150, 124, 'StudioA.wav', 1760)); dt.items.add(drums(150, 124, 'StudioB.wav', 1320));
  const rowsBefore = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 200 && document.querySelectorAll('.g-track').length < rowsBefore + 2; i++) await sleep(500);
  for (let i = 0; i < 100; i++) { const done = [...document.querySelectorAll('.g-track')].every((r) => !/analysing/i.test(r.textContent || '')); if (done) break; await sleep(500); }
  const toggle = () => document.querySelector('.g-libtoggle');
  toggle().click(); await sleep(900);
  const adds = [...document.querySelectorAll('button[aria-label^="Add "]')].slice(-2);
  for (const b of adds) { b.click(); await sleep(1500); }
  for (let i = 0; i < 60 && document.querySelectorAll('.g-tl [aria-label^="Drag to re-order"]').length < 2; i++) await sleep(500);
  for (let i = 0; i < 3 && document.querySelector('.g-lib.open'); i++) { toggle().click(); await sleep(700); }
  // open the transition editor
  const tr = document.querySelector('.g-tl [aria-label^="Transition "]');
  if (tr) { tr.click(); await sleep(2000); }
  for (let i = 0; i < 40 && !document.querySelector('section[aria-label="Saved transitions"]'); i++) await sleep(500);
  const panel = document.querySelector('section[aria-label="Saved transitions"]');
  const out = { transitionCards: document.querySelectorAll('.g-tl [aria-label^="Transition "]').length, panelPresent: !!panel };
  if (!panel) return JSON.stringify(out);
  out.rows = [...panel.querySelectorAll('button[aria-label^="Delete saved transition"]')].map((b) => b.getAttribute('aria-label'));
  out.text = (panel.innerText || '').replace(/\n+/g, ' | ');
  window.confirm = () => true;
  const del = panel.querySelector('button[aria-label^="Delete saved transition"]');
  if (del) del.click();
  await sleep(800);
  out.storedAfterStudioDelete = JSON.parse(localStorage.getItem('gate31.studio.presets.v1') || '[]').map((p) => p.name);
  out.panelTextAfter = (document.querySelector('section[aria-label="Saved transitions"]') || {}).innerText || '';
  out.status = (document.querySelector('.g-status[role=status]') || {}).textContent || '';
  return JSON.stringify(out);
})()"""

def shot(tag, selector):
    from PIL import Image
    import io
    rect = json.loads(c.eval_async(r"""(() => { const el = document.querySelector(%s); if (!el) return JSON.stringify(null);
        el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect();
        return JSON.stringify({ top: b.top, h: b.height, w: Math.round(b.width), scrollW: el.scrollWidth }); })()""" % json.dumps(selector)))
    time.sleep(0.6)
    r = c.call('Page.captureScreenshot', {'format': 'png'})
    raw = base64.b64decode(r['data'] if isinstance(r, dict) else json.loads(r['data'])['data'])
    im = Image.open(io.BytesIO(raw))
    y = int(max(0, rect['top'] - 8) * 2); y2 = min(im.height, y + int((rect['h'] + 60) * 2))
    crop = im.crop((0, y, im.width, y2))
    px = list(crop.convert('L').getdata()); spread = max(px) - min(px)
    assert spread > 40, f'{tag}: blank capture, contrast {spread}'
    crop.save(f'/downloads/{tag}.png')
    print('shot', tag, 'rect', {k: round(v) for k, v in rect.items()}, 'contrast', spread)

out = {}
try:
    c.eval_async(JS_LIVE)
except Exception:
    pass  # the reload tears down the evaluation context; expected
time.sleep(2.0)
r1 = c.eval_async(JS_SAVE_TWO); print('SAVE', r1); out['save'] = json.loads(r1)
shot('live-preset-delete-row', '.g-sync')
r2 = c.eval_async(JS_DELETE); print('DELETE', r2); out['delete'] = json.loads(r2)
shot('live-preset-delete-row', '.g-sync')
r3 = c.eval_async(JS_STUDIO); print('STUDIO', r3); out['studio'] = json.loads(r3)
shot('studio-preset-list', 'section[aria-label="Saved transitions"]')
json.dump(out, open('/tmp/preset-delete.json', 'w'), indent=1)
print('WROTE /tmp/preset-delete.json')
