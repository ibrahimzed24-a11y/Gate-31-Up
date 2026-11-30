import { describe, it, expect } from 'vitest';
import { buildTrack } from '../src/engine/studio';

// The Signalsmith worklet's schedule() drops every segment whose output time is still ahead of its clock, so a second call
// (the old loop-extension code) erased the start of a track that begins in the future: silent until the loop point (REAL tracks, click-to-play).
function fakeCtx() {
    const node = () => ({ connect() { /* */ }, disconnect() { /* */ }, gain: { value: 1 }, frequency: { value: 0 }, Q: { value: 0 }, type: '' });
    return { currentTime: 5, sampleRate: 48000, createGain: node, createBiquadFilter: node } as unknown as BaseAudioContext;
}
describe('stretch worklet scheduling', () => {
    it('schedules ONE segment, with the loop on it, for a looped track starting in the future', async () => {
        const calls: Record<string, unknown>[] = [];
        const st = { addBuffers: async () => undefined, dropBuffers: () => undefined, schedule: (o: Record<string, unknown>) => { calls.push(o); }, stop: () => undefined, connect: () => undefined, disconnect: () => undefined };
        const buf = { duration: 300, sampleRate: 48000, numberOfChannels: 2, length: 4, getChannelData: () => new Float32Array(4) } as unknown as AudioBuffer;
        const tr = { buf, meta: {}, semis: 0 } as never;
        const b = await buildTrack(fakeCtx(), tr, 1.05, 7, 100, 200, fakeCtx() as never, async () => st, { srcStart: 150, srcEnd: 180 }, false);
        b.stop();
        expect(calls.length).toBe(1);
        expect(calls[0]).toMatchObject({ active: true, output: 7, input: 100, loopStart: 150, loopEnd: 180 });
    });
});
