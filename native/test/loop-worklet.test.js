'use strict';
// Runs the SHIPPED deck-worklet.js in Node with stubbed AudioWorklet globals (offline render, no Electron, no audio device).
// All signals are SYNTHETIC. This proves the arithmetic of the worklet; it does not prove the Electron AudioWorklet runs it or how it sounds.
const assert = require('assert'), fs = require('fs'), vm = require('vm'), path = require('path');
const code = fs.readFileSync(path.join(__dirname, '../src/engine/deck-worklet.js'), 'utf8');
const SR = 48000; let n = 0; const t = (name, f) => { f(); n++; console.log('ok', name); };
function makeDeck(src, srcRate = SR, outRate = SR) {
  let Proc; const g = { AudioWorkletProcessor: class { constructor() { this.port = { postMessage() {}, onmessage: null }; } }, registerProcessor: (_n, c) => { Proc = c; }, sampleRate: outRate, currentFrame: 0, Float32Array, Float64Array, Math, Number, console };
  vm.runInNewContext(code, g); const d = new Proc(); d.onMsg({ type: 'load', data: src, srcRate }); return { d, g };
}
function render(deck, frames, block = 128) { const o = new Float32Array(frames), ch = [new Float32Array(block), new Float32Array(block)]; for (let i = 0; i < frames; i += block) { const m = Math.min(block, frames - i); deck.g.currentFrame = i; deck.d.process([], [ch]); o.set(ch[0].subarray(0, m), i); } return o; }
function synth(len) { const x = new Float32Array(len); for (let i = 0; i < len; i++) { const tt = i / SR, k = (i % 24000) / SR; x[i] = 0.3 * Math.sin(2 * Math.PI * 55 * tt) + 0.2 * Math.sin(2 * Math.PI * 440 * tt) + 0.15 * Math.sin(2 * Math.PI * 660.7 * tt) + 0.5 * Math.sin(2 * Math.PI * (50 + 80 * Math.exp(-k * 40)) * k) * Math.exp(-k * 12); } return x; }
const src = synth(SR * 20);
const lerp = (s, p) => { const i = Math.floor(p), f = p - i; return s[i] * (1 - f) + s[i + 1] * f; };
// independent reference: closed-form position, no state machine
function reference(s, start, end, x, p0, speed, frames, shape) {
  const len = end - start, h = x >> 1, o = new Float32Array(frames), base = start + h;
  for (let i = 0; i < frames; i++) {
    let p = p0 + i * speed; if (p >= end + h) p = base + (((p - base) % len) + len) % len;
    let v = lerp(s, p);
    if (h > 0 && p >= end - h) { const u = (p - (end - h)) / x, gi = shape === 'linear' ? u : Math.sin(u * Math.PI / 2), go = shape === 'linear' ? 1 - u : Math.cos(u * Math.PI / 2); v = go * v + gi * lerp(s, p - len); }
    o[i] = v;
  }
  return o;
}
function ratio(x, centres, half = 8) { const d = new Float32Array(x.length - 1); for (let i = 1; i < x.length; i++) d[i - 1] = Math.abs(x[i] - x[i - 1]); const s = Float32Array.from(d).sort(), p99 = s[Math.floor(s.length * 0.99)]; let w = 0; for (const c of centres) for (let i = Math.max(0, c - half); i < Math.min(d.length, c + half); i++) w = Math.max(w, d[i]); return w / p99; }
const L = { start: 50137, end: 50137 + 41113 };
for (const shape of ['linear', 'equalpower']) for (const speed of [1, 0.9731, 1.0345]) t(`worklet == closed-form reference (${shape}, speed ${speed}), max abs diff < 1e-4`, () => {
  const { d, g } = makeDeck(src); d.onMsg({ type: 'play', speed, pos: L.start }); d.onMsg({ type: 'loop', start: L.start, end: L.end, xfade: 64, shape });
  const N = 300000, out = render({ d, g }, N), ref = reference(src, L.start, L.end, 64, L.start, speed, N, shape);
  let m = 0; for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(out[i] - ref[i])); console.log(`   max diff ${m.toExponential(2)}`); assert.ok(m < 1e-4, 'diff ' + m); assert.ok(d.loopWraps >= 5);
});
t('click at the wrap: hard wrap vs 64-sample fade (ratio of worst step to p99 step; 1 = as smooth as the music)', () => {
  const res = {}; for (const x of [0, 64]) { const { d, g } = makeDeck(src); d.onMsg({ type: 'play', speed: 1, pos: L.start }); d.onMsg({ type: 'loop', start: L.start, end: L.end, xfade: x });
    const N = 300000, out = render({ d, g }, N), c = []; for (let k = 1; k * 41113 + 64 < N; k++) c.push(k * 41113 - 41113 + (L.end + (x >> 1) - L.start)); res[x] = ratio(out, c); }
  console.log(`   hard ${res[0].toFixed(2)}x  fade64 ${res[64].toFixed(2)}x`); assert.ok(res[0] > 2); assert.ok(res[64] < 1.0);
});
t('loop keeps its exact length: output repeats with period = loop length (speed 1, hard wrap region excluded)', () => {
  const { d, g } = makeDeck(src); d.onMsg({ type: 'play', speed: 1, pos: L.start }); d.onMsg({ type: 'loop', start: L.start, end: L.end, xfade: 64 }); const o = render({ d, g }, 41113 * 3 + 10);
  let m = 0; for (let i = 100; i < 41113 - 100; i++) m = Math.max(m, Math.abs(o[i] - o[i + 41113]), Math.abs(o[i] - o[i + 2 * 41113])); assert.ok(m < 1e-6, 'period error ' + m);
});
t('loop off: playback continues linearly; with slip, jumps to where the track would be', () => {
  let { d, g } = makeDeck(src); d.onMsg({ type: 'play', speed: 1, pos: L.start }); d.onMsg({ type: 'loop', start: L.start, end: L.end, xfade: 64, slip: true }); render({ d, g }, 99968); d.onMsg({ type: 'loopoff' });
  assert.ok(Math.abs(d.pos - (L.start + 99968)) < 1e-6, 'slip pos ' + d.pos); ({ d, g } = makeDeck(src)); d.onMsg({ type: 'play', speed: 1, pos: L.start }); d.onMsg({ type: 'loop', start: L.start, end: L.end, xfade: 64 }); render({ d, g }, 99968); const p = d.pos; d.onMsg({ type: 'loopoff' }); assert.strictEqual(d.pos, p);
});
t('reloop jumps to loop start and resumes looping', () => { const { d, g } = makeDeck(src); d.onMsg({ type: 'play', speed: 1, pos: L.start }); d.onMsg({ type: 'loop', start: L.start, end: L.end }); render({ d, g }, 1000); d.onMsg({ type: 'loopoff' }); d.onMsg({ type: 'reloop' }); assert.strictEqual(d.pos, L.start); assert.strictEqual(d.loopOn, true); });
t('invalid loops are rejected and counted, never half-applied', () => {
  const { d } = makeDeck(src); for (const m of [{ start: 1.5, end: 5000 }, { start: -1, end: 5000 }, { start: 100, end: 105 }, { start: 100, end: src.length + 1 }]) { d.onMsg({ type: 'loop', ...m }); assert.strictEqual(d.loopOn, false); } assert.strictEqual(d.loopRejected, 4);
});
t('fade shrinks at track edges and reports it', () => { const { d } = makeDeck(src); d.onMsg({ type: 'loop', start: 10, end: 5000, xfade: 64 }); assert.strictEqual(d.xfadeUsed, 20); d.onMsg({ type: 'loop', start: 0, end: 5000 }); assert.strictEqual(d.xfadeUsed, 0); d.onMsg({ type: 'loop', start: 1000, end: src.length - 4, xfade: 64 }); assert.strictEqual(d.xfadeUsed, 8); });
t('cue schedule inside a loop still fires on the exact frame, loop stays active', () => {
  const { d, g } = makeDeck(src); d.onMsg({ type: 'play', speed: 1, pos: L.start }); d.onMsg({ type: 'loop', start: L.start, end: L.end }); d.onMsg({ type: 'schedule', frame: 5000, pos: L.start + 20000 }); render({ d, g }, 6016);
  assert.strictEqual(d.logFrame[0], 5000); assert.strictEqual(d.nLog, 1); assert.ok(d.loopOn); assert.ok(Math.abs(d.pos - (L.start + 20000 + 1016)) < 1e-6);
});
t('process() is allocation-free: no new/array literals/closures/postMessage in its source', () => {
  const body = code.slice(code.indexOf('  process(_in, outputs)'), code.indexOf("registerProcessor")); assert.ok(body.length > 200);
  for (const bad of [/\bnew\b/, /\[\s*[^\]\s][^\]]*,[^\]]*\]\s*(;|\))/, /=>/, /function\s*\(/, /postMessage/, /\.map\(|\.slice\(|\.concat\(|Array\./, /`/]) assert.ok(!bad.test(body), 'process() matches ' + bad);
});
t('process() heap growth over 2e5 blocks with an active loop and fade (needs --expose-gc to be exact)', () => {
  const { d, g } = makeDeck(src); d.onMsg({ type: 'play', speed: 1.0007, pos: L.start }); d.onMsg({ type: 'loop', start: L.start, end: L.end, xfade: 64, shape: 'equalpower' }); const ch = [new Float32Array(128), new Float32Array(128)];
  for (let i = 0; i < 5000; i++) { g.currentFrame = i * 128; d.process([], [ch]); } if (global.gc) global.gc(); const h0 = process.memoryUsage().heapUsed, t0 = process.hrtime.bigint();
  for (let i = 0; i < 2e5; i++) { g.currentFrame = i * 128; d.process([], [ch]); } const us = Number(process.hrtime.bigint() - t0) / 1e3 / 2e5; if (global.gc) global.gc(); const dh = process.memoryUsage().heapUsed - h0;
  console.log(`   heap delta ${dh} bytes over 2e5 blocks; ${us.toFixed(2)} us per 128-frame block (budget 2667 us at 48k)`); if (global.gc) assert.ok(dh < 200000, 'heap grew ' + dh); assert.ok(us < 500);
});
console.log(n + ' loop-worklet tests passed');
