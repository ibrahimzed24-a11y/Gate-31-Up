import { describe, expect, it } from 'vitest';
import { detectKey, parseKey, mirexScore, camelotOf } from './classify';

const SR = 44100;
function note(buf: Float32Array, midi: number, t0: number, dur: number, amp: number, sr = SR, cents = 0) {
    const f = 440 * 2 ** ((midi - 69 + cents / 100) / 12), n0 = Math.floor(t0 * sr), n1 = Math.min(buf.length, Math.floor((t0 + dur) * sr));
    for (let i = n0; i < n1; i++) { const t = (i - n0) / sr, env = Math.min(1, t * 20) * Math.min(1, (dur - t) * 20); let s = 0; for (let h = 1; h <= 6; h++) s += Math.sin(2 * Math.PI * f * h * (i / sr)) / h; buf[i] += amp * env * s; }
}
/** a small tonal piece: bass root + chord progression i-VI-III-VII (minor) or I-V-vi-IV (major), tonic pitch class `tonic` */
function piece(tonic: number, minor: boolean, sec = 40, sr = SR, cents = 0): Float32Array {
    const x = new Float32Array(sec * sr), prog = minor ? [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]] : [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]];
    const roots = minor ? [0, 8, 3, 10] : [0, 7, 9, 5];
    for (let bar = 0; bar < sec / 2; bar++) { const c = bar % 4; for (const iv of prog[c]) note(x, 60 + tonic + iv, bar * 2, 2, 0.12, sr, cents); note(x, 36 + tonic + roots[c] - (roots[c] > 6 ? 12 : 0), bar * 2, 2, 0.25, sr, cents); }
    return x;
}
describe('key parsing and scoring', () => {
    it('parses names and Camelot codes', () => { expect(parseKey('Db minor')).toEqual({ tonic: 1, mode: 'minor' }); expect(parseKey('F# major')).toEqual({ tonic: 6, mode: 'major' }); expect(parseKey('8A')).toEqual({ tonic: 9, mode: 'minor' }); expect(camelotOf(0, 'major')).toBe('8B'); });
    it('MIREX weights', () => {
        const ref = { tonic: 9, mode: 'minor' as const };
        expect(mirexScore({ tonic: 9, mode: 'minor' }, ref).score).toBe(1); expect(mirexScore({ tonic: 4, mode: 'minor' }, ref).score).toBe(0.5);
        expect(mirexScore({ tonic: 0, mode: 'major' }, ref).score).toBe(0.3); expect(mirexScore({ tonic: 9, mode: 'major' }, ref).score).toBe(0.2); expect(mirexScore({ tonic: 2, mode: 'major' }, ref).score).toBe(0);
    });
});
describe('keyless material gets no key and zero confidence', () => {
    it('pure 60 Hz sine kick train', () => {
        const x = new Float32Array(SR * 30); for (let b = 0; b < 60; b++) for (let i = 0; i < SR * 0.25; i++) x[Math.floor(b * 0.5 * SR) + i] = Math.sin((2 * Math.PI * 60 * i) / SR) * Math.exp(-i / (SR * 0.1));
        const r = detectKey(x, SR); expect(r.key).toBeNull(); expect(r.confidence).toBe(0); expect(r.verdict).toBe('no key');
    });
    it('silence', () => { const r = detectKey(new Float32Array(SR * 20), SR); expect(r.key).toBeNull(); expect(r.confidence).toBe(0); });
    it('white noise', () => { let s = 1; const x = new Float32Array(SR * 20); for (let i = 0; i < x.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; x[i] = (s / 2 ** 32 - 0.5) * 0.5; } const r = detectKey(x, SR); expect(r.confidence).toBeLessThan(0.4); });
    it('hi-hat style noise bursts', () => { let s = 7; const x = new Float32Array(SR * 20); for (let b = 0; b < 80; b++) for (let i = 0; i < SR * 0.03; i++) { s = (s * 1664525 + 1013904223) >>> 0; x[Math.floor(b * 0.25 * SR) + i] = (s / 2 ** 32 - 0.5) * Math.exp(-i / (SR * 0.01)); } const r = detectKey(x, SR); expect(r.confidence).toBeLessThan(0.4); });
});
describe('tonal synthetic pieces (SYNTHETIC audio: sanity only, not accuracy evidence)', () => {
    for (const [tonic, minor] of [[0, false], [9, true], [3, false], [6, true]] as const) it(`finds ${tonic} ${minor ? 'minor' : 'major'}`, () => {
        const r = detectKey(piece(tonic, minor), SR); expect(r.key).not.toBeNull();
        const s = mirexScore({ tonic: r.key!.tonic, mode: r.key!.mode }, { tonic, mode: minor ? 'minor' : 'major' }); expect(s.score).toBeGreaterThanOrEqual(0.3);
    });
    it('transposing up a semitone moves the answer up a semitone', () => { const a = detectKey(piece(2, true), SR).key!, b = detectKey(piece(3, true), SR).key!; expect((b.tonic - a.tonic + 12) % 12).toBe(1); expect(b.mode).toBe(a.mode); });
    it('same piece at 48 kHz gives the same key', () => { const a = detectKey(piece(7, true, 40, 44100), 44100).key!, b = detectKey(piece(7, true, 40, 48000), 48000).key!; expect(b.name).toBe(a.name); });
    it('a 30 cent detuned piece keeps its key and reports the tuning', () => { const a = detectKey(piece(2, true), SR).key!, b = detectKey(piece(2, true, 40, SR, 30), SR); expect(b.key!.name).toBe(a.name); expect(Math.abs(b.tuningCents - 30)).toBeLessThanOrEqual(20); });
});
