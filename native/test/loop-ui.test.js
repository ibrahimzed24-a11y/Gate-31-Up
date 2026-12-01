'use strict';
// Controller logic against a fake deck and the REAL bundled loops code (vendor/g31-loops-library.js). SYNTHETIC beat map.
const assert = require('assert'), path = require('path');
const { loops } = require('../vendor/g31-loops-library.js'), { createLoopController, bindLoopUI } = require('../src/loop-ui.js');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok', name); };
const SR = 48000, dur = SR * 100, map = new loops.BeatMap(Array.from({ length: 300 }, (_, i) => i * 24000), SR);
function rig(mapOn = true) {
  const sent = []; let ph = 0, last = null;
  const deck = { setLoop: (l, o) => sent.push({ type: 'loop', start: l.startSample, end: l.endSample, xfade: o.xfade, shape: o.shape, slip: o.slip, rate: l.sampleRate }), loopOff: () => sent.push({ type: 'loopoff' }), reloop: () => sent.push({ type: 'reloop' }) };
  const c = createLoopController({ loops, deck, getPlayheadSample: () => ph, getBeatMap: () => mapOn ? map : null, durationSamples: dur, sampleRate: SR, onState: (s) => { last = s; } });
  return { c, sent, at: (p) => { ph = p; }, last: () => last };
}
t('beat:4 at playhead 100000 snaps to beat 4 (96000) and sends a 96000-sample loop', () => { const r = rig(); r.at(100000); assert.strictEqual(r.c.run('beat:4'), true); assert.deepStrictEqual(r.sent[0], { type: 'loop', start: 96000, end: 192000, xfade: 64, shape: 'linear', slip: false, rate: SR }); });
t('half, double, move keep to the grid', () => { const r = rig(); r.at(96000); r.c.run('beat:4'); r.c.run('half'); assert.strictEqual(r.sent[1].end, 144000); r.c.run('double'); assert.strictEqual(r.sent[2].end, 192000); r.c.run('move:1'); assert.strictEqual(r.sent[3].start, 192000); r.c.run('move:-1'); assert.strictEqual(r.sent[4].start, 96000); });
t('manual in/out snap to beats; out before in is an error shown, not thrown', () => {
  const r = rig(); r.at(25000); r.c.run('in'); r.at(97000); assert.strictEqual(r.c.run('out'), true); assert.deepStrictEqual([r.sent[0].start, r.sent[0].end], [24000, 96000]);
  const q = rig(); q.at(50000); assert.strictEqual(q.c.run('out'), false); assert.match(q.last().error, /loop-in first/); q.c.run('in'); q.at(40000); assert.strictEqual(q.c.run('out'), false); assert.ok(q.last().error); assert.strictEqual(q.sent.length, 0);
});
t('no beat grid: beat loops refused with a plain message, manual loops still work', () => { const r = rig(false); r.at(1000); assert.strictEqual(r.c.run('beat:4'), false); assert.match(r.last().error, /No beat grid/); r.c.run('in'); r.at(30000); assert.strictEqual(r.c.run('out'), true); assert.deepStrictEqual([r.sent[0].start, r.sent[0].end], [1000, 30000]); });
t('exit, reloop, slip toggle resends the loop with slip on', () => {
  const r = rig(); r.at(96000); r.c.run('beat:2'); r.c.run('exit'); assert.deepStrictEqual(r.sent[1], { type: 'loopoff' }); assert.strictEqual(r.c.state().active, false); r.c.run('reloop'); assert.deepStrictEqual(r.sent[2], { type: 'reloop' }); assert.strictEqual(r.c.state().active, true);
  r.c.run('slip'); assert.strictEqual(r.sent[3].slip, true); assert.strictEqual(r.c.state().slip, true);
  assert.strictEqual(rig().c.run('exit'), false); assert.strictEqual(rig().c.run('reloop'), false);
});
t('unknown actions and lengths are reported, never ignored', () => { const r = rig(); for (const a of ['beat:3', 'move:2', 'banana', 'beat']) { assert.strictEqual(r.c.run(a), false); assert.ok(r.last().error); } assert.strictEqual(r.sent.length, 0); });
t('every advertised button is a valid action', () => { const r = rig(); r.at(960000); r.c.run('in'); for (const b of r.c.BUTTONS) { r.at(b === 'out' ? 1008000 : 960000); const ok = r.c.run(b); assert.ok(ok !== undefined); assert.strictEqual(r.last().error, '', b + ' -> ' + r.last().error); } });
t('bindLoopUI wires data-loop elements and marks the active beat button', () => {
  const mk = (a) => { const cls = new Set(); return { getAttribute: () => a, addEventListener(_e, f) { this.f = f; }, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), has: (c) => cls.has(c) } }; };
  const els = ['beat:4', 'beat:8', 'exit'].map(mk), root = { querySelectorAll: (q) => (q === '[data-loop]' ? els : els.filter((e) => e.getAttribute().startsWith('beat:'))) };
  const r = rig(); const upd = bindLoopUI(root, r.c); r.at(96000); els[0].f(); upd(r.c.state()); assert.strictEqual(r.sent.length, 1); assert.ok(els[0].classList.has('on')); assert.ok(!els[1].classList.has('on'));
});
t('bundle: self-contained CommonJS, no require/network left, loads through new Function like vendor/analyzer.js', () => {
  const src = require('fs').readFileSync(path.join(__dirname, '../vendor/g31-loops-library.js'), 'utf8'); assert.strictEqual((src.match(/\brequire\(/g) || []).length, 0); assert.ok(!/fetch\(|XMLHttp|WebSocket|import\(/.test(src));
  const m = { exports: {} }; new Function('module', 'exports', src)(m, m.exports); assert.strictEqual(typeof m.exports.loops.LoopPlayer, 'function'); assert.strictEqual(typeof m.exports.library.Library, 'function');
});
t('bundled Library works: add track, cue + loop persist through JSON', () => {
  const { library: L } = require('../vendor/g31-loops-library.js'); const lib = new L.Library(); lib.add({ id: 'a', file: { path: '/a', name: 'a', sizeBytes: 1, mtimeMs: 1 }, audio: { sampleRate: SR, durationSamples: dur, channels: 2 } });
  lib.upsertCue('a', { cueId: 'c', type: 'drop', samplePosition: 4823040 % dur, sampleRate: SR, beatPosition: 1, barPosition: 1, phrasePosition: null, channelRef: 0, confidence: 1, meta: {} }); lib.saveLoop('a', loops.makeBeatLoop('l', map, 96000, 4));
  const back = L.Library.fromJSON(JSON.parse(JSON.stringify(lib.toJSON()))); assert.deepStrictEqual(back.get('a').cues, lib.get('a').cues); assert.strictEqual(back.get('a').loops[0].endSample, 192000);
});
console.log(n + ' loop-ui tests passed');
