# Does a load with a saved transition in localStorage log a React hydration error? Prints every console error captured.
# Usage: python3 tests/browser/hydration-check.py [url]   (default http://localhost:3000/)
# Needs headless chrome on 9223.
import importlib.util, json, sys, time, urllib.request
spec = importlib.util.spec_from_file_location('lanes', '/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3000/'

def wait_page(port, t=40):
    for _ in range(t * 4):
        try:
            d = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list'))
            for p in d:
                if p.get('type') == 'page': return p['webSocketDebuggerUrl']
        except Exception: pass
        time.sleep(0.25)
    raise SystemExit('no page')

c = CDPClient(wait_page(9223)); c.sock.settimeout(180)
c.call('Page.enable'); c.call('Runtime.enable'); c.call('Log.enable')
c.call('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 2, 'mobile': True})
c.call('Page.addScriptToEvaluateOnNewDocument', {'source': """
    window.__errs = [];
    const ce = console.error.bind(console);
    console.error = (...a) => { try { window.__errs.push(a.map((x) => (x && x.message) ? x.message : String(x)).join(' ').slice(0, 400)); } catch (e) {} ce(...a); };
    window.addEventListener('error', (e) => { try { window.__errs.push('window.onerror: ' + (e.message || '')); } catch (x) {} });
"""})

def load(url):
    c.call('Page.navigate', {'url': url})
    for _ in range(200):
        if c.eval_async("document.readyState") == 'complete': break
        time.sleep(0.25)
    time.sleep(3.5)

# 1. first visit: seed a saved transition the same way the app stores one, then reload so the next load has it
load(URL)
c.eval_async("""(() => {
  const cur = (n) => Array.from({ length: n + 1 }, (_, i) => ({ beat: i, v: i / n }));
  const mk = (name, len) => ({ name, lengthBeats: len, slideBeats: 0, curves: { xfade: cur(len), eqLow: cur(len), eqMid: cur(len), eqHigh: cur(len), filter: [{ beat: 0, v: 0 }, { beat: len, v: 0 }] } });
  localStorage.setItem('gate31.studio.presets.v1', JSON.stringify([mk('Hydration probe', 64)]));
  return 'seeded';
})()""")
load(URL)
out = c.eval_async("JSON.stringify({ url: location.href, errs: window.__errs || [], stored: (JSON.parse(localStorage.getItem('gate31.studio.presets.v1') || '[]')).map((p) => p.name), selectHas: [...document.querySelectorAll('select[aria-label=\"Transition shape (live)\"] option')].map((o) => o.textContent.trim()).includes('Hydration probe') })")
print(out)
