// R28 harmonic fit. SYNTHETIC audio: chords made of sine tones. Null/control first: a track against itself, then a known transposition must be recovered.
import { describe, it, expect } from 'vitest';
import { chroma, harmonicFit } from '../src/engine/harmony';
const SR = 22050;
const chord = (rootHz: number, ratios: number[], secs = 20): AudioBuffer => { const x = new Float32Array(SR * secs); for (const r of ratios) for (let h = 1; h <= 3; h++) { const f = rootHz * r * h; for (let i = 0; i < x.length; i++) x[i] += Math.sin(2 * Math.PI * f * i / SR) / (h * ratios.length); } return { sampleRate: SR, length: x.length, duration: secs, numberOfChannels: 1, getChannelData: () => x } as unknown as AudioBuffer; };
const Am = [1, 1.18921, 1.49831], semi = (n: number) => Math.pow(2, n / 12);
describe('harmonicFit', () => {
    const base = chroma(chord(220, Am), 0, 20);
    it('control: a track against itself fits as it is', () => { const h = harmonicFit(base, base); expect(h.verdict).toBe('SURE'); expect(h.bestShiftSemitones).toBe(0); });
    it('B two semitones too high is found: shift down 2', () => { const h = harmonicFit(base, chroma(chord(220 * semi(2), Am), 0, 20)); expect(h.bestShiftSemitones).toBeCloseTo(-2, 1); expect(h.verdict).not.toBe('SURE'); });
    it('B one semitone too low is found: shift up 1', () => { const h = harmonicFit(base, chroma(chord(220 * semi(-1), Am), 0, 20)); expect(h.bestShiftSemitones).toBeCloseTo(1, 1); });
    it('null: unrelated noise gives NOT SURE or no strong fit', () => { let r = 7; const x = new Float32Array(SR * 20); for (let i = 0; i < x.length; i++) { r = (r * 1103515245 + 12345) & 0x7fffffff; x[i] = r / 0x7fffffff - 0.5; } const n = { sampleRate: SR, length: x.length, duration: 20, numberOfChannels: 1, getChannelData: () => x } as unknown as AudioBuffer; expect(harmonicFit(base, chroma(n, 0, 20)).verdict).not.toBe('SURE'); });
});

import { harmonicTimeline, judgeTimeline } from '../src/engine/harmony';
describe('harmonicTimeline (time-resolved)', () => {
    const half = (r1: number, r2: number): AudioBuffer => { const a = chord(220 * r1, Am, 20), b = chord(220 * r2, Am, 20), x = new Float32Array(SR * 40); x.set(a.getChannelData(0), 0); x.set(b.getChannelData(0), SR * 20); return { sampleRate: SR, length: x.length, duration: 40, numberOfChannels: 1, getChannelData: () => x } as unknown as AudioBuffer; };
    const win = (k: number, n: number): [number, number, number, number] => [k * 40 / n, (k + 1) * 40 / n, k * 40 / n, (k + 1) * 40 / n];
    it('control: same harmony all the way is SURE', () => { const A = half(1, 1); expect(harmonicTimeline(A, A, win).verdict).toBe('SURE'); });
    it('B moves away in the second half: CHECK and the bad part is named', () => { const A = half(1, 1), B = half(1, semi(3)), t = harmonicTimeline(A, B, win); expect(t.verdict).toBe('CHECK'); expect(t.badSegments.length).toBeGreaterThan(0); expect(Math.min(...t.badSegments)).toBeGreaterThanOrEqual(3); });
    it('B two semitones high all the way: one whole shift is proposed', () => { const A = half(1, 1), B = half(semi(2), semi(2)), t = harmonicTimeline(A, B, win); expect(t.shiftSemitones).toBe(-2); });
    it('judge: a pair-3 shaped timeline (fits, fits, ... collapses at the end) is CHECK', () => {
        const ok = { fitNow: 0.7, bestShiftSemitones: 0, bestFit: 0.7 }, bad = { fitNow: 0.1, bestShiftSemitones: -1, bestFit: 0.4 };
        expect(judgeTimeline([ok, ok, ok, ok, ok, ok, bad, bad]).verdict).toBe('CHECK');
    });
});
