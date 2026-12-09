# P4: the AUTO MIX row can name any transition type and set the length before arming, at mobile width (390x844), real clicks.
# Needs npm run dev on :3000 and headless chrome on 9223.
# python3 tests/browser/live-plan-choices.py -> /downloads/live-plan-idle-row.png, /downloads/live-plan-kind-row.png, /downloads/live-plan-length-row.png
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
  const sineAM = (secs, bpm, hz, name) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; for (let i = 0; i < n; i++) { const t = i / SR, env = 0.55 + 0.45 * Math.cos(2 * Math.PI * t / beat); x[i] = 0.35 * env * Math.sin(2 * Math.PI * hz * t); } const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const drums = (secs, bpm, name, kind) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5;
    for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR);
      for (let i = 0; i < SR * 0.25 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.8 * Math.sin(2 * Math.PI * (50 * t + 70 * (1 - Math.exp(-40 * t)) / 40)) * Math.exp(-t * 14); }
      const h0 = s0 + Math.round(beat * 0.5 * SR); if (kind !== 'K' && kind !== 'KL') for (let i = 0; i < SR * 0.05 && h0 + i < n; i++) x[h0 + i] += 0.3 * rnd() * Math.exp(-i / (SR * 0.012)); }
    if (kind === 'B') { for (let i = 0; i < n; i++) x[i] += 0.12 * Math.sin(2 * Math.PI * 1760 * i / SR); }
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(drums(150, 124, 'ToneA.wav', 'B')); dt.items.add(sineAM(150, 124, 110, 'SineB.wav'));
  const rowsBefore = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 160 && document.querySelectorAll('.g-track').length < rowsBefore + 2; i++) await sleep(500);
  const rowOf = (nm) => [...document.querySelectorAll('.g-track')].find((r) => (r.querySelector('.g-tt b')?.textContent || '').includes(nm));
  const clickIn = (row, label) => { if (!row) return false; const b = [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === label); if (b) b.click(); return !!b; };
  for (let k = 0; k < 40; k++) { clickIn(rowOf('ToneA'), 'Load A'); await sleep(1200); clickIn(rowOf('SineB'), 'Load B'); await sleep(1200); if (eng.decks.every((d) => d.meta && (d.meta.grid || d.meta.gridFailed))) break; await sleep(1500); }
  eng.decks[0].play(); await sleep(1200);
  const row = document.querySelector('select[aria-label="Transition shape (live)"]').closest('.g-sync');
  const shapeSel = row.querySelector('select[aria-label="Transition shape (live)"]');
  const lenSel = row.querySelector('select[aria-label="Transition length (live)"]');
  window.__h = { eng, row, shapeSel, lenSel, sleep };
  row.scrollIntoView({ block: 'center' }); await sleep(400);
  const b = row.getBoundingClientRect();
  return JSON.stringify({ names: eng.decks.map((d) => d.meta && d.meta.name),
    options: [...shapeSel.options].map((o) => ({ v: o.value, t: o.textContent.trim(), g: o.parentElement.tagName === 'OPTGROUP' ? o.parentElement.label : '' })),
    groups: [...shapeSel.querySelectorAll('optgroup')].map((g) => g.label), lenOptions: [...lenSel.options].map((o) => o.textContent.trim()),
    fit: [shapeSel, lenSel].map((el) => {
      const cs = getComputedStyle(el);
      const cv = document.createElement('canvas').getContext('2d'); cv.font = cs.font;
      const txt = (o) => cv.measureText(o.textContent.trim()).width;
      const avail = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 18; // 18 = the drop-down arrow Chrome reserves
      return { label: el.getAttribute('aria-label'), clientWidth: Math.round(el.clientWidth),
        selected: el.options[el.selectedIndex].textContent.trim(), selectedTextW: +txt(el.options[el.selectedIndex]).toFixed(1),
        widest: [...el.options].reduce((a, o) => (txt(o) > txt(a) ? o : a)).textContent.trim(),
        widestTextW: +[...el.options].reduce((a, o) => Math.max(a, txt(o)), 0).toFixed(1),
        availW: +avail.toFixed(1), selectedFits: txt(el.options[el.selectedIndex]) <= avail,
        widestFits: [...el.options].every((o) => txt(o) <= avail) };
    }),
    rowW: Math.round(b.width), scrollW: Math.round(row.scrollWidth), top: Math.round(b.top), left: Math.round(b.left), h: Math.round(b.height) });
})()"""

JS2 = r"""(async () => {
  const { eng, row, shapeSel, lenSel, sleep } = window.__h;
  const setSel = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const btn = (t) => [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
  const armed = () => (row.querySelector('.g-armed') || {}).textContent || '';
  const note = () => (row.querySelector('.g-warn') || {}).textContent || '';
  const out = {};
  // 1) a named transition type
  setSel(shapeSel, 'kind:cue-cut'); await sleep(250);
  btn('Start').click();
  for (let i = 0; i < 40 && !armed(); i++) await sleep(300);
  out.kindArmed = armed(); out.kindNote = note(); out.kindPhase = window.__g31lt.state.phase;
  row.scrollIntoView({ block: 'center' }); await sleep(300);
  let b = row.getBoundingClientRect(); out.top = Math.round(b.top + window.scrollY); out.h = Math.round(b.height);
  return JSON.stringify(out);
})()"""

JS3 = r"""(async () => {
  const { row, shapeSel, lenSel, sleep } = window.__h;
  const setSel = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const btn = (t) => [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
  const armed = () => (row.querySelector('.g-armed') || {}).textContent || '';
  btn('Cancel').click(); await sleep(900);
  const cancelled = { armed: armed(), phase: window.__g31lt.state.phase };
  setSel(shapeSel, 'auto'); setSel(lenSel, '8'); await sleep(250);
  btn('Start').click();
  for (let i = 0; i < 40 && !armed(); i++) await sleep(300);
  const lenArmed = armed(), lenNote = (row.querySelector('.g-warn') || {}).textContent || '';
  row.scrollIntoView({ block: 'center' }); await sleep(600);
  const b = row.getBoundingClientRect();
  return JSON.stringify({ top: Math.round(b.top), left: Math.round(b.left), h: Math.round(b.height), cancelled, lenArmed, lenNote, phase: window.__g31lt.state.phase });
})()"""

RECT_JS = r"""(async () => {
  const row = document.querySelector('select[aria-label="Transition length (live)"]').closest('.g-sync');
  row.scrollIntoView({ block: 'center' });
  await new Promise((r) => setTimeout(r, 500));
  const b = row.getBoundingClientRect();
  return JSON.stringify({ top: b.top, left: b.left, h: b.height });
})()"""

def clip(tag):
    from PIL import Image
    import io
    box = json.loads(c.eval_async(RECT_JS))
    r = c.call('Page.captureScreenshot', {'format': 'png'})
    raw = base64.b64decode(r['data'] if isinstance(r, dict) else json.loads(r['data'])['data'])
    im = Image.open(io.BytesIO(raw))
    y = int(max(0, box['top'] - 6) * 2)
    y2 = min(im.height, y + int((box['h'] + 40) * 2))
    crop = im.crop((0, y, im.width, y2))
    px = list(crop.convert('L').getdata())
    spread = max(px) - min(px)
    assert spread > 40, f'{tag}: blank capture, contrast {spread}'
    crop.save(f'/downloads/live-plan-{tag}-row.png')
    print('shot', tag, 'rect', {k: round(v) for k, v in box.items()}, 'contrast', spread)

JS4 = r"""(async () => {
  const { row, shapeSel, lenSel, sleep } = window.__h;
  const setSel = (el, v) => { const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value'); d.set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const btn = (t) => [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
  if (btn('Cancel')) { btn('Cancel').click(); await sleep(900); }
  setSel(shapeSel, 'kind:echo-out'); setSel(lenSel, '0'); await sleep(250);
  btn('Preview').click();
  let seen = false;
  for (let i = 0; i < 30 && !seen; i++) { await sleep(400); seen = !!btn('Stop'); }
  const status = (document.querySelector('.g-status[role=status]') || {}).textContent || '';
  const fader = +window.__g31.decks[0].vol.gain.value.toFixed(3);
  const phase = window.__g31lt.state.phase;
  return JSON.stringify({ status, faderDuringAudition: fader, phaseDuringAudition: phase, stopSeen: seen,
    after: { fader: +window.__g31.decks[0].vol.gain.value.toFixed(3), phase: window.__g31lt.state.phase, status: (document.querySelector('.g-status[role=status]') || {}).textContent || '' } });
})()"""

out = {}
r1 = c.eval_async(JS1); print('SETUP', r1); _1 = json.loads(r1); out['setup'] = _1
clip('idle')
r2 = c.eval_async(JS2); print('PLAN', r2); _2 = json.loads(r2); out['plan'] = _2
clip('kind')
r3 = c.eval_async(JS3); print('LENGTH', r3); _3 = json.loads(r3); out['length'] = _3
clip('length')
r4 = c.eval_async(JS4); print('AUDITION', r4); out['audition'] = json.loads(r4)
json.dump(out, open('/tmp/plan-out.json', 'w'), indent=1)
