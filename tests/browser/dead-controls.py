"""Dead-control walk: click every visible control in a view and record whether anything observable changed.

A control counts as live only if using it changes something a person could see: the page text, another control's
state (class, aria, disabled, selected option), or a value the engine reports. The control's own value is excluded
from the comparison, so a select that changes only its own value reads as NO-CHANGE - which is the point: the question
is whether the choice has a consequence.

Usage (dev server on :3000, headless Chrome on :9223; tests/browser/walk-slice.sh starts both):
    python3 tests/browser/dead-controls.py live 0 12        # view, first index, last index (exclusive)
    ONLY=5,12,26 python3 tests/browser/dead-controls.py live 0 0
Views: live, studio. Prints one JSON line per control, then a SUMMARY line.
"""
import importlib.util, json, os, sys, time, urllib.request
spec = importlib.util.spec_from_file_location('lanes', '/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient

view = sys.argv[1] if len(sys.argv) > 1 else 'live'
lo = int(sys.argv[2]) if len(sys.argv) > 2 else 0
hi = int(sys.argv[3]) if len(sys.argv) > 3 else 10

d = json.load(urllib.request.urlopen('http://127.0.0.1:9223/json/list'))
url = [p['webSocketDebuggerUrl'] for p in d if p.get('type') == 'page'][0]
c = CDPClient(url); c.sock.settimeout(240)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 2, 'mobile': True})

CONTROLS = """(() => {
  const root = document.querySelector('.g-app'); if (!root) return [];
  const out = [];
  for (const el of root.querySelectorAll('button, select, input[type=range], input[type=number], input[type=text]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.offsetParent === null || getComputedStyle(el).visibility === 'hidden') continue;
    if (el.closest('.g-lib')) continue;   // library rows have their own harness
    out.push({ tag: el.tagName.toLowerCase(), label: (el.getAttribute('aria-label') || el.textContent || el.value || '').trim().slice(0, 40), disabled: !!el.disabled });
  }
  return out;
})()"""

# State a person could notice, minus the control's own value (index i in the same query order as CONTROLS).
SNAP = """(() => {
  const root = document.querySelector('.g-app');
  const all = [...root.querySelectorAll('button, select, input[type=range], input[type=number], input[type=text]')]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden' && !el.closest('.g-lib'); });
  const txt = (root.textContent || '').replace(/\\s+/g, ' ').slice(0, 20000);
  let h = 0; for (let k = 0; k < txt.length; k++) h = (h * 31 + txt.charCodeAt(k)) | 0;
  const st = [];
  for (let k = 0; k < all.length; k++) {
    if (k === %d) continue;
    const el = all[k];
    st.push(el.className + '|' + el.getAttribute('aria-pressed') + '|' + el.getAttribute('aria-expanded') + '|' + el.getAttribute('aria-label') + '|' + (el.getAttribute('title') || '').slice(0, 120) + '|' + (el.disabled ? 'D' : '') + '|' + (el.tagName === 'SELECT' ? el.value : (el.type === 'range' || el.type === 'number' || el.type === 'text' ? el.value : '')));
  }
  const e = window.__g31, dk = e && e.decks && e.decks[0], dk2 = e && e.decks && e.decks[1];
  const extra = (dk ? [dk.playing, dk.pos().toFixed(2)] : ['no-deck', '0'])
    .concat([dk2 ? dk2.playing : '', (e && e.ltPhase) || '', (document.querySelector('.g-status') || {}).textContent || '']).join('~');
  // structure and geometry: catches a panel that collapses and a timeline that zooms, neither of which changes text
  let ch = 0; const nodes = root.querySelectorAll('*');
  for (let k = 0; k < nodes.length; k++) { const cn = nodes[k].className; if (typeof cn === 'string') for (let j = 0; j < cn.length; j++) ch = (ch * 31 + cn.charCodeAt(j)) | 0; }
  let mw = 0, msw = 0;
  for (let k = 0; k < nodes.length; k++) { if (nodes[k].clientWidth > mw) mw = nodes[k].clientWidth; if (nodes[k].scrollWidth > msw) msw = nodes[k].scrollWidth; }
  const geo = [nodes.length, root.scrollWidth, root.scrollHeight, mw, msw].join('x');
  return h + ':' + st.join(';') + ':' + extra + ':' + ch + ':' + geo;
})()"""

TONES = """(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ctx = new AudioContext(); const SR = ctx.sampleRate;
  const wav = (pcm) => { const h = new DataView(new ArrayBuffer(44)); const w = (o, s2) => { for (let i = 0; i < s2.length; i++) h.setUint8(o + i, s2.charCodeAt(i)); };
    w(0,'RIFF'); h.setUint32(4,36+pcm.byteLength,true); w(8,'WAVE'); w(12,'fmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true); h.setUint32(24,SR,true); h.setUint32(28,SR*2,true); h.setUint16(32,2,true); h.setUint16(34,16,true); w(36,'data'); h.setUint32(40,pcm.byteLength,true);
    return [h.buffer, pcm.buffer]; };
  const tone = (secs, hz, name) => { const n = Math.round(SR * secs), x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = 0.35 * Math.sin(2 * Math.PI * hz * i / SR);
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000);
    return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(tone(20, 440, 'Walk A.wav')); dt.items.add(tone(20, 330, 'Walk B.wav'));
  const before = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 120 && document.querySelectorAll('.g-track').length < before + 2; i++) await sleep(250);
  for (let i = 0; i < 120; i++) { const rows = [...document.querySelectorAll('.g-track')]; if (rows.length && rows.every((r) => !/analysing/i.test(r.textContent || ''))) break; await sleep(250); }
  const rows = [...document.querySelectorAll('.g-track')];
  for (const [k, name] of [[0, 'Walk A'], [1, 'Walk B']]) { const row = rows.find((r) => (r.querySelector('.g-tt b')?.textContent || '').includes(name)); const b = [...(row ? row.querySelectorAll('button') : [])].find((x) => x.textContent.trim() === 'Load ' + 'AB'[k]); if (b) b.click(); await sleep(600); }
  for (let i = 0; i < 80; i++) { const ok = [0, 1].every((k) => { const m = window.__g31 && window.__g31.decks[k].meta; return m && (m.grid || m.gridFailed); }); if (ok) break; await sleep(250); }
  ctx.close(); return document.querySelectorAll('.g-track').length;
})()"""


def load():
    c.call('Page.navigate', {'url': 'http://localhost:3000/'})
    for _ in range(120):
        if c.eval_async("document.readyState") == 'complete': break
        time.sleep(0.2)
    if os.environ.get('CLEAR'):
        # a fresh library per run: earlier runs leave tracks behind and AUTO SET then waits on their analysis
        c.eval_async("(() => { try { localStorage.clear(); } catch (e) {} return 1; })()")
        c.call('Page.reload')
        time.sleep(2.5)
    time.sleep(1.1)
    if os.environ.get('TRACKS') and not globals().get('_loaded'):
        globals()['_loaded'] = True
        print('tracks', c.eval_async(TONES), file=sys.stderr)
    if view == 'studio':
        c.eval_async("(() => { const b = [...document.querySelectorAll('.g-app button')].find(x => /STUDIO/i.test(x.textContent)); if (b) b.click(); return 1; })()")
        time.sleep(1.2)
    if os.environ.get('AUTOSET'):
        print('autoset', c.eval_async("""(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const b = [...document.querySelectorAll('.g-app button')].find((x) => /AUTO SET/.test(x.textContent));
          if (!b) return 'no button';
          for (let i = 0; i < 60 && b.disabled; i++) await sleep(250);
          if (b.disabled) return 'disabled';
          b.click();
          for (let i = 0; i < 80; i++) { if (document.querySelector('.g-tl') || document.querySelector('.g-ruler')) return 'set built'; await sleep(250); }
          return 'no timeline';
        })()"""), file=sys.stderr)

rows = []
load()
controls = c.eval_async(CONTROLS)
print('controls', len(controls), file=sys.stderr)
only = [int(x) for x in os.environ.get('ONLY', '').split(',') if x.strip() != '']
idxs = only if only else list(range(lo, min(hi, len(controls))))
if os.environ.get('NOLOAD'):
    load()
    controls = c.eval_async(CONTROLS)
    print('controls', len(controls), file=sys.stderr)
for i in idxs:
    _t0 = time.time()
    ctl = controls[i]
    if not os.environ.get('NOLOAD'): load()
    before = c.eval_async(SNAP % i)
    use = """(() => { const root = document.querySelector('.g-app');
      const all = [...root.querySelectorAll('button, select, input[type=range], input[type=number], input[type=text]')]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width && r.height && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden' && !el.closest('.g-lib'); });
      const el = all[%d]; if (!el) return 'missing'; if (el.disabled) return 'disabled'; el.focus();
      // React keeps its own value tracker on the node: a plain el.value = x then 'change' is swallowed as "no change".
      // Going through the prototype setter makes React see a real edit.
      const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      const setVal = Object.getOwnPropertyDescriptor(proto, 'value').set;
      if (el.tagName === 'SELECT') { const n = el.options.length; if (n < 2) return 'single-option'; setVal.call(el, el.options[(el.selectedIndex + 1) %% n].value); el.dispatchEvent(new Event('change', { bubbles: true })); return 'chose ' + el.options[el.selectedIndex].text; }
      if (el.type === 'range' || el.type === 'number') { const mn = +(el.min || 0), mx = +(el.max || 100), v = +el.value; const nv = Math.min(mx, v + (mx - mn) / 20); setVal.call(el, String(nv)); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return 'set ' + nv; }
      el.click(); return 'clicked'; })()""" % i
    res = c.eval_async(use)
    # Preview renders a blend offline before it flips to Stop, so give it longer than a plain toggle
    time.sleep(1.6 if 'review' in ctl['label'] else 0.45)
    after = c.eval_async(SNAP % i)
    rows.append({'i': i, **ctl, 'use': res, 'changed': before != after, 'secs': round(time.time() - _t0, 1)})
    print(json.dumps(rows[-1]))

dead = [r for r in rows if r['use'] not in ('disabled', 'missing', 'single-option') and not r['changed']]
print('SUMMARY', json.dumps({'view': view, 'tested': len(rows), 'used': len([r for r in rows if r['use'] not in ('disabled', 'missing', 'single-option')]), 'no_change': [[r['i'], r['label']] for r in dead]}))
