'use strict';
// Pure scheduling math for the Transition button. Everything is in audio-clock frames of the output context.
const { convertSamples } = require('../engine/cues');
const DB = (db) => Math.pow(10, db / 20);
/**
 * st: { frame, sr, pos:[a,b], speed:[a,b], playing:[a,b] } snapshot from the mixer worklet.
 * sch: MixSchedule from toSchedule(plan). deckRate: source rate of the decoded decks. minLeadSec: refuse if the window starts sooner.
 */
function buildTransition(st, sch, plan, deckRate, minLeadSec = 0.3) {
  if (Math.abs(sch.rateB - plan.sync.bpmA / plan.sync.bpmB) > 1e-6) return { ok: false, reason: `B tempo is folded (${plan.sync.foldedB}-time); the app does not run folded transitions yet` };
  if (!st.playing[0]) return { ok: false, reason: 'Deck A is not playing: start A first, the transition is timed against its playhead' };
  const conv = (s) => convertSamples(s, sch.sampleRate, deckRate);
  const startA = conv(sch.startSampleA), startB = conv(sch.startSampleB);
  const perFrame = st.speed[0] * deckRate / st.sr; // A source samples per output frame
  const until = (startA - st.pos[0]) / perFrame;
  if (until < minLeadSec * st.sr) {
    return { ok: false, reason: `Deck A is already ${((st.pos[0] - startA) / deckRate).toFixed(1)} s past the 64-bar window start (window starts at ${(startA / deckRate).toFixed(1)} s of A and needs 64 bars after it). Move A before ${(startA / deckRate - minLeadSec).toFixed(1)} s`, startSecA: startA / deckRate };
  }
  const F = st.frame + Math.ceil(until);
  const frameOf = (sampleA) => Math.round(F + (conv(sampleA) - startA) / perFrame);
  const lanes = { A: { low: [[], []], mid: [[], []], high: [[], []], gain: [[], []] }, B: { low: [[], []], mid: [[], []], high: [[], []], gain: [[], []] } };
  for (const p of sch.points) {
    const f = frameOf(p.sampleA);
    for (const [k, eq, g] of [['A', p.state.eqA, p.state.gainA], ['B', p.state.eqB, p.state.gainB]]) {
      for (const band of ['low', 'mid', 'high']) { lanes[k][band][0].push(f); lanes[k][band][1].push(DB(eq[band])); }
      lanes[k].gain[0].push(f); lanes[k].gain[1].push(g);
    }
  }
  return { ok: true, startFrame: F, endFrame: frameOf(sch.startSampleA + sch.windowSamplesA), startSampleA: startA, startSampleB: conv(sch.startSampleB), rateB: sch.rateB, bpmA: plan.sync.bpmA, bpmB: plan.sync.bpmB, lanes, secondsUntil: until / st.sr };
}
module.exports = { buildTransition };
