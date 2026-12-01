'use strict';
// Keeps the four latency kinds separate, as the spec requires. Total = sum; never assume device-reported is complete.
class LatencyModel {
  constructor() { this.deviceReportedMs = 0; this.processingMs = 0; this.measuredEndToEndMs = null; this.userOffsetMs = 0; this.underruns = 0; this.deviceId = null; }
  setDeviceReported(baseSec, outputSec, bufferFrames, sampleRate) {
    this.deviceReportedMs = ((baseSec || 0) + (outputSec || 0)) * 1000;
    this.bufferMs = bufferFrames && sampleRate ? bufferFrames / sampleRate * 1000 : 0;
  }
  setProcessing(ms) { this.processingMs = ms; }
  setMeasured(ms) { this.measuredEndToEndMs = ms; }
  setUserOffset(ms) { this.userOffsetMs = ms; }
  // Best estimate of audible output delay. Measured value, when present, replaces the estimate (it already includes the others).
  compensationMs() {
    const base = this.measuredEndToEndMs !== null ? this.measuredEndToEndMs : this.deviceReportedMs + this.processingMs;
    return base + this.userOffsetMs;
  }
  status() { return this.measuredEndToEndMs !== null ? 'calibrated (measured)' : 'estimated only (not calibrated)'; }
  // Device change: drop measured value, it no longer applies.
  deviceChanged(newId) { if (newId !== this.deviceId) { this.deviceId = newId; this.measuredEndToEndMs = null; return true; } return false; }
  // Underrun detection from callback timing: gap between expected and actual render quantum start.
  static detectUnderrun(expectedFrames, deliveredFrames) { return deliveredFrames < expectedFrames; }
  noteUnderrun() { this.underruns++; }
}
module.exports = { LatencyModel };
