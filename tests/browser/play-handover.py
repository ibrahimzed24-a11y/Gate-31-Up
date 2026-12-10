"""Play-path hand-over: press play at a non-100% tempo and measure the master output level, block by block, across the
moment the plain player hands over to the stretch engine. The press must be heard at once, the level must stay flat
(no hole while the stretch ramps, no bump from the two paths overlapping), and the playhead must advance at the tempo.

Run against the dev server on :3000 with headless Chrome on :9223 (devtools, remote-debugging-port=9223).
    RATE=1.05 python3 tests/browser/play-handover.py
RATE defaults to 1.05. Measured 10 Dec: dipRatio 0.998 / 0.999 / 0.997 at rates 1.05 / 0.95 / 1.5, first sound 9-15 ms.
Before the fix (70aed4b) the same harness read dip 0.123 and a rise to 0.30 (+2.9 dB) around the join.
"""
import os, sys
RATE = float(os.environ.get('RATE','1.05'))
import importlib.util, json, time, urllib.request
spec = importlib.util.spec_from_file_location('lanes', '/home/sandbox/wt-key/tests/browser/lanes-acceptance.py')
lanes = importlib.util.module_from_spec(spec); spec.loader.exec_module(lanes)
CDPClient = lanes.CDPClient
d = json.load(urllib.request.urlopen('http://127.0.0.1:9223/json/list'))
url = [p['webSocketDebuggerUrl'] for p in d if p.get('type') == 'page'][0]
c = CDPClient(url); c.sock.settimeout(240)
c.call('Page.enable'); c.call('Runtime.enable')
c.call('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 2, 'mobile': True})
c.call('Page.navigate', {'url': 'http://localhost:3000/'})
for _ in range(200):
    if c.eval_async("document.readyState") == 'complete': break
    time.sleep(0.25)
time.sleep(2)
c.call('Runtime.evaluate', {'expression': "(async () => { const e = window.__g31; e.init(); await new Promise(r => setTimeout(r, 900)); await e.ctx.resume(); return e.ctx.state; })()", 'awaitPromise': True, 'returnByValue': True, 'userGesture': True})
time.sleep(0.5)

JS = r"""(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const e = window.__g31, ctx = e.ctx, SR = ctx.sampleRate;
  const wav = (pcm) => { const h = new DataView(new ArrayBuffer(44)); const w = (o, s2) => { for (let i = 0; i < s2.length; i++) h.setUint8(o + i, s2.charCodeAt(i)); };
    w(0,'RIFF'); h.setUint32(4,36+pcm.byteLength,true); w(8,'WAVE'); w(12,'fmt '); h.setUint32(16,16,true); h.setUint16(20,1,true); h.setUint16(22,1,true); h.setUint32(24,SR,true); h.setUint32(28,SR*2,true); h.setUint16(32,2,true); h.setUint16(34,16,true); w(36,'data'); h.setUint32(40,pcm.byteLength,true);
    return [h.buffer, pcm.buffer]; };
  const tone = (secs, hz, name) => { const n = Math.round(SR * secs), x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = 0.35 * Math.sin(2 * Math.PI * hz * i / SR);
    const p = new Int16Array(n); for (let i = 0; i < n; i++) p[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 28000); return new File(wav(p), name, { type: 'audio/wav' }); };
  const dt = new DataTransfer(); dt.items.add(tone(20, 440, 'Steady.wav'));
  const before = document.querySelectorAll('.g-track').length;
  document.querySelector('.g-app').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  for (let i = 0; i < 160 && document.querySelectorAll('.g-track').length < before + 1; i++) await sleep(500);
  for (let i = 0; i < 100; i++) { const done = [...document.querySelectorAll('.g-track')].every((r) => !/analysing/i.test(r.textContent || '')); if (done) break; await sleep(500); }
  const row = [...document.querySelectorAll('.g-track')].find((r) => (r.querySelector('.g-tt b')?.textContent || '').includes('Steady'));
  const loadA = [...(row ? row.querySelectorAll('button') : [])].find((b) => b.textContent.trim() === 'Load A');
  if (loadA) loadA.click();
  for (let i = 0; i < 80 && !(e.decks[0].meta && (e.decks[0].meta.grid || e.decks[0].meta.gridFailed)); i++) await sleep(500);
  const d = e.decks[0];
  const blocks = [];
  const sp = ctx.createScriptProcessor(256, 2, 2);
  const mute = ctx.createGain(); mute.gain.value = 0; sp.connect(mute); mute.connect(ctx.destination);
  e.master.connect(sp);
  sp.onaudioprocess = (ev) => { const ch = ev.inputBuffer.getChannelData(0); let pk = 0; for (let i = 0; i < ch.length; i++) pk = Math.max(pk, Math.abs(ch[i])); blocks.push({ t: ev.playbackTime, pk }); };
  e.setKeyLock(true);
  d.pause(); await sleep(300); d.seek(6.0); d.setRate(RATE); await sleep(400);
  blocks.length = 0;
  const t0 = ctx.currentTime;
  const posSamples = [];
  d.play();
  const iv = setInterval(() => posSamples.push([+(ctx.currentTime - t0).toFixed(3), +d.pos().toFixed(3)]), 20);
  await sleep(600);
  clearInterval(iv);
  const stActive = d.stActive, preReleased = d.src === null;
  d.pause(); sp.onaudioprocess = null;
  const inWin = blocks.filter((b) => b.t >= t0 && b.t <= t0 + 0.5);
  const peaks = inWin.map((b) => b.pk);
  const steady = peaks.length ? peaks.slice(-8).reduce((a, b) => a + b, 0) / Math.min(8, peaks.length) : 0;
  let maxStep = 0; for (let i = 1; i < posSamples.length; i++) maxStep = Math.max(maxStep, Math.abs(posSamples[i][1] - posSamples[i - 1][1]));
  const first = inWin.find((b) => b.pk > 0.02);
  return JSON.stringify({ firstSound: first ? +(first.t - t0).toFixed(3) : null, steadyPeak: +steady.toFixed(4),
    minPeakInWindow: peaks.length ? +Math.min(...peaks).toFixed(4) : null,
    dipRatio: steady && peaks.length ? +(Math.min(...peaks) / steady).toFixed(3) : null,
    posFirst: posSamples[0], posLast: posSamples[posSamples.length - 1],
    meanRate: posSamples.length > 2 ? +((posSamples[posSamples.length - 1][1] - posSamples[2][1]) / (posSamples[posSamples.length - 1][0] - posSamples[2][0])).toFixed(3) : null,
    maxPosStep: +maxStep.toFixed(4), stActive, preReleased,
    series: inWin.slice(0, 60).map((b) => [+(b.t - t0).toFixed(3), +b.pk.toFixed(3)]) });
})()"""
JS = JS.replace('setRate(RATE)', 'setRate(' + str(RATE) + ')')
print(c.eval_async(JS))
