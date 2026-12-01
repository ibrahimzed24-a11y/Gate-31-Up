'use strict';
const assert = require('assert');
const { makeCue, convertSamples, framesUntilCue } = require('../src/engine/cues');
const { LatencyModel } = require('../src/engine/latency');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok', name); };
const cue = makeCue({ cueId: 'cue_drop_01', type: 'drop', samplePosition: 4823040, sampleRate: 48000, beatPosition: 256, barPosition: 65 });
t('cue rejects float/negative positions', () => { assert.throws(() => makeCue({ cueId: 'x', type: 'a', samplePosition: 1.5, sampleRate: 48000 })); assert.throws(() => makeCue({ cueId: 'x', type: 'a', samplePosition: -1, sampleRate: 48000 })); });
t('cue is immutable', () => { assert.throws(() => { 'use strict'; cue.samplePosition = 1; }); });
// Musical location preserved across rates: round trip 48k -> 44.1k -> 48k within 1 sample at 44.1k scale; seconds equal within half sample.
for (const r of [22050, 44100, 88200, 96000]) t(`resample ${r}: time preserved within 0.5 sample`, () => {
  const p = convertSamples(cue.samplePosition, 48000, r);
  const errSec = Math.abs(p / r - cue.samplePosition / 48000);
  assert.ok(errSec <= 0.5 / r + 1e-12, `err ${errSec}`);
});
t('resample 48k->96k->48k is exact', () => assert.strictEqual(convertSamples(convertSamples(4823040, 48000, 96000), 96000, 48000), 4823040));
t('integer exactness: 48000->44100 of 4823040', () => assert.strictEqual(convertSamples(4823040, 48000, 44100), 4431168)); // 4823040/480*441
for (const sr of [44100, 48000, 96000]) for (const sp of [1, 0.94, 1.06]) t(`cue frames at out ${sr} speed ${sp}`, () => {
  const f = framesUntilCue(cue, 0, sp, sr);
  const expect = Math.round(4823040 / 48000 / sp * sr);
  assert.strictEqual(f, expect);
  // tempo change shifts time-to-cue, not musical position: source position stays the same integer
  assert.strictEqual(cue.samplePosition, 4823040);
});
t('latency: kinds kept separate, measured replaces estimate', () => {
  const m = new LatencyModel(); m.setDeviceReported(0.01, 0.02, 512, 48000); m.setProcessing(3);
  assert.ok(Math.abs(m.compensationMs() - 33) < 1e-9); assert.match(m.status(), /estimated/);
  m.setMeasured(41); m.setUserOffset(-2); assert.strictEqual(m.compensationMs(), 39); assert.match(m.status(), /measured/);
});
t('latency: device change resets calibration', () => { const m = new LatencyModel(); m.deviceChanged('a'); m.setMeasured(40); assert.strictEqual(m.deviceChanged('b'), true); assert.strictEqual(m.measuredEndToEndMs, null); assert.strictEqual(m.deviceChanged('b'), false); });
t('latency: underrun detection', () => { assert.ok(LatencyModel.detectUnderrun(128, 100)); assert.ok(!LatencyModel.detectUnderrun(128, 128)); });
console.log(n + ' passed');
