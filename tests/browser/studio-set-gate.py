"""Studio set gate: with tracks whose key cannot be detected, AUTO SET must still run, say so on the row, and the
set-dependent controls (play set, export, timeline zoom) must actually work afterwards.

Two synthetic tones (440 Hz and 330 Hz) have no detectable key, so this is exactly the case the gate change is about.
Needs the dev server on :3000 and headless Chrome on :9223. Run it through a wrapper that starts both, e.g.
    bash /tmp/probe.sh /home/sandbox/wt-key/tests/browser/studio-set-gate.py
"""
import importlib.util, json, time, urllib.request
spec = importlib.util.spec_from_file_location('lanes', '/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
d = json.load(urllib.request.urlopen('http://127.0.0.1:9223/json/list'))
url = [p['webSocketDebuggerUrl'] for p in d if p.get('type') == 'page'][0]
c = lanes.CDPClient(url); c.sock.settimeout(240)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 2, 'mobile': True})
c.call('Page.navigate', {'url': 'http://localhost:3000/'})
for _ in range(120):
    if c.eval_async("document.readyState") == 'complete': break
    time.sleep(0.2)
time.sleep(1.5)

TONES = open('/home/sandbox/wt-key/tests/browser/dead-controls.py').read().split('TONES = """')[1].split('"""')[0]
print('tracks in library:', c.eval_async(TONES))

c.eval_async("(() => { const b = [...document.querySelectorAll('.g-app button')].find(x => /STUDIO/i.test(x.textContent)); if (b) b.click(); return 1; })()")
time.sleep(1.5)
print('in set      ', c.eval_async("""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const open = () => { const t = document.querySelector('.g-libtoggle') || [...document.querySelectorAll('.g-app button')].find((x) => /LIBRARY/i.test(x.textContent)); if (t) t.click(); };
  let rows = [];
  for (let k = 0; k < 5 && rows.length < 2; k++) { open(); await sleep(700); rows = [...document.querySelectorAll('.g-librow')].filter((r) => !r.disabled); }
  for (const r of rows.slice(0, 2)) { r.click(); await sleep(800); }
  return document.querySelectorAll('.g-librow.in').length + ' of ' + document.querySelectorAll('.g-librow').length;
})()"""))
time.sleep(2)

STATE = """(() => {
  const btn = (re) => [...document.querySelectorAll('.g-app button')].find((x) => re.test(x.textContent || ''));
  const as = btn(/AUTO SET|ANALYSING/);
  const note = [...document.querySelectorAll('.g-app small')].map((x) => x.textContent.trim()).find((t) => /no key detected/i.test(t)) || null;
  const byAria = (re) => [...document.querySelectorAll('.g-app button')].find((x) => re.test(x.getAttribute('aria-label') || '') || re.test(x.textContent || ''));
  const play = byAria(/Play the whole set/i), exp = byAria(/Export the whole set/i);
  const canvas = document.querySelector('.g-tlcanvas');
  return JSON.stringify({ autoSet: as ? as.textContent.trim() + (as.disabled ? ' [disabled]' : ' [enabled]') : 'missing',
    noKeyNote: note, playSet: play ? (play.disabled ? 'disabled' : 'enabled') : 'missing',
    exportSet: exp ? (exp.disabled ? 'disabled' : 'enabled') : 'missing',
    joins: document.querySelectorAll('[aria-label^="Transition "]').length,
    canvasPx: canvas ? parseFloat(canvas.style.width) : null });
})()"""
print('gate        ', c.eval_async(STATE))
print('auto set    ', c.eval_async("""(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const b = [...document.querySelectorAll('.g-app button')].find((x) => /AUTO SET|ANALYSING/.test(x.textContent));
  if (!b) return 'missing'; if (b.disabled) return 'still disabled'; b.click();
  for (let i = 0; i < 80; i++) { if (document.querySelector('[aria-label^="Transition "]')) return 'set built'; await sleep(250); }
  return 'no joins appeared'; })()"""))
time.sleep(1)
print('after       ', c.eval_async(STATE))
print('zoom        ', c.eval_async("""(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const w = () => { const e = document.querySelector('.g-tlcanvas'); return e ? Math.round(parseFloat(e.style.width)) : null; };
  const z = document.querySelector('.g-tzoom'); if (!z) return 'no zoom group';
  const a = w(); z.querySelector('button[aria-label="Zoom in"]').click(); await sleep(400); const b = w();
  z.querySelector('button[aria-label="Zoom in"]').click(); await sleep(400); const c2 = w();
  z.querySelector('button[aria-label="Zoom out"]').click(); await sleep(400); const d2 = w();
  return JSON.stringify({ start: a, zoomIn: b, zoomIn2: c2, zoomOut: d2 }); })()"""))
print('play set    ', c.eval_async("""(async () => { const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const b = [...document.querySelectorAll('.g-app button')].find((x) => /Play the whole set/i.test(x.getAttribute('aria-label') || '') || /Play the whole set/i.test(x.textContent || ''));
  if (!b || b.disabled) return 'disabled';
  const px = () => { const h = document.querySelector('.g-playhead'); return h ? Math.round(parseFloat(h.style.left)) : null; };
  b.click();
  const series = [];
  for (let k = 0; k < 10; k++) { await sleep(1000); series.push(px()); }
  const on = !!document.querySelector('.g-tplay.on');
  return JSON.stringify({ playingClass: on, playheadPerSecond: series }); })()"""))
print('export      ', c.eval_async("""(async () => { const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const find = () => [...document.querySelectorAll('.g-app button')].find((x) => /Export the whole set/i.test(x.getAttribute('aria-label') || '') || /^\s*\d+\s*%/.test(x.textContent || ''));
  const b = find(); if (!b || b.disabled) return 'disabled';
  b.click(); await sleep(3000);
  const b2 = find();
  return JSON.stringify({ after: b2 ? b2.textContent.trim().slice(0, 40) : 'gone', busy: !!document.querySelector('.g-texport.busy') }); })()"""))
