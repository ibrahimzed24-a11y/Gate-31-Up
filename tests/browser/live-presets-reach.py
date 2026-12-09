# P4: are the six built-in Live transition shapes reachable from the UI? Needs npm run dev on :3000 and chrome on 9223.
# python3 tests/browser/live-presets-reach.py   ->  prints every control whose text or aria-label names a built-in shape
import importlib.util, json, time, urllib.request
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
c = CDPClient(wait_page(9223)); c.sock.settimeout(120)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Page.navigate', {'url': 'http://localhost:3000/'})
for _ in range(160):
    if c.eval_async("document.readyState") == 'complete': break
    time.sleep(0.25)
time.sleep(2)
js = r"""
(async () => {
  const eng = window.__g31;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  eng.init(); await sleep(300);
  const shapes = window.__g31shapes ? window.__g31shapes() : null;
  const names = ['Seamless blend', 'Smooth blend', 'Quick blend', 'Bass swap', 'Filter sweep', 'Hard cut'];
  const all = [...document.querySelectorAll('button, select, option, [role=button], [role=tab], [role=radio], label, h3, h2')];
  const hit = (t) => names.some((n) => t && t.includes(n));
  const controls = all.map((e) => ({ tag: e.tagName.toLowerCase(), text: (e.textContent || '').trim().slice(0, 60), aria: e.getAttribute('aria-label') || '', title: e.getAttribute('title') || '' }))
    .filter((x) => hit(x.text) || hit(x.aria) || hit(x.title));
  const selects = [...document.querySelectorAll('select')].map((s) => ({ aria: s.getAttribute('aria-label') || '', n: s.options.length, first: s.options[0] ? s.options[0].textContent : '' }));
  const body = document.body.textContent || '';
  return JSON.stringify({ controls: controls.length, sample: controls.slice(0, 6), selects, shapesInDom: names.filter((n) => body.includes(n)), tabs: [...document.querySelectorAll('[role=tab], .g-tab, nav button')].map((b) => (b.textContent || '').trim()).slice(0, 12) });
})()
"""
r = c.eval_async(js)
print(r if isinstance(r, str) else json.dumps(r))
