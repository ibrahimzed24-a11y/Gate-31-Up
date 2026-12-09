# P4: the AUTO MIX button through the real UI. Needs npm run dev on :3000 and chrome --headless=new --remote-debugging-port=9223.
# python3 tests/browser/auto-mix-gate.py
# CANCEL test (armed and mid-run). (level variant: also taps the master during the armed transition and prints RMS per 0.5 s.) (this file: through the real import path: demo tracks, then two dropped 4-minute drum files). Cases: (1) no tracks, (2) tracks with no usable grid (sines), (3) key clash on drum tracks, (4) a drum pair that should arm.
# Reports the text shown next to the control, whether an alert is present, and whether the status says armed.
import importlib.util, json, sys, time, urllib.request
spec = importlib.util.spec_from_file_location('lanes','/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient
def wait_page(port, t=30):
    for _ in range(t*4):
        try:
            d=json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list'))
            for p in d:
                if p.get('type')=='page': return p['webSocketDebuggerUrl']
        except Exception: pass
        time.sleep(0.25)
    raise SystemExit('no page')
c = CDPClient(wait_page(9223)); c.sock.settimeout(240)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Page.navigate', {'url':'http://localhost:3000/'})
for _ in range(160):
    if c.eval_async("document.readyState")=='complete': break
    time.sleep(0.25)
time.sleep(2)
js = r"""
(async () => {
  const eng = window.__g31;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const alert = () => { const a = document.querySelector('[role=alert].g-warn'); return a ? a.textContent : ''; };
  const status = () => { const s = document.querySelector('.g-status[role=status]'); return s ? s.textContent : ''; };
  const byText = (t) => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === t);
  eng.init(); await sleep(400); const rows = [], info = [], a1 = '', s1 = '';
  const SR = eng.ctx.sampleRate;
  const wav = (pcm) => { const h = new DataView(new ArrayBuffer(44)); const w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0,'RIFF'); h.setUint32(4,36+pcm.byteLength,true); w(8,'WAVE'); w(12,'fmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true); h.setUint32(24,SR,true); h.setUint32(28,SR*2,true); h.setUint16(32,2,true); h.setUint16(34,16,true); w(36,'data'); h.setUint32(40,pcm.byteLength,true);
    return [h.buffer, pcm.buffer]; };
  const drums = (secs, bpm, name, kind) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5;
    for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR);
      for (let i = 0; i < SR * 0.25 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.8 * Math.sin(2 * Math.PI * (50 * t + 70 * (1 - Math.exp(-40 * t)) / 40)) * Math.exp(-t * 14); }
      const h0 = s0 + Math.round(beat * 0.5 * SR); for (let i = 0; i < SR * 0.05 && h0 + i < n; i++) x[h0 + i] += 0.3 * rnd() * Math.exp(-i / (SR * 0.012)); }
    if (kind === 'B') { for (let i = 0; i < n; i++) x[i] += 0.12 * Math.sin(2 * Math.PI * 1760 * i / SR); } if (kind === 'B0') { x.fill(0); for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR); for (let i = 0; i < SR * 0.3 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.7 * Math.sin(2 * Math.PI * (45 * t + 40 * (1 - Math.exp(-60 * t)) / 60)) * Math.exp(-t * 9); } if (b % 2 === 1) for (let i = 0; i < SR * 0.12 && s0 + i < n; i++) x[s0 + i] += 0.35 * rnd() * Math.exp(-i / (SR * 0.04)); const h1 = s0 + Math.round(beat * 0.5 * SR); for (let i = 0; i < SR * 0.03 && h1 + i < n; i++) x[h1 + i] += 0.2 * rnd() * Math.exp(-i / (SR * 0.006)); } }
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(drums(150, 124, 'DrumsA.wav')); dt.items.add(drums(150, 124, 'DrumsB.wav', 'B'));
  const rowsBefore = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 240 && document.querySelectorAll('.g-track').length < rowsBefore + 2; i++) await sleep(500);
  const rows2 = [...document.querySelectorAll('.g-track')].map((r) => r.querySelector('.g-tt b')?.textContent);
  const idx = (nm) => rows2.findIndex((x) => x && x.includes(nm));
  for (let k = 0; k < 40; k++) { byText('Load A')[idx('DrumsA')].click(); await sleep(1200); byText('Load B')[idx('DrumsB')].click(); await sleep(1200); if (eng.decks.every((d) => d.meta && d.meta.grid && d.meta.grid.beat_events.length) || eng.decks.every((d) => d.meta && d.meta.gridFailed)) break; await sleep(1500); }
  const info2 = eng.decks.map((d) => d.meta ? { name: d.meta.name, bpm: d.meta.bpm, camelot: d.meta.camelot, beats: d.meta.grid ? d.meta.grid.beat_events.length : 0, gridFailed: !!d.meta.gridFailed, drumSpans: d.meta.grid && d.meta.grid.drum_spans ? d.meta.grid.drum_spans : null, dur: d.meta.duration } : null);
  const press = async () => { [...document.querySelectorAll('button')].find((b) => (b.title || '').startsWith('Arm an automatic transition')).click(); await sleep(1500); return { alert: alert(), status: status() }; };
  const lt = window.__g31lt;
  const cancelBtn = () => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Cancel' && (b.title || '').startsWith('Cancel the armed'));
  const snap = () => ({ phase: lt.state.phase, aPlaying: eng.decks[0].playing, bPlaying: eng.decks[1].playing, gains: eng.decks.map((d) => ({ xf: +d.xfade.gain.value.toFixed(2), low: +d.low.gain.value.toFixed(1), mid: +d.mid.gain.value.toFixed(1), high: +d.high.gain.value.toFixed(1) })), crossfader: +eng.xf.toFixed(2) });
  const pressStart = () => [...document.querySelectorAll('button')].find((b) => (b.title || '').startsWith('Arm an automatic transition')).click();
  const out = {};
  // case 1: cancel while armed
  eng.decks[0].play(); await sleep(4000);
  out.idleDisabled = (() => { const b = cancelBtn(); return b ? b.disabled : null; })(); out.idleOpacity = (() => { const b = cancelBtn(); return b ? getComputedStyle(b).opacity : null; })();
  pressStart(); for (let k = 0; k < 80 && lt.state.phase !== 'armed'; k++) await sleep(50); await sleep(100);
  out.armedBtnPresent = !!cancelBtn() && !cancelBtn().disabled; out.armedBefore = snap();
  out.armedStatus = (document.querySelector('.g-status')?.textContent || '').trim();
  const m = /bar (\d+), a phrase start/.exec(out.armedStatus);
  out.armedPhraseBar = m ? +m[1] : null; out.armedBarIsPhrase = m ? (+m[1] - 1) % 8 === 0 : null;
  out.armedNamesWindow = /(Classic outro mix|Main to main swap|Breakdown into drop|Cut on a hot cue|Energy swap|Mashup)/.test(out.armedStatus);
  { const st = lt.state, d0 = eng.decks[0]; const aSrc = d0.pos() + (st.startAt - eng.ctx.currentTime) * d0.rate; const barS = 4 * 60 / d0.meta.bpm;
    out.blendStartsAtSrc = +aSrc.toFixed(2); out.blendStartsAtBar = +(aSrc / barS).toFixed(2); out.nextBarBar = Math.ceil(aSrc / barS); }
  const b1 = cancelBtn(); if (b1 && !b1.disabled) b1.click(); await sleep(2500);
  out.armedAfter = snap(); out.armedBtnGone = !!cancelBtn() && cancelBtn().disabled;
  // case 2: cancel mid-run
  if (eng.decks[1].playing) eng.decks[1].toggle(); eng.decks[1].seek(0);
  await sleep(1500);
  pressStart(); for (let k = 0; k < 60 && lt.state.phase !== 'running'; k++) await sleep(250); await sleep(3000);
  out.runBtnPresent = !!cancelBtn() && !cancelBtn().disabled; out.runBefore = snap();
  const b2 = cancelBtn(); if (b2 && !b2.disabled) b2.click(); await sleep(2500);
  out.runAfter = snap(); out.runBtnGone = !!cancelBtn() && cancelBtn().disabled;
  eng.decks.forEach((d) => { if (d.playing) d.toggle(); });
  const stopped = out, playing = out, levelOut = out;
  return JSON.stringify({ demo: { rows, info, alert: a1, status: s1 }, dropped: { rows2, info2, stopped, playing, levelOut } });
})()
""" 
print(c.eval_async(js))
c.close()
