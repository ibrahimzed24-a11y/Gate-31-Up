import { describe, it, expect } from 'vitest';
import { pickLiveCandidate } from '../../src/engine/livegate';
import { mapTrack, candidatesFor, PHRASE_BARS } from '../../src/engine/position';
import type { TrackMeta } from '../../src/engine/engine';

// SYNTHETIC tracks: energy per bar written by hand (same construction as tests/position.test.ts). Not real music.
const track = (name: string, bpm: number, camelot: string, levels: [number, number][]): TrackMeta => {
    const barS = 4 * 60 / bpm, bars = levels.reduce((a, l) => a + l[0], 0), dur = bars * barS;
    const hi = new Float32Array(Math.floor(dur * 100)); let bar = 0;
    for (const [n, lv] of levels) { hi.fill(lv, Math.floor(bar * barS * 100), Math.floor((bar + n) * barS * 100)); bar += n; }
    return { id: name, name, duration: dur, bpm, firstBeat: 0, key: '', camelot, bpmConf: 0.9, hi } as TrackMeta;
};
const full: [number, number][] = [[16, 0.25], [16, 0.5], [16, 0.7], [16, 1], [16, 0.35], [16, 0.95], [16, 0.3]];
const A = track('a', 124, '8A', full), B = track('b', 124, '9A', full);
const barS = 4 * 60 / 124;

describe('Live AUTO MIX start comes from the Position Engine, not the next bar line', () => {
    it('the start is a phrase boundary of deck A, ahead of the playhead', () => {
        const pos = 15 * barS + 0.7; // mid-bar 16: the old behaviour would have started at the next bar line, bar 17
        const r = pickLiveCandidate(A, B, pos);
        if (!r.ok) throw new Error(r.reason);
        expect(r.cand.aBar % PHRASE_BARS).toBe(0);
        expect(mapTrack(A)!.phrases.some((p) => p.bar === r.cand.aBar)).toBe(true);
        expect(r.cand.aSec).toBeGreaterThanOrEqual(pos + 1.5);
        expect(r.cand.aSec).not.toBeCloseTo(Math.ceil(pos / barS) * barS, 1); // not the next bar line
    });
    it('picks the EARLIEST qualifying window ahead, not the highest-scored one', () => {
        const pos = 0;
        const r = pickLiveCandidate(A, B, pos);
        if (!r.ok) throw new Error(r.reason);
        const ahead = candidatesFor(A, B).filter((c) => c.aSec >= pos + 1.5);
        expect(r.cand.aSec).toBe(Math.min(...ahead.map((c) => c.aSec)));
        // and that choice is deliberately not the top score: this pair's best-scored window starts much later
        const top = [...ahead].sort((x, y) => y.score - x.score)[0];
        expect(top.aSec).toBeGreaterThan(r.cand.aSec);
    });
    it('an earlier qualifying window beats a higher-scored later one (explicit pair)', () => {
        const cands = candidatesFor(A, B);
        const early = cands.reduce((m, c) => (c.aSec < m.aSec ? c : m), cands[0]);
        const late = cands.reduce((m, c) => (c.score > m.score ? c : m), cands[0]);
        if (early.aSec === late.aSec) return; // the synthetic pair does not separate them; the assertion above still holds
        const r = pickLiveCandidate(A, B, 0);
        if (!r.ok) throw new Error(r.reason);
        expect(r.cand.aSec).toBe(early.aSec);
        expect(r.cand.score).toBeLessThanOrEqual(late.score);
    });
    it('the reason is returned in words and names the window', () => {
        const r = pickLiveCandidate(A, B, 10);
        if (!r.ok) throw new Error(r.reason);
        expect(r.why).toContain(r.cand.title);
        expect(r.why).toMatch(/phrase start/);
        expect(r.why).toMatch(/earliest window ahead/);
    });
    it('refuses in a sentence, with no next-bar fallback, when every window is behind the playhead', () => {
        const late = A.duration - 1;
        const r = pickLiveCandidate(A, B, late);
        expect(r.ok).toBe(false);
        if (!r.ok) { expect(r.reason).toMatch(/before deck A's playhead/); expect(r.reason).toMatch(/Seek deck A earlier/); }
    });
    it('refuses when a track has no trusted bar grid', () => {
        const bad = { ...A, bpm: 0, hi: undefined } as unknown as TrackMeta;
        const r = pickLiveCandidate(bad, B, 10);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.reason).toMatch(/trusted bar grid/);
    });
});
