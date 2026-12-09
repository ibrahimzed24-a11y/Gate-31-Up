# P4/P5 live check: does the deployed build carry the auto-mix row (7 types + length), Preview and Save, at 390x844.
# Runs against the live site, no engine globals: everything is asserted from the DOM and the status line.
# python3 tests/browser/live-prod-check.py -> /downloads/live-prod-row.png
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
c.call('Page.navigate', {'url': 'https://gate-31-up.vercel.app/'})
for _ in range(200):
    if c.eval_async("document.readyState") == 'complete': break
    time.sleep(0.25)
time.sleep(4)

JS1 = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 60 && !document.querySelector('select[aria-label="Transition shape (live)"]'); i++) await sleep(500);
  const shapeSel = document.querySelector('select[aria-label="Transition shape (live)"]');
  const lenSel = document.querySelector('select[aria-label="Transition length (live)"]');
  const out = { shapeSel: !!shapeSel, lenSel: !!lenSel };
  if (shapeSel) {
    out.groups = [...shapeSel.querySelectorAll('optgroup')].map((g) => ({ label: g.label, items: [...g.querySelectorAll('option')].map((o) => o.textContent.trim()) }));
    out.autoOption = shapeSel.options[0].textContent.trim();
  }
  if (lenSel) out.lengths = [...lenSel.options].map((o) => o.textContent.trim());
  const row = shapeSel && shapeSel.closest('.g-sync');
  out.rowW = row ? Math.round(row.getBoundingClientRect().width) : null;
  out.rowScrollW = row ? Math.round(row.scrollWidth) : null;
  // Preview with no tracks loaded has to answer through the status line, which proves the button is wired in this build
  const btn = (t) => [...(row ? row.querySelectorAll('button') : [])].find((b) => b.textContent.trim() === t);
  out.buttons = row ? [...row.querySelectorAll('button')].map((b) => b.textContent.trim()) : [];
  if (btn('Preview')) { btn('Preview').click(); await sleep(900); }
  out.statusAfterPreview = (document.querySelector('.g-status[role=status]') || {}).textContent || '';
  window.__row = row;
  return JSON.stringify(out);
})()"""

JS2 = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const row = window.__row;
  const btn = (t) => [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === t);
  const out = {};
  // Save... with Auto selected must refuse and say why, rather than saving nothing silently
  window.prompt = () => 'live check';
  if (btn('Save…')) { btn('Save…').click(); await sleep(700); }
  out.statusAfterSave = (document.querySelector('.g-status[role=status]') || {}).textContent || '';
  out.savedOptions = [...document.querySelector('select[aria-label="Transition shape (live)"]').options].map((o) => o.textContent.trim()).filter((t) => t === 'live check');
  return JSON.stringify(out);
})()"""

def shot(path):
    from PIL import Image
    import io
    c.eval_async("(async()=>{const r=document.querySelector('select[aria-label=\"Transition length (live)\"]').closest('.g-sync'); r.scrollIntoView({block:'center'}); await new Promise(x=>setTimeout(x,500)); return 'ok'})()")
    r = c.call('Page.captureScreenshot', {'format': 'png'})
    raw = base64.b64decode(r['data'] if isinstance(r, dict) else json.loads(r['data'])['data'])
    im = Image.open(io.BytesIO(raw))
    px = list(im.convert('L').getdata())
    spread = max(px) - min(px)
    assert spread > 40, f'blank capture, contrast {spread}'
    im.save(path)
    print('shot', path, 'contrast', spread)

out = {}
r1 = c.eval_async(JS1); print('DOM', r1); out['dom'] = json.loads(r1)
shot('/downloads/live-prod-row.png')
r2 = c.eval_async(JS2); print('SAVE', r2); out['save'] = json.loads(r2)
json.dump(out, open('/tmp/live-prod.json', 'w'), indent=1)
