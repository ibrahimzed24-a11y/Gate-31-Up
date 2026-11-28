import { describe, it, expect } from 'vitest';
import { repairIfSafe, pulseEnvelope, pulseWindows, pulseShare, pulseAlignedSpans, trustedPeriod } from '../src/analysis/combpulse';
// SYNTHETIC: wideband kick-like clicks (a 150 Hz decaying sine, inside the 100 to 300 Hz band) at 120 BPM.
const SR = 44100;
function train(dur: number, bpm: number, gap?: [number, number], jitterS = 0): Float32Array {
    const x = new Float32Array(Math.floor(dur * SR)), per = 60 / bpm;
    for (let t = 0; t < dur; t += per) { if (gap && t >= gap[0] && t < gap[1]) continue; const s0 = Math.floor((t + jitterS * Math.sin(t * 7)) * SR); for (let i = 0; i < 0.2 * SR && s0 + i < x.length; i++) x[s0 + i] += Math.sin(2 * Math.PI * 150 * i / SR) * Math.exp(-i / (0.05 * SR)); }
    return x;
}
const beats = (dur: number, bpm: number, off = 0) => { const o = []; for (let t = off; t < dur; t += 60 / bpm) o.push({ time_seconds: t, confidence: 0.6 }); return o; };
describe('pulse check (R1, R23)', () => {
    it('SYNTHETIC: a steady pulse is found, the SAME audio read at a tempo 12% off is not (null control)', () => {
        const x = train(60, 120), e = pulseEnvelope(x, SR), d = 60;
        expect(pulseShare(pulseWindows(e, d, 0.5))).toBeGreaterThan(0.8);
        expect(pulseShare(pulseWindows(e, d, 0.5, 1.12))).toBeLessThan(0.1);
        expect(pulseShare(pulseWindows(e, d, 0.5, 0.88))).toBeLessThan(0.1);
    });
    it('SYNTHETIC: silence is never a pulse', () => { const e = pulseEnvelope(new Float32Array(SR * 40), SR); expect(pulseShare(pulseWindows(e, 40, 0.5))).toBe(0); });
    it('SYNTHETIC: a gap is excluded and span ends sit on real hits', () => {
        const x = train(120, 120, [40, 72]), sp = pulseAlignedSpans(x, SR, beats(120, 120));
        expect(sp.length).toBe(2); expect(sp[0].to).toBeLessThanOrEqual(41); expect(sp[1].from).toBeGreaterThanOrEqual(71);
    });
    it('SYNTHETIC: beats printed 80 ms off the pulse are not aligned', () => { expect(pulseAlignedSpans(train(60, 120), SR, beats(60, 120, 0.08)).length).toBe(0); });
    it('trusted period needs enough beats', () => { expect(trustedPeriod(beats(60, 120))).toBeCloseTo(0.5, 3); expect(Number.isNaN(trustedPeriod(beats(4, 120)))).toBe(true); });
});
describe('pulse repair is only done when it can be checked (R23)', () => {
    const mk = (dur: number, bpm: number, off: number, conf: (t: number) => number) => { const o = []; for (let t = off; t < dur; t += 60 / bpm) o.push({ time_seconds: t, confidence: conf(t) }); return o; };
    it('SYNTHETIC: untrusted beats off the pulse are moved onto it when the trusted part agrees', () => {
        const x = train(400, 120), b = mk(400, 120, 0, (t) => (t < 250 ? 0.6 : 0.05)).map((q) => (q.time_seconds >= 250 ? { ...q, time_seconds: q.time_seconds + 0.09 } : q));
        const r = repairIfSafe(x, SR, b); expect(r.info.status).toBe('applied'); expect(r.info.replaced).toBeGreaterThan(50);
        const moved = r.beats.filter((q) => q.time_seconds >= 260 && q.time_seconds < 380).map((q) => Math.abs(q.time_seconds / 0.5 - Math.round(q.time_seconds / 0.5)) * 500);
        expect(moved.length).toBeGreaterThan(100); expect(moved.sort((p, q) => p - q)[moved.length >> 1]).toBeLessThan(15);
    });
    it('SYNTHETIC: trusted beats that sit off the pulse make the repair refuse', () => {
        const x = train(400, 120), b = mk(400, 120, 0.12, () => 0.6); const r = repairIfSafe(x, SR, b);
        expect(r.info.status).toBe('rejected'); expect(r.info.replaced).toBe(0); expect(r.beats).toBe(b);
    });
    it('SYNTHETIC: too little trusted material to check against means no repair', () => {
        const r = repairIfSafe(train(60, 120), SR, mk(60, 120, 0, () => 0.6)); expect(r.info.status).toBe('rejected'); expect(r.info.reason).toContain('need 40');
    });
});
