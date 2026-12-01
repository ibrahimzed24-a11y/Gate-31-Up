// Latency compensation math. Pure: the shell feeds in what it can read or measure; this decides what to compensate and keeps the four kinds apart.
export interface LatencyInputs {
    sampleRate: number; bufferFrames: number;
    /** 1. what the OS/browser reports (outputLatency + baseLatency); null when the device does not say */
    deviceReportedMs: number | null;
    /** 2. our own estimate of processing delay inside the engine (look-ahead, resampler, filters) */
    processingMs: number;
    /** 3. measured end to end (loopback or tap test); null when not measured */
    measuredEndToEndMs: number | null;
    /** 4. user calibration offset, added on top */
    userOffsetMs: number;
}
export interface LatencyReport { bufferMs: number; deviceReportedMs: number | null; processingMs: number; measuredEndToEndMs: number | null; userOffsetMs: number; /** what the engine compensates */ effectiveMs: number; basis: 'measured' | 'device+processing' | 'buffer+processing'; calibration: 'measured' | 'estimated' }
export function latencyReport(i: LatencyInputs): LatencyReport {
    const bufferMs = (i.bufferFrames / i.sampleRate) * 1000;
    // the OS figure is never taken as the whole audible latency: processing is always added, and a measurement replaces both when present
    let base: number, basis: LatencyReport['basis'];
    if (i.measuredEndToEndMs != null) { base = i.measuredEndToEndMs; basis = 'measured'; }
    else if (i.deviceReportedMs != null) { base = i.deviceReportedMs + i.processingMs; basis = 'device+processing'; }
    else { base = bufferMs + i.processingMs; basis = 'buffer+processing'; }
    return { bufferMs, deviceReportedMs: i.deviceReportedMs, processingMs: i.processingMs, measuredEndToEndMs: i.measuredEndToEndMs, userOffsetMs: i.userOffsetMs, effectiveMs: base + i.userOffsetMs, basis, calibration: i.measuredEndToEndMs != null ? 'measured' : 'estimated' };
}
/** audio-clock time (s) at which to schedule an event so that it is HEARD at audibleTimeSec */
export const scheduleAt = (audibleTimeSec: number, r: LatencyReport) => audibleTimeSec - r.effectiveMs / 1000;
/** sample position to read for a cue that must be audible now: the source sample plus the latency in source samples at the given rate */
export const cueLeadSamples = (r: LatencyReport, sampleRate: number) => Math.round((r.effectiveMs / 1000) * sampleRate);
/** cross-deck alignment: two decks on different outputs/paths. Returns the delay (ms) to add to the deck with the lower latency so both are heard together. */
export function crossDeckDelayMs(a: LatencyReport, b: LatencyReport): { deck: 'A' | 'B' | null; delayMs: number } {
    const d = a.effectiveMs - b.effectiveMs; if (Math.abs(d) < 0.01) return { deck: null, delayMs: 0 };
    return d > 0 ? { deck: 'B', delayMs: d } : { deck: 'A', delayMs: -d };
}
/** a device change invalidates any measurement and the device figure: back to estimate until re-measured */
export function onDeviceChange(prev: LatencyInputs, next: { sampleRate: number; bufferFrames: number; deviceReportedMs: number | null }): LatencyInputs {
    return { ...prev, sampleRate: next.sampleRate, bufferFrames: next.bufferFrames, deviceReportedMs: next.deviceReportedMs, measuredEndToEndMs: null };
}
/** underrun detector over callback timestamps (s): a gap above 1.5 buffers between callbacks counts as an underrun. */
export class UnderrunCounter {
    underruns = 0; overruns = 0; private last: number | null = null;
    constructor(private bufferSec: number) {}
    callback(nowSec: number, processingSec: number): void {
        if (this.last != null && nowSec - this.last > this.bufferSec * 1.5) this.underruns++;
        if (processingSec > this.bufferSec) this.overruns++;
        this.last = nowSec;
    }
    /** load = processing time over buffer time of the last callback */
    static load(processingSec: number, bufferSec: number) { return processingSec / bufferSec; }
}
