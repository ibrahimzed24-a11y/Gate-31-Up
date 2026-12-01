'use strict';
const TARGET_SR = 22050; // analyzer input: mono float32 @ 22050 Hz
const out = document.getElementById('out');

async function decodeMono(bytes) {
  const ctx = new AudioContext();
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const dec = await ctx.decodeAudioData(ab);
  await ctx.close();
  const frames = Math.ceil(dec.duration * TARGET_SR);
  const off = new OfflineAudioContext(1, frames, TARGET_SR); // downmix + resample
  const src = off.createBufferSource(); src.buffer = dec; src.connect(off.destination); src.start();
  const rendered = await off.startRendering();
  return { mono: rendered.getChannelData(0), srcRate: dec.sampleRate, channels: dec.numberOfChannels, duration: dec.duration };
}

function drawWave(mono) {
  const c = document.getElementById('wave'), g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height); g.fillStyle = '#4da3ff';
  const step = Math.floor(mono.length / c.width) || 1, mid = c.height / 2;
  for (let x = 0; x < c.width; x++) {
    let mn = 0, mx = 0;
    for (let i = x * step; i < (x + 1) * step && i < mono.length; i++) { const v = mono[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    g.fillRect(x, mid + mn * mid, 1, Math.max(1, (mx - mn) * mid));
  }
}

async function runAnalyzer(decoded, name) {
  const src = await window.g31.analyzerSource();
  if (!src) return 'Analyzer: NOT LINKED (vendor/analyzer.js missing). No analysis shown, nothing is simulated.';
  const mod = { exports: {} };
  new Function('module', 'exports', src)(mod, mod.exports);
  const a = mod.exports;
  if (typeof a.analyzeFile !== 'function' && typeof a.buildAnalysisObject !== 'function') return 'Analyzer bundle has no known entry point.';
  const t0 = performance.now();
  const o = a.analyzeFile ? await a.analyzeFile(decoded.mono, TARGET_SR, name) : null;
  if (!o) return 'Analyzer: analyzeFile(mono, sr) not provided by bundle yet; cannot analyse a raw file.';
  return a.generateAnalysisReport(o) + `\n(analysis ${(performance.now() - t0).toFixed(0)} ms)`;
}

async function load(file) {
  if (!file) return;
  out.textContent = 'Decoding ' + file.name + ' ...';
  try {
    const d = await decodeMono(file.bytes);
    drawWave(d.mono);
    let peak = 0, sq = 0; for (const v of d.mono) { const a = Math.abs(v); if (a > peak) peak = a; sq += v * v; }
    const rms = Math.sqrt(sq / d.mono.length);
    const head = [`File: ${file.name}`, `Decoded: ${d.channels} ch, ${d.srcRate} Hz source, ${d.duration.toFixed(2)} s`,
      `Analysis input: mono float32, ${d.mono.length} samples @ ${TARGET_SR} Hz`,
      `Peak ${peak.toFixed(3)}, RMS ${rms.toFixed(3)} (measured here)`, ''].join('\n');
    out.textContent = head + (await runAnalyzer(d, file.name)) + `\nBlocked network requests: ${await window.g31.blockedCount()}`;
  } catch (e) { out.textContent = 'Failed: ' + (e && e.message || e); }
}
document.getElementById('open').onclick = async () => load(await window.g31.openAudio());
window.__autoOpen = (p) => window.g31.openAudio(p).then(load);
