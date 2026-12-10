# Play latency: how long after the play command does sound reach the master, with key lock on and the deck stretched?
# Measures the first audio block on the master after deck.play(), at 44.1/48 kHz, on a generated click track.
# Needs npm run dev on :3000 and headless chrome on 9223.
# python3 tests/browser/play-latency.py -> prints the delay for each case, writes /tmp/play-latency.json
import importlib.util, json, time, urllib.request
spec = importlib.util.spec_from_file_location('lanes', '/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient

def wait_page(port, t=40):
    for _ in range(t * 4):
        try:
            d = json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/json/list'))
            for p in d:
                if p.get('type') == 'page': return p['webSocketDebuggerUrl']
        except Exception: pass
        time.sleep(0.25)
    raise SystemExit('no page')

c = CDPClient(wait_page(9223)); c.sock.settimeout(300)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 2, 'mobile': True})
c.call('Page.navigate', {'url': 'http://localhost:3000/'})
for _ in range(200):
    if c.eval_async("document.readyState") == 'complete': break
    time.sleep(0.25)
time.sleep(2)
# headless Chrome keeps the AudioContext suspended until a gesture: evaluate with userGesture and resume it
c.call("Runtime.evaluate", {"expression": "(async () => { const e = window.__g31; if (!e) return 'no engine'; e.init(); await new Promise(r => setTimeout(r, 800)); await e.ctx.resume(); return e.ctx.state; })()", "awaitPromise": True, "returnByValue": True, "userGesture": True})
time.sleep(0.5)

JS = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const eng = window.__g31; eng.init(); await sleep(600);
  const ctx = eng.ctx; await ctx.resume(); await sleep(200);
  const SR = ctx.sampleRate;
  // a track that starts with a hard click and keeps clicking every 0.5 s, so any start is measurable
  const wav = (pcm) => { const h = new DataView(new ArrayBuffer(44)); const w = (o, s) => { for (let i = 0; i < s.length; i++) h.setUint8(o + i, s.charCodeAt(i)); };
    w(0,'RIFF'); h.setUint32(4,36+pcm.byteLength,true); w(8,'WAVE'); w(12,'fmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true); h.setUint32(24,SR,true); h.setUint32(28,SR*2,true); h.setUint16(32,2,true); h.setUint16(34,16,true); w(36,'data'); h.setUint32(40,pcm.byteLength,true);
    return [h.buffer, pcm.buffer]; };
  const clicks = (secs, bpm, name) => { const n = Math.round(SR * secs), x = new Float32Array(n), beat = 60 / bpm;
    for (let b = 0; b * beat < secs - 0.3; b++) { const s0 = Math.round(b * beat * SR);
      for (let i = 0; i < SR * 0.22 && s0 + i < n; i++) { const t = i / SR; x[s0 + i] += 0.8 * Math.sin(2 * Math.PI * (50 * t + 70 * (1 - Math.exp(-40 * t)) / 40)) * Math.exp(-t * 14); }
      const h0 = s0 + Math.round(beat * 0.5 * SR); for (let i = 0; i < SR * 0.05 && h0 + i < n; i++) x[h0 + i] += 0.35 * Math.exp(-i / (SR * 0.008)); }
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(clicks(120, 124, 'LatencyA.wav')); dt.items.add(clicks(120, 124, 'LatencyB.wav'));
  const before = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 200 && document.querySelectorAll('.g-track').length < before + 2; i++) await sleep(500);
  for (let i = 0; i < 120; i++) { const done = [...document.querySelectorAll('.g-track')].every((r) => !/analysing/i.test(r.textContent || '')); if (done) break; await sleep(500); }
  const rowOf = (nm) => [...document.querySelectorAll('.g-track')].find((r) => (r.querySelector('.g-tt b')?.textContent || '').includes(nm));
  const clickIn = (row, label) => { if (!row) return false; const b = [...row.querySelectorAll('button')].find((x) => x.textContent.trim() === label); if (b) b.click(); return !!b; };
  for (let k = 0; k < 40; k++) { clickIn(rowOf('LatencyA'), 'Load A'); await sleep(1000); if (eng.decks[0].meta && (eng.decks[0].meta.grid || eng.decks[0].meta.gridFailed)) break; await sleep(1000); }
  // a probe on the master: first block whose peak passes the threshold after a marker time
  const sp = ctx.createScriptProcessor(256, 2, 2);
  const silent = ctx.createGain(); silent.gain.value = 0;
  eng.master.connect(sp); sp.connect(silent); silent.connect(ctx.destination);
  const probe = { armed: 0, first: null };
  sp.onaudioprocess = (e) => {
    if (!probe.armed) return;
    const ch = e.inputBuffer.getChannelData(0);
    let pk = 0; for (let i = 0; i < ch.length; i++) pk = Math.max(pk, Math.abs(ch[i]));
    if (pk > 0.02 && probe.first === null) probe.first = e.playbackTime;
  };
  window.__probe = probe; window.__ctx = ctx;
  const measure = async (label, setup) => {
    const d = eng.decks[0];
    d.pause(); await sleep(400);
    d.seek(4.0); await sleep(300);
    setup && setup(d);
    await sleep(500);
    probe.first = null;
    probe.armed = 1;
    const t0 = ctx.currentTime;
    d.play();
    await sleep(900);
    probe.armed = 0;
    const delay = probe.first === null ? null : +(probe.first - t0).toFixed(3);
    return { label, delay, rate: +d.rate.toFixed(3), keyLock: eng.keyLock, stretch: d.useStretch() };
  };
  const out = { sampleRate: SR, cases: [] };
  eng.setKeyLock(true);
  out.cases.push(await measure('key lock on, rate 1.00 (no stretch)', (d) => d.setRate(1)));
  out.cases.push(await measure('key lock on, rate 1.05 (stretch)', (d) => d.setRate(1.05)));
  eng.setKeyLock(false);
  out.cases.push(await measure('key lock off, rate 1.05 (plain player)', (d) => d.setRate(1.05)));
  eng.setKeyLock(true);
  out.cases.push(await measure('key lock on, rate 0.95 (stretch)', (d) => d.setRate(0.95)));
  return JSON.stringify(out);
})()"""

print(c.eval_async(JS))
# the handover: the plain player starts the sound, the stretch engine takes over when its output arrives. No gap, and the
# playhead keeps advancing at the deck's rate across the join.
JS_HANDOVER = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const e = window.__g31, ctx = e.ctx, d = e.decks[0];
  const blocks = [];
  const sp = ctx.createScriptProcessor(256, 2, 2);
  const mute = ctx.createGain(); mute.gain.value = 0; sp.connect(mute); mute.connect(ctx.destination);
  e.master.connect(sp);
  sp.onaudioprocess = (ev) => { const ch = ev.inputBuffer.getChannelData(0); let pk = 0; for (let i = 0; i < ch.length; i++) pk = Math.max(pk, Math.abs(ch[i])); blocks.push({ t: +ev.playbackTime.toFixed(3), pk: +pk.toFixed(4) }); };
  e.setKeyLock(true);
  d.pause(); await sleep(300); d.seek(6.0); d.setRate(1.05); await sleep(300);
  blocks.length = 0;
  const t0 = ctx.currentTime;
  d.play();
  const pos0 = d.pos();
  await sleep(120);
  const pos1 = d.pos(), t1 = ctx.currentTime;
  await sleep(300);
  const pos2 = d.pos(), t2 = ctx.currentTime;
  const stActive = d.stActive, srcNull = d.src === null;
  await sleep(400);
  d.pause();
  const first = blocks.find((b) => b.pk > 0.02);
  const after = blocks.filter((b) => b.t > (first ? first.t + 0.02 : t0) && b.t < t0 + 0.45);
  const quiet = after.filter((b) => b.pk < 0.01);
  return JSON.stringify({ firstSound: first ? +(first.t - t0).toFixed(3) : null, blocks: blocks.length,
    minPeakAfterStart: after.length ? Math.min(...after.map((b) => b.pk)) : null, quietBlocks: quiet.length,
    rate1: +((pos1 - pos0) / (t1 - t0)).toFixed(3), rate2: +((pos2 - pos1) / (t2 - t1)).toFixed(3),
    deckRate: +d.rate.toFixed(3), stActive, preReleased: srcNull });
})()"""
print(c.eval_async(JS_HANDOVER))

