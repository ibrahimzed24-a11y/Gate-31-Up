# P4: the AUTO MIX button through the real UI. Needs npm run dev on :3000 and chrome --headless=new --remote-debugging-port=9223.
# python3 tests/browser/auto-mix-gate.py
# IS THE STEADY TONE THE TRANSITION OR THE TAP? case A pauses deck A by hand with no transition; case B runs a plain blend.: arm an echo-out blend through the real runner and check the send opens, then closes on cancel. (this file: through the real import path: demo tracks, then two dropped 4-minute drum files). Cases: (1) no tracks, (2) tracks with no usable grid (sines), (3) key clash on drum tracks, (4) a drum pair that should arm.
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
  const sineAM = (secs, bpm, hz, name) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; for (let i = 0; i < n; i++) { const t = i / SR, env = 0.55 + 0.45 * Math.cos(2 * Math.PI * t / beat); x[i] = 0.35 * env * Math.sin(2 * Math.PI * hz * t); } const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const drums = (secs, bpm, name, kind) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm; let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5;
    for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR);
      for (let i = 0; i < SR * 0.25 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.8 * Math.sin(2 * Math.PI * (50 * t + 70 * (1 - Math.exp(-40 * t)) / 40)) * Math.exp(-t * 14); }
      const h0 = s0 + Math.round(beat * 0.5 * SR); if (kind !== 'K' && kind !== 'KL') for (let i = 0; i < SR * 0.05 && h0 + i < n; i++) x[h0 + i] += 0.3 * rnd() * Math.exp(-i / (SR * 0.012)); }
    if (kind === 'B') { for (let i = 0; i < n; i++) x[i] += 0.12 * Math.sin(2 * Math.PI * 1760 * i / SR); } if (kind === 'KL') { let y = 0; for (let i = 0; i < n; i++) { y += 0.03 * (x[i] - y); x[i] = y * 3; } } if (kind === 'B0') { x.fill(0); for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR); for (let i = 0; i < SR * 0.3 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.7 * Math.sin(2 * Math.PI * (45 * t + 40 * (1 - Math.exp(-60 * t)) / 60)) * Math.exp(-t * 9); } if (b % 2 === 1) for (let i = 0; i < SR * 0.12 && s0 + i < n; i++) x[s0 + i] += 0.35 * rnd() * Math.exp(-i / (SR * 0.04)); const h1 = s0 + Math.round(beat * 0.5 * SR); for (let i = 0; i < SR * 0.03 && h1 + i < n; i++) x[h1 + i] += 0.2 * rnd() * Math.exp(-i / (SR * 0.006)); } }
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(drums(40, 124, 'ToneA.wav', 'B')); dt.items.add(sineAM(40, 124, 110, 'SineB.wav'));
  const rowsBefore = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 240 && document.querySelectorAll('.g-track').length < rowsBefore + 2; i++) await sleep(500);
  const rows2 = [...document.querySelectorAll('.g-track')].map((r) => r.querySelector('.g-tt b')?.textContent);
  const idx = (nm) => rows2.findIndex((x) => x && x.includes(nm));
  const loadInfo = { rows2, buttonsA: byText('Load A').length, buttonsB: byText('Load B').length, iA: idx('ToneA'), iB: idx('SineB') };
  if (loadInfo.iA < 0 || loadInfo.iB < 0 || loadInfo.buttonsA < 2) return JSON.stringify({ demo: { rows: [], info: [], alert: '', status: '' }, dropped: { rows2, info2: [], stopped: 0, playing: 0, levelOut: { loadInfo } } });
  for (let k = 0; k < 40; k++) { byText('Load A')[idx('ToneA')].click(); await sleep(1200); byText('Load B')[idx('SineB')].click(); await sleep(1200); if (eng.decks.every((d) => d.meta && d.meta.grid && d.meta.grid.beat_events.length) || eng.decks.every((d) => d.meta && d.meta.gridFailed)) break; await sleep(1500); }
  const info2 = eng.decks.map((d) => d.meta ? { name: d.meta.name, bpm: d.meta.bpm, camelot: d.meta.camelot, beats: d.meta.grid ? d.meta.grid.beat_events.length : 0, gridFailed: !!d.meta.gridFailed, drumSpans: d.meta.grid && d.meta.grid.drum_spans ? d.meta.grid.drum_spans : null, dur: d.meta.duration } : null);
  const stopped = { skipped: true }, playing = { skipped: true };
  const d0 = eng.decks[0], d1 = eng.decks[1], lt = window.__g31lt;
  const beatSec = 60 / ((d0.meta && (d0.meta.bpmNow || d0.meta.bpm)) || 124);
  const code = "class LvTap extends AudioWorkletProcessor { constructor(){super(); this.a=0; this.g=[0,0]; this.n=0; this.t=[]; this.port.onmessage=()=>{ this.port.postMessage(this.t); };} process(inputs){ const ch=inputs[0]&&inputs[0][0]; if(ch){ const w=2*Math.PI*1760/sampleRate; for(let i=0;i<ch.length;i++){ const x=ch[i]; this.a+=x*x; this.g[0]+=x*Math.cos(w*this.n); this.g[1]-=x*Math.sin(w*this.n); this.n++; if(this.n>=11025){ this.t.push([currentTime, Math.sqrt(this.a/this.n), 2*Math.hypot(this.g[0],this.g[1])/this.n]); this.a=0; this.g=[0,0]; this.n=0; } } } return true } } registerProcessor('lvtap', LvTap)";
  await eng.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' })));
  const tap = new AudioWorkletNode(eng.ctx, 'lvtap'); const quiet = eng.ctx.createGain(); quiet.gain.value = 0.0001; eng.post.connect(tap); tap.connect(quiet); quiet.connect(eng.ctx.destination);
  const names = eng.decks.map((d) => d.meta && d.meta.name);
  const namesOk = names[0] === 'ToneA' && names[1] === 'SineB';
  const tapNow = () => new Promise((r) => { tap.port.onmessage = (e) => r(e.data); tap.port.postMessage(1); });
  const base = await tapNow();
  // CONTROL: B alone first. If B puts anything in the 1760 Hz band, the tail measurement below is worthless.
  d1.play(); await sleep(2500);
  const withB = await tapNow();
  d1.pause(); await sleep(400);
  const bAlone = withB.slice(base.length);
  // A alone, then an echo-out blend armed through the runner
  d0.play(); await sleep(2000);
  const aSrc = d0.pos() + 3;
  const armed = lt.arm(null, { kind: 'bars', bars: 0 }, 0, { aSrc, bSrc: 0.5, bars: 4, kind: 'echo-out' });
  const stateArmed = { msg: armed, phase: lt.state.phase, echo: eng.echoState(0) };
  const mk = () => { const a = eng.ctx.createAnalyser(); a.fftSize = 2048; const z = eng.ctx.createGain(); z.gain.value = 0.0001; a.connect(z); z.connect(eng.ctx.destination); return a; };
  const anX = mk(), anD = mk(), anS = mk(), anM = mk();
  d0.xfade.connect(anX); eng.post.connect(anM);
  let attached = { send: false, delay: false }, attachAt = null;
  const attach = () => { const es = (eng).echoes && (eng).echoes[0]; if (!es) return; if (!attached.send) { es.send.connect(anS); attached.send = true; attachAt = +eng.ctx.currentTime.toFixed(2); } if (!attached.delay) { es.delay.connect(anD); attached.delay = true; } };
  const buf = new Float32Array(2048);
  const rmsOf = (a) => { a.getFloatTimeDomainData(buf); let s2 = 0; for (let i = 0; i < buf.length; i++) s2 += buf[i] * buf[i]; return 20 * Math.log10(Math.sqrt(s2 / buf.length) + 1e-9); };
  const probe = [];
  for (let k = 0; k < 64; k++) {
    const live = eng.echoLive(0);
    attach();
    probe.push([+eng.ctx.currentTime.toFixed(2), lt.state.phase, live ? +live.send.toFixed(3) : null, live ? +live.wet.toFixed(3) : null, live ? +live.feedback.toFixed(3) : null,
      +d0.low.gain.value.toFixed(1), +d0.mid.gain.value.toFixed(1), +d0.high.gain.value.toFixed(1), +d0.xfade.gain.value.toFixed(3),
      +rmsOf(anX).toFixed(1), +rmsOf(anS).toFixed(1), +rmsOf(anD).toFixed(1), +rmsOf(anM).toFixed(1)]);
    await sleep(250);
  }
  const tDone = eng.ctx.currentTime;
  const stateDone = { phase: lt.state.phase, aPlaying: d0.playing, bPlaying: d1.playing, echo: eng.echoState(0) };
  const got = await tapNow();
  const ser = (arr) => arr.map((r) => [+r[0].toFixed(2), +(20 * Math.log10(r[2] + 1e-9)).toFixed(2)]);
  const levelOut = { beatSec: +beatSec.toFixed(4), aSrc: +aSrc.toFixed(2), names, namesOk, stateArmed, tDone: +tDone.toFixed(2), stateDone, bAlone: ser(bAlone), series: ser(got), probe, attachAt };
  if (d0.playing) d0.toggle(); if (d1.playing) d1.toggle();
  return JSON.stringify({ demo: { rows, info, alert: a1, status: s1 }, dropped: { rows2, info2, stopped, playing, levelOut } });
})()
""" 
print(c.eval_async(js))
c.close()
