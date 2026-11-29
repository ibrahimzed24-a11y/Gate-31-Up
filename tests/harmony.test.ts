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
