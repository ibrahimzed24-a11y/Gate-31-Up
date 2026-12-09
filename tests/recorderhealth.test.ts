import { describe, it, expect, vi, afterEach } from 'vitest';
import { Engine } from '../src/engine/engine';

// shell: only the fields setupRecorder touches (no AudioContext, no DOM)
function shell(shifterOk: boolean) {
    const e = Object.create(Engine.prototype) as any;
    e.recNode = null; e.recError = ''; e.recording = false; e.recChunks = []; e.shifterOk = shifterOk;
    e.ctx = { audioWorklet: {} }; e.post = { connect: () => {} };
    return e;
}

afterEach(() => vi.unstubAllGlobals());

describe('recorder health is separate from the shifter', () => {
    it('builds the recorder even when the shifter did not load, and says nothing', () => {
        vi.stubGlobal('AudioWorkletNode', class { port = { onmessage: null, postMessage: () => {} }; });
        const e = shell(false);
        e.setupRecorder();
        expect(e.recNode).not.toBeNull();
        expect(e.recUnavailable()).toBe('');
    });

    it('reports a worklet that did not load instead of leaving REC dead and blaming the browser', () => {
        vi.stubGlobal('AudioWorkletNode', class { constructor() { throw new Error('worklet missing'); } });
        const e = shell(true);
        e.setupRecorder();
        expect(e.recNode).toBeNull();
        const msg = e.recUnavailable();
        expect(msg).toMatch(/did not load/);
        expect(msg).toMatch(/unaffected/);
        expect(msg).not.toMatch(/not available in this browser/);
    });

    it('still names the browser when there is no AudioWorklet at all', () => {
        const e = shell(true);
        e.ctx = {};
        expect(e.recUnavailable()).toMatch(/not available in this browser/);
    });
});
