import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { convertSamples, latencyView, type LatencySnapshot } from '../../src/components/panels/model';
import { convertLoop } from '../../src/engine/loops/loop';

// Parity harness for the duplicate-engine seam. The native shell (native/src/engine) and the TypeScript
// engine are separate implementations of the same rules; these cases run the native module's own code and
// require the TypeScript side to return the same numbers. It does not make one engine ship - it stops the
// two drifting while both exist, which is the exit criterion ROADMAP.md asks for.
const req = createRequire(import.meta.url);
// @ts-ignore - plain CommonJS module with no type declarations
const nativeCues = req('../../native/src/engine/cues.js');
// @ts-ignore
const nativeLatency = req('../../native/src/engine/latency.js');

describe('parity: sample conversion matches native/src/engine/cues.js', () => {
    it('rounds half up on the same exact integer maths across rates and positions', () => {
        const rates = [22050, 32000, 44100, 48000, 88200, 96000];
        const positions = [0, 1, 2, 3, 5, 12345, 44100, 48000, 1234567, 99999999];
        let checked = 0;
        for (const from of rates) for (const to of rates) for (const p of positions) {
            expect(convertSamples(p, from, to), `${p} @${from} -> ${to}`).toBe(nativeCues.convertSamples(p, from, to));
            checked++;
        }
        expect(checked).toBe(rates.length * rates.length * positions.length);
    });
    it('agrees on the exact half case (1 @2 Hz -> 1 Hz is 0.5, rounds up to 1)', () => {
        expect(convertSamples(1, 2, 1)).toBe(1);
        expect(nativeCues.convertSamples(1, 2, 1)).toBe(1);
        expect(convertSamples(3, 2, 1)).toBe(2);
        expect(nativeCues.convertSamples(3, 2, 1)).toBe(2);
    });
    it('loop endpoints convert with the same rule as a cue position', () => {
        const loop = { loopId: 'l1', startSample: 220501, endSample: 661503, sampleRate: 44100, beats: 16, origin: 'user' as const };
        const to = 48000, got = convertLoop(loop as never, to);
        expect(got.startSample).toBe(nativeCues.convertSamples(loop.startSample, loop.sampleRate, to));
        expect(got.endSample).toBe(nativeCues.convertSamples(loop.endSample, loop.sampleRate, to));
    });
});

describe('parity: latency compensation matches native/src/engine/latency.js', () => {
    const snap = (o: Partial<LatencySnapshot>): LatencySnapshot => ({ deviceId: 'dev', deviceLabel: null, sampleRate: 48000, bufferFrames: 128, deviceReportedMs: 0, processingMs: 0, measuredEndToEndMs: null, userOffsetMs: 0, underruns: null, overruns: null, loadPct: null, ...o });
    it('adds the user offset to the estimate, and a measured value replaces the estimate', () => {
        const cases: LatencySnapshot[] = [snap({}), snap({ deviceReportedMs: 21.3, processingMs: 8.5 }), snap({ deviceReportedMs: 21.3, processingMs: 8.5, userOffsetMs: -12 }), snap({ deviceReportedMs: 21.3, processingMs: 8.5, measuredEndToEndMs: 40, userOffsetMs: 5 })];
        for (const c of cases) {
            const m = new nativeLatency.LatencyModel();
            m.setDeviceReported(c.deviceReportedMs / 1000, 0, c.bufferFrames ?? 0, c.sampleRate);
            m.setProcessing(c.processingMs);
            if (c.measuredEndToEndMs !== null) m.setMeasured(c.measuredEndToEndMs);
            m.setUserOffset(c.userOffsetMs);
            const v = latencyView(c);
            expect(v.compensationMs).toBeCloseTo(m.compensationMs(), 9);
            expect(v.status).toBe(m.status());
        }
    });
    it('a device change drops the measured value in the native model; the browser snapshot has no measured value to drop', () => {
        const m = new nativeLatency.LatencyModel();
        m.setMeasured(40);
        expect(m.deviceChanged('other')).toBe(true);
        expect(m.compensationMs()).toBe(0);
    });
});
