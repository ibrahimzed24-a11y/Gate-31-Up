'use strict';
// Offline (deterministic) timing test of the real worklet code. Reports measured frame errors.
const out = document.getElementById('out');
function impulses(len, every, first) { const a = new Float32Array(len); for (let i = first; i < len; i += every) a[i] = 1; return a; }
function peaks(buf, thr = 0.5) { // local maxima above thr
  const r = []; for (let i = 1; i < buf.length - 1; i++) if (buf[i] > thr && buf[i] >= buf[i - 1] && buf[i] > buf[i + 1]) r.push(i); return r;
}
async function render(outRate, srcRate, seconds, setup) {
  const ctx = new OfflineAudioContext(2, Math.ceil(outRate * seconds), outRate);
  const d = new G31Deck(ctx); await d.init('engine/deck-worklet.js'); setup(d); await d.sync();
  const t0 = performance.now(); const buf = await ctx.startRendering(); const ms = performance.now() - t0;
  return { data: buf.getChannelData(0), ms };
}
(async () => {
  const res = []; let worst = 0;
  // Test A: scheduled cue jump lands on the exact output frame, for several output rates and speeds.
  for (const outRate of [44100, 48000, 96000]) for (const speed of [1, 0.94, 1.06]) {
    const srcRate = 44100, cuePos = 100000, frame = 20011;
    const src = new Float32Array(300000); src[cuePos] = 1; // click exactly at cue sample
    const { data } = await render(outRate, srcRate, 1.0, (d) => { d.load(src, srcRate); d.play(speed, 0); d.scheduleCueAtFrame(frame, { samplePosition: cuePos }, outRate); });
    const p = peaks(data); // the click is at jump frame
    const err = p.length ? p[0] - frame : null; if (err !== null) worst = Math.max(worst, Math.abs(err));
    res.push(`cue jump out=${outRate} srcRate=${srcRate} speed=${speed}: expected frame ${frame}, got ${p[0]}, error ${err} frames`);
  }
  // Test B: tempo drift. Click every 1 s of source; at speed s, click k arrives at k*srcRate/s*outRate/srcRate = k*outRate/s.
  for (const speed of [0.94, 1.0, 1.06]) {
    const outRate = 48000, srcRate = 44100;
    const src = impulses(srcRate * 4, srcRate, srcRate);
    const { data } = await render(outRate, srcRate, 3.5, (d) => { d.load(src, srcRate); d.play(speed, 0); });
    const p = peaks(data, 0.3); const errs = p.map((f, i) => f - Math.round((i + 1) * outRate / speed));
    const mx = Math.max(...errs.map(Math.abs)); worst = Math.max(worst, mx);
    res.push(`tempo speed=${speed}: ${p.length} clicks, max frame error ${mx} (${(mx / outRate * 1000).toFixed(3)} ms)`);
  }
  // Test C: process() cost (offline render speed, informational only; not a real-time measurement)
  const big = new Float32Array(44100 * 60);
  const { ms } = await render(48000, 44100, 60, (d) => { d.load(big, 44100); d.play(1, 0); });
  res.push(`render 60 s audio in ${ms.toFixed(0)} ms offline (${(60000 / ms).toFixed(0)}x realtime, informational only)`);
  res.push(`WORST frame error: ${worst}`);
  out.textContent = res.join('\n');
  document.title = 'done';
})().catch((e) => { out.textContent = 'ERROR ' + (e && e.stack || e); document.title = 'done'; });
