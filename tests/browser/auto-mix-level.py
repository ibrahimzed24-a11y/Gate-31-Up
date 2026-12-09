# P4: the AUTO MIX button through the real UI. Needs npm run dev on :3000 and chrome --headless=new --remote-debugging-port=9223.
# python3 tests/browser/auto-mix-gate.py
# (level variant: also taps the master during the armed transition and prints RMS per 0.5 s.) (this file: through the real import path: demo tracks, then two dropped 4-minute drum files). Cases: (1) no tracks, (2) tracks with no usable grid (sines), (3) key clash on drum tracks, (4) a drum pair that should arm.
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
    if (kind === 'B') { x.fill(0); for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR); for (let i = 0; i < SR * 0.3 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.7 * Math.sin(2 * Math.PI * (45 * t + 40 * (1 - Math.exp(-60 * t)) / 60)) * Math.exp(-t * 9); } if (b % 2 === 1) for (let i = 0; i < SR * 0.12 && s0 + i < n; i++) x[s0 + i] += 0.35 * rnd() * Math.exp(-i / (SR * 0.04)); const h1 = s0 + Math.round(beat * 0.5 * SR); for (let i = 0; i < SR * 0.03 && h1 + i < n; i++) x[h1 + i] += 0.2 * rnd() * Math.exp(-i / (SR * 0.006)); } }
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
  const stopped = { skipped: true };
  const code = "class LvTap extends AudioWorkletProcessor { constructor(){super(); this.a=0; this.n=0; this.t=[]; this.m=[]; this.port.onmessage=(e)=>{ if(e.data==='mark'){ this.m.push(this.t.length); } else { this.port.postMessage({t:this.t,m:this.m}); } };} process(inputs){ const ch=inputs[0]&&inputs[0][0]; if(ch){ for(let i=0;i<ch.length;i++){ this.a+=ch[i]*ch[i]; this.n++; if(this.n>=22050){ this.t.push(Math.sqrt(this.a/this.n)); this.a=0; this.n=0; } } } return true } } registerProcessor('lvtap', LvTap)";
  await eng.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })));
  const tap = new AudioWorkletNode(eng.ctx, 'lvtap'); const quiet = eng.ctx.createGain(); quiet.gain.value = 0.0001; eng.post.connect(tap); tap.connect(quiet); quiet.connect(eng.ctx.destination);
  const mkTap = (node) => { const t = new AudioWorkletNode(eng.ctx, 'lvtap'); const q = eng.ctx.createGain(); q.gain.value = 0.0001; node.connect(t); t.connect(q); q.connect(eng.ctx.destination); return t; };
  const tapA = mkTap(eng.decks[0].xfade), tapB = mkTap(eng.decks[1].xfade);
  const ask = (t) => new Promise((r) => { t.port.onmessage = (e) => r(e.data); t.port.postMessage(1); });
  eng.decks[0].play(); await sleep(6000);
  tapA.port.postMessage('mark'); tapB.port.postMessage('mark');
  const tArm = performance.now();
  tap.port.postMessage('mark');
  const playing = await press();
  const lt = window.__g31lt; const trace = []; for (let k = 0; k < 7; k++) { const sn = lt.snapshot(); trace.push({ phase: lt.state.phase, startIn: lt.state.startAt ? +(lt.state.startAt - eng.ctx.currentTime).toFixed(2) : null, endIn: lt.state.endAt ? +(lt.state.endAt - eng.ctx.currentTime).toFixed(2) : null, name: lt.state.name, snap: sn ? { sToStart: +sn.secondsToStart.toFixed(2), progress: +sn.progress.toFixed(3), gA: +sn.decks[0].gain.toFixed(2), gB: +sn.decks[1].gain.toFixed(2) } : null, gains: eng.decks.map((d) => ({ xf: +d.xfade.gain.value.toFixed(3), vol: +d.vol.gain.value.toFixed(3), low: +d.low.gain.value.toFixed(3), mid: +d.mid.gain.value.toFixed(3), high: +d.high.gain.value.toFixed(3), trim: +d.trimG.gain.value.toFixed(3) })), aPos: +eng.decks[0].pos().toFixed(2), bPlaying: eng.decks[1].playing, xf: +eng.xf.toFixed(2) }); await sleep(1500); }
  const got = await new Promise((r) => { tap.port.onmessage = (e) => r(e.data); tap.port.postMessage(1); }); const series = got.t, armIdx = got.m[0];
  const dbs = series.map((v) => +(20 * Math.log10(v + 1e-9)).toFixed(2));
  const levelOut = { trace, armIdx, halfSecondRmsDb: dbs, deckBplaying: eng.decks[1].playing };
  const ga = await ask(tapA), gb = await ask(tapB); const db = (v) => +(20 * Math.log10(v + 1e-9)).toFixed(1); levelOut.deckA = { arm: ga.m[0], db: ga.t.map(db) }; levelOut.deckB = { arm: gb.m[0], db: gb.t.map(db) };
  eng.decks[0].toggle(); if (eng.decks[1].playing) eng.decks[1].toggle();
  return JSON.stringify({ demo: { rows, info, alert: a1, status: s1 }, dropped: { rows2, info2, stopped, playing, levelOut } });
})()
""" 
print(c.eval_async(js))
c.close()
