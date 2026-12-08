import { describe, it, expect } from 'vitest';
import { analyseChannels, handleAnalysis } from './analyzecore';

/** SYNTHETIC stereo track: kick on every beat, off-beat hat, a bass note per bar. */
function synth(bpm: number, secs: number, sr = 22050): Float32Array[] {
    const n = Math.floor(sr * secs), L = new Float32Array(n), R = new Float32Array(n), beat = 60 / bpm;
    for (let b = 0; b * beat < secs; b++) {
        const s0 = Math.floor(b * beat * sr);
        for (let i = 0; i < 0.1 * sr && s0 + i < n; i++) { const t = i / sr, v = Math.sin(2 * Math.PI * (50 + 100 * Math.exp(-t * 30)) * t) * Math.exp(-t * 18) * 0.9; L[s0 + i] += v; R[s0 + i] += v; }
        const h0 = Math.floor((b + 0.5) * beat * sr);
        for (let i = 0; i < 0.02 * sr && h0 + i < n; i++) { const v = (((i * 7919) % 101) / 50 - 1) * 0.2 * (1 - i / (0.02 * sr)); L[h0 + i] += v; R[h0 + i] += v * 0.9; }
    }
    return [L, R];
}
const clone = (chs: Float32Array[]) => chs.map((c) => c.slice());
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.from(a as ArrayLike<number>).every((v, i) => v === (b as ArrayLike<number>)[i]);

describe('analysis in a Worker equals the main-thread result (SYNTHETIC, 40 s, 128 BPM)', () => {
    const chs = synth(128, 40), sr = 22050, dur = 40;
    const direct = analyseChannels(clone(chs), sr, dur);
    const viaWorker = handleAnalysis({ id: 7, chs: clone(chs), sr, dur }) as { id: number } & typeof direct;
    it('tempo, key, genre, peaks and bands are identical', () => {
        expect(viaWorker.id).toBe(7);
        expect(viaWorker.b).toEqual(direct.b); expect(viaWorker.k).toEqual(direct.k); expect(viaWorker.genre).toEqual(direct.genre);
        expect(same(viaWorker.hi, direct.hi)).toBe(true);
        for (const band of ['low', 'mid', 'high'] as const) expect(same(viaWorker.bands[band], direct.bands[band])).toBe(true);
    });
    it('detects the synthetic tempo (sanity)', () => { expect(Math.abs(direct.b.bpm - 128)).toBeLessThan(1.5); });
    it('control: a 100 BPM track gives a different result', () => {
        const other = analyseChannels(synth(100, 40), sr, dur);
        expect(Math.abs(other.b.bpm - direct.b.bpm)).toBeGreaterThan(10);
    });
    it('does not modify its input and reports errors instead of throwing', () => {
        const input = clone(chs), copy = clone(chs); handleAnalysis({ id: 1, chs: input, sr, dur });
        expect(same(input[0], copy[0])).toBe(true);
        expect(handleAnalysis({ id: 2, chs: [] as unknown as Float32Array[], sr, dur }).error).toBeTruthy();
    });
});

describe('key and genre come from the measured models, in the shape the app already reads', () => {
    const sr = 22050;
    it('kick-and-hat only: no key, no genre, never a guess', () => {
        const r = analyseChannels(synth(128, 20), sr, 20);
        expect(r.k.key).toBe('?'); expect(r.k.camelot).toBe('?'); expect(r.k.confidence).toBe(0); expect(r.k.verdict).toBe('no key');
        expect(r.genre).toBeNull();
    });
    it('a tonal chord bed over the same beat gets a key with a Camelot code', () => {
        const chs = synth(120, 20), n = chs[0].length;
        for (let i = 0; i < n; i++) { const t = i / sr; chs[0][i] += 0.12 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 261.63 * t) + Math.sin(2 * Math.PI * 329.63 * t)); }
        const r = analyseChannels(chs, sr, 20);
        expect(r.k.key).not.toBe('?'); expect(r.k.camelot).toMatch(/^\d{1,2}[AB]$/); expect(r.k.confidence).toBeGreaterThan(0); expect(r.k.modelVersion).toBe('key-v1');
    });
});
