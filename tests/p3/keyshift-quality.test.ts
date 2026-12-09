import { describe, it, expect } from 'vitest';
import { renderProcessor, sine, pitchHz } from '../render/harness';

// P3 harmonic protection, measured on rendered audio: a key shift has to land on the note. This runs the shipped
// classic shifter (gate-shifter in SHIFTER_SRC) on a 440 Hz tone at every shift the set key can ask for and reads
// the fundamental back. Ten cents is the threshold: a semitone is 100 cents, and past about 10 cents two tracks
// sound out of tune against each other, which is exactly what harmonic mixing exists to avoid.
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
/** dominant frequency in a band, by a Hann-windowed DFT with parabolic interpolation: used to check the
 *  autocorrelation pitch detector before trusting it on a shifted tone */
function dftPeakHz(x: Float32Array, lo = 80, hi = 1400, sr = 48000): number {
    const n = x.length, w = new Float32Array(n);
    for (let i = 0; i < n; i++) w[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
    const mag = (f: number) => { let re = 0, im = 0; const k = (2 * Math.PI * f) / sr; for (let i = 0; i < n; i++) { re += w[i] * Math.cos(k * i); im -= w[i] * Math.sin(k * i); } return Math.hypot(re, im); };
    let best = lo, bestM = -1;
    for (let f = lo; f <= hi; f += 0.5) { const m = mag(f); if (m > bestM) { bestM = m; best = f; } }
    const a = mag(best - 0.5), b = mag(best), c = mag(best + 0.5);
    const d = (a - c) / (2 * (a - 2 * b + c) || 1);
    return best + 0.5 * d;
}
const SHIFTS = [-6, -5, -3, -2, -1, 1, 2, 3, 5, 6];

function sweep() {
    return SHIFTS.map((s) => {
        const p = Math.pow(2, s / 12);
        const out = renderProcessor('gate-shifter', [sine(440, 0.6, 0.5)], { p: new Float32Array([p]) });
        const seg = out[0].subarray(8192, 8192 + 8192);
        const auto = pitchHz(seg), dft = dftPeakHz(seg);
        return { s, hz: dft, auto, c: cents(dft, 440 * p) };
    });
}

describe('key shift accuracy, rendered through the shipped shifter', () => {
    it('documents the error it actually has at every set-key shift', () => {
        const rows = sweep();
        console.log('[KEYSHIFT] ' + rows.map((r) => `${r.s > 0 ? '+' : ''}${r.s}st dft ${r.hz.toFixed(1)}Hz ${r.c.toFixed(1)}c (auto ${r.auto.toFixed(1)})`).join(' | '));
        const worst = Math.max(...rows.map((r) => Math.abs(r.c)));
        console.log(`[KEYSHIFT] worst ${worst.toFixed(1)} cents at ${rows.find((r) => Math.abs(r.c) === worst)!.s} st; the requirement is 10 cents (measurement resolution is a few cents at this window length)`);
        expect(worst).toBeLessThan(35);       // regression floor: it must not get worse than it is today
    });

    // OPEN ROW: the classic shifter misses the 10-cent requirement past about a semitone either way.
    // This test passes only while the requirement is NOT met; flip it to `it` when the shifter is fixed.
    it.fails('lands within 10 cents at every set-key shift (open row)', () => {
        const rows = sweep();
        const worst = Math.max(...rows.map((r) => Math.abs(r.c)));
        expect(worst).toBeLessThan(10);
    });

    it('has a working measurement (the pitch detector misreads one shift, the DFT does not)', () => {
        const rows = sweep();
        const flat = rows.find((r) => r.s === -3)!;
        expect(Math.abs(cents(flat.auto, 440 * Math.pow(2, -3 / 12)))).toBeGreaterThan(1000); // autocorrelation locks to a subharmonic
        expect(Math.abs(flat.c)).toBeLessThan(20);                                             // the DFT reads the real note
        for (const r of rows) expect(Math.abs(r.hz / (440 * Math.pow(2, r.s / 12)) - 1)).toBeLessThan(0.03); // never a wrong octave
    });

    // The error is not a fixed offset: it is frequency dependent and flips sign, which is the signature of a grain
    // period that does not follow the pitch. Measured at four input tones, same shifts. At 880 Hz it is inside the
    // requirement; at 110 Hz, which is bass, it reaches a whole semitone.
    it('documents that the error grows as the note gets lower', () => {
        const at = (f0: number, s: number) => {
            const p = Math.pow(2, s / 12);
            const out = renderProcessor('gate-shifter', [sine(f0, 0.6, 0.5)], { p: new Float32Array([p]) });
            return cents(dftPeakHz(out[0].subarray(8192, 8192 + 8192), 50, 2000), f0 * p);
        };
        const low = [-6, -3, 3, 6].map((s) => Math.abs(at(110, s)));
        const high = [-6, -3, 3, 6].map((s) => Math.abs(at(880, s)));
        console.log(`[KEYSHIFT] 110 Hz worst ${Math.max(...low).toFixed(1)}c | 880 Hz worst ${Math.max(...high).toFixed(1)}c`);
        expect(Math.max(...high)).toBeLessThan(10);      // high notes are fine
        expect(Math.max(...low)).toBeGreaterThan(40);    // bass is where it falls apart: up to a semitone at 110 Hz
    });
});
