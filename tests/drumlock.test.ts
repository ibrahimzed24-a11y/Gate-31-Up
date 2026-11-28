import { describe, it, expect } from 'vitest';
import { kickEnvelope, kickAtBeats, drumBackedSpans, intersectSpans, kickLockedSpans } from '../src/analysis/drumlock';
// SYNTHETIC: a kick train (60 Hz decaying sine) at 120 BPM, with an 8-bar section of only a soft pad in the middle.
const SR = 44100;
function kicks(dur: number, bpm: number, gap?: [number, number], offsetS = 0): Float32Array {
    const x = new Float32Array(Math.floor(dur * SR)), per = 60 / bpm;
    for (let t = offsetS; t < dur; t += per) { if (gap && t >= gap[0] && t < gap[1]) continue; const s0 = Math.floor(t * SR); for (let i = 0; i < 0.25 * SR && s0 + i < x.length; i++) x[s0 + i] += Math.sin(2 * Math.PI * 60 * i / SR) * Math.exp(-i / (0.06 * SR)); }
    if (gap) for (let i = Math.floor(gap[0] * SR); i < Math.floor(gap[1] * SR); i++) x[i] += 0.3 * Math.sin(2 * Math.PI * 80 * i / SR) * (0.5 + 0.5 * Math.sin(i / SR)); // pad, no attack
    return x;
}
const beatsOf = (dur: number, bpm: number, off = 0) => { const o = []; for (let t = off; t < dur; t += 60 / bpm) o.push({ time_seconds: t, confidence: 0.6 }); return o; };
describe('drum lock', () => {
    it('kicks on the beat are found at about 0 ms (SYNTHETIC)', () => {
        const x = kicks(40, 120), b = beatsOf(40, 120), st = kickAtBeats(kickEnvelope(x, SR), b).slice(4, 60);
        const med = st.map((s) => s.offsetMs).sort((p, q) => p - q)[st.length >> 1]; expect(Math.abs(med)).toBeLessThan(6);
    });
    it('a pad-only gap is not drum backed, kicks on both sides are (SYNTHETIC)', () => {
        const x = kicks(120, 120, [40, 72]), sp = drumBackedSpans(x, SR, beatsOf(120, 120));
        expect(sp.length).toBeGreaterThanOrEqual(2); expect(sp.some((s) => s.from < 5 && s.to <= 41)).toBe(true); expect(sp.some((s) => s.from >= 71 && s.to > 100)).toBe(true);
        for (const s of sp) expect(s.to <= 41 || s.from >= 71).toBe(true);
    });
    it('beats shifted 80 ms off the kick are not locked (SYNTHETIC)', () => {
        const x = kicks(60, 120), sp = drumBackedSpans(x, SR, beatsOf(60, 120, 0.08)); expect(sp.length).toBe(0);
    });
    it('intersect keeps only the overlap', () => { expect(intersectSpans([{ from: 0, to: 10 }, { from: 20, to: 30 }], [{ from: 5, to: 25 }])).toEqual([{ from: 5, to: 10 }, { from: 20, to: 25 }]); });
    it('too few beats gives nothing', () => { expect(drumBackedSpans(new Float32Array(SR * 4), SR, beatsOf(4, 120))).toEqual([]); expect(kickLockedSpans([], [])).toEqual([]); });
});
