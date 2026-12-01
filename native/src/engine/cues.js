'use strict';
// Sample-accurate cue storage. Positions are integers on the decoded SOURCE timeline.
// Seconds are never the stored truth.
function makeCue({ cueId, type, samplePosition, sampleRate, beatPosition = null, barPosition = null, phrasePosition = null, channelRef = 0, confidence = null, meta = {} }) {
  if (!Number.isInteger(samplePosition) || samplePosition < 0) throw new RangeError('samplePosition must be a non-negative integer');
  if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new RangeError('sampleRate must be a positive integer');
  return Object.freeze({ cueId, type, samplePosition, sampleRate, beatPosition, barPosition, phrasePosition, channelRef, confidence, meta });
}
// Source sample position -> position at another rate. Exact rational math via BigInt, round half up.
function convertSamples(pos, fromRate, toRate) {
  const n = BigInt(pos) * BigInt(toRate), d = BigInt(fromRate);
  return Number((2n * n + d) / (2n * d));
}
// Position in the source timeline after playing at tempo ratio r (r = playback speed): cue's musical location is unchanged;
// only the wall-clock time at which it is reached changes. Returns output frames from playhead start (rate `outRate`).
function framesUntilCue(cue, playheadSourceSample, speed, outRate) {
  const srcDelta = cue.samplePosition - playheadSourceSample;
  return Math.round((srcDelta / cue.sampleRate) / speed * outRate);
}
module.exports = { makeCue, convertSamples, framesUntilCue };
