# P4: the AUTO MIX shape select at mobile width (390x844), both states, real clicks. Needs npm run dev on :3000 and chrome on 9223.
# python3 tests/browser/live-shape-select.py  ->  /downloads/live-shape-idle.png, /downloads/live-shape-armed.png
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
def shot(path):
    r = c.call('Page.captureScreenshot', {'format': 'png'})
    data = r['data'] if isinstance(r, dict) else json.loads(r)['data']
    open(path, 'wb').write(base64.b64decode(data))
    print('shot', path)
JS1 = r"""(async () => {
  const eng = window.__g31;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  eng.init(); await sleep(300);
  const SR = eng.ctx.sampleRate;
  const wav = (pcm) => { const h = new DataView(new ArrayBuffer(44)); const w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0,'RIFF'); h.setUint32(4,36+pcm.byteLength,true); w(8,'WAVE'); w(12,'fmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true); h.setUint32(24,SR,true); h.setUint32(28,SR*2,true); h.setUint16(32,2,true); h.setUint16(34,16,true); w(36,'data'); h.setUint32(40,pcm.byteLength,true);
    return [h.buffer, pcm.buffer]; };
  const sineAM = (secs, bpm, hz, name) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; for (let i = 0; i < n; i++) { const t = i / SR, env = 0.55 + 0.45 * Math.cos(2 * Math.PI * t / beat); x[i] = 0.35 * env * Math.sin(2 * Math.PI * hz * t); } const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const drums = (secs, bpm, name, kind) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5;
    for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR);
      for (let i = 0; i < SR * 0.25 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.8 * Math.sin(2 * Math.PI * (50 * t + 70 * (1 - Math.exp(-40 * t)) / 40)) * Math.exp(-t * 14); }
      const h0 = s0 + Math.round(beat * 0.5 * SR); if (kind !== 'K' && kind !== 'KL') for (let i = 0; i < SR * 0.05 && h0 + i < n; i++) x[h0 + i] += 0.3 * rnd() * Math.exp(-i / (SR * 0.012)); }
    if (kind === 'B') { for (let i = 0; i < n; i++) x[i] += 0.12 * Math.sin(2 * Math.PI * 1760 * i / SR); } if (kind === 'KL') { let y = 0; for (let i = 0; i < n; i++) { y += 0.03 * (x[i] - y); x[i] = y * 3; } } if (kind === 'B0') { x.fill(0); for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR); for (let i = 0; i < SR * 0.3 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.7 * Math.sin(2 * Math.PI * (45 * t + 40 * (1 - Math.exp(-60 * t)) / 60)) * Math.exp(-t * 9); } if (b % 2 === 1) for (let i = 0; i < SR * 0.12 && s0 + i < n; i++) x[s0 + i] += 0.35 * rnd() * Math.exp(-i / (SR * 0.04)); const h1 = s0 + Math.round(beat * 0.5 * SR); for (let i = 0; i < SR * 0.03 && h1 + i < n; i++) x[h1 + i] += 0.2 * rnd() * Math.exp(-i / (SR * 0.006)); } }
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(drums(180, 124, 'ToneA.wav', 'B')); dt.items.add(sineAM(180, 124, 110, 'SineB.wav'));
  const rowsBefore = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 160 && document.querySelectorAll('.g-track').length < rowsBefore + 2; i++) await sleep(500);
  await sleep(1500);
  const rowOf = (nm) => [...document.querySelectorAll('.g-track')].find((r) => (r.querySelector('.g-tt b')?.textContent || '').includes(nm));
  const clickIn = (row, label) => { if (!row) return false; const b = [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === label); if (b) b.click(); return !!b; };
  clickIn(rowOf('ToneA'), 'STUDIO'); await sleep(1500);
  const lib = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'LIBRARY');
  if (lib) lib.click(); await sleep(700);
  const addB = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('SineB'));
  if (addB) addB.click(); await sleep(2000);
  let play = null;
  for (let k = 0; k < 10; k++) { play = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'PLAY THIS TRANSITION'); if (play) break; const z = document.querySelector('.g-zone'); if (z && k === 2) z.click(); await sleep(1200); }
  if (!play) return JSON.stringify({ stage: 'no PLAY THIS TRANSITION' });
  const an = eng.ctx.createAnalyser(); an.fftSize = 2048; eng.post.connect(an);
  const zz = eng.ctx.createGain(); zz.gain.value = 0.0001; an.connect(zz); zz.connect(eng.ctx.destination);
  const buf = new Float32Array(2048);
  const rms = () => { an.getFloatTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return 20 * Math.log10(Math.sqrt(s / buf.length) + 1e-9); };
  const preview = { idle: +rms().toFixed(1), series: [] };
  play.click();
  for (let k = 0; k < 12; k++) { const b = [...document.querySelectorAll('button')].find((x) => /^(STOP|PREPARING…)$/.test(x.textContent.trim())); preview.series.push([k, +rms().toFixed(1), b ? b.textContent.trim() : 'gone']); await sleep(300); }
  const stop = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'STOP');
  preview.playing = !!stop; if (stop) stop.click(); await sleep(600);
  preview.after = +rms().toFixed(1);
  let oi = null;
  for (let k = 0; k < 10; k++) { oi = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'OPEN IN LIVE'); if (oi) break; await sleep(1000); }
  if (!oi) return JSON.stringify({ stage: 'no OPEN IN LIVE', preview });
  oi.click(); await sleep(3000);
  eng.decks[0].play(); await sleep(1200);
  const sel = document.querySelector('select[aria-label="Transition shape (live)"]');
  const row = sel ? sel.closest('.g-sync') : null;
  const startBtn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Start') : null;
  const chosen = sel ? sel.value : null;
  if (startBtn) startBtn.click(); await sleep(2600);
  const lt = window.__g31lt;
  const armed = document.querySelector('.g-armed');
  const st = document.querySelector('.g-status[role=status]');
  if (row) { row.scrollIntoView({ block: 'center' }); await sleep(400); }
  const box = row ? row.getBoundingClientRect() : null;
  return JSON.stringify({ stage: 'ok', preview, chosen, options: sel ? [...sel.options].map((o) => o.textContent) : [], selDisabled: sel ? sel.disabled : null,
    phase: lt.state.phase, armedShape: lt.state.phase === 'idle' ? '' : lt.state.name, armedLine: armed ? armed.textContent : '', status: st ? st.textContent.slice(0, 220) : '',
    names: eng.decks.map((d) => d.meta && d.meta.name), rowTop: box ? Math.round(box.top + window.scrollY) : 0, rowH: box ? Math.round(box.height) : 0 });
})()"""

r1 = c.eval_async(JS1)
print('PHASE1', r1)
_1 = json.loads(r1)
if _1.get('stage') == 'ok':
    r = c.call('Page.captureScreenshot', {'format': 'png', 'clip': {'x': 0, 'y': max(0, _1['rowTop'] - 6), 'width': 390, 'height': _1['rowH'] + 40, 'scale': 2}})
    open('/downloads/live-studio-shape-armed-row.png', 'wb').write(base64.b64decode(r['data'] if isinstance(r, dict) else json.loads(r['data'])['data']))
    print('shot armed row')
