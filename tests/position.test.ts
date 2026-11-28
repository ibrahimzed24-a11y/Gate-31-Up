import { describe, it, expect } from 'vitest';
import { mapTrack, candidatesFor, camelotDistance, shapeFor, candidateFields } from '../src/engine/position';
import type { TrackMeta } from '../src/engine/engine';
// SYNTHETIC tracks only: energy per bar is written by hand (intro, build, main, drop, breakdown, main, outro). Not real music.
const track = (name: string, bpm: number, camelot: string, levels: [number, number][]): TrackMeta => {
    const barS = 4 * 60 / bpm, bars = levels.reduce((a, l) => a + l[0], 0), dur = bars * barS;
    const hi = new Float32Array(Math.floor(dur * 100)); let bar = 0;
    for (const [n, lv] of levels) { hi.fill(lv, Math.floor(bar * barS * 100), Math.floor((bar + n) * barS * 100)); bar += n; }
    return { id: name, name, duration: dur, bpm, firstBeat: 0, key: '', camelot, bpmConf: 0.9, hi } as TrackMeta;
};
const full: [number, number][] = [[16, 0.25], [16, 0.5], [16, 0.7], [16, 1], [16, 0.35], [16, 0.95], [16, 0.3]];
describe('position engine', () => {
    it('labels sections on 8-bar phrases', () => {
        const m = mapTrack(track('a', 120, '8A', full))!;
        expect(m.phrases[0].section).toBe('intro');
        expect(m.phrases.map((p) => p.section)).toContain('drop');
        expect(m.phrases.map((p) => p.section)).toContain('breakdown');
        expect(m.phrases[m.phrases.length - 1].section).toBe('outro');
        expect(m.phrases.every((p) => p.bar % 8 === 0)).toBe(true);
    });
    it('every candidate starts on a phrase boundary and fits inside both tracks', () => {
        const A = track('a', 126, '8A', full), B = track('b', 124, '9A', full);
        const c = candidatesFor(A, B);
        expect(c.length).toBeGreaterThanOrEqual(4);
        for (const x of c) { expect(x.aBar % 8).toBe(0); expect(x.bBar % 8).toBe(0); expect(x.score).toBeGreaterThan(0); expect(x.score).toBeLessThanOrEqual(100); }
        expect(c.map((x) => x.kind)).toEqual(expect.arrayContaining(['outro-intro', 'main-main', 'breakdown-drop', 'cue-cut']));
        for (let i = 1; i < c.length; i++) expect(c[i - 1].score).toBeGreaterThanOrEqual(c[i].score);
    });
    it('breakdown into drop lands the drop of B at the end of the window', () => {
        const A = track('a', 120, '8A', full), B = track('b', 120, '8A', full);
        const c = candidatesFor(A, B).find((x) => x.kind === 'breakdown-drop')!;
        const mb = mapTrack(B)!; const drop = mb.phrases.find((p) => p.section === 'drop' && p.bar >= 16)!;
        expect(c.bBar + c.bars).toBe(drop.bar);
        expect(mapTrack(A)!.phrases.find((p) => p.bar === c.aBar)!.section).toBe('breakdown');
    });
    it('a key and tempo clash scores lower than a match', () => {
        const A = track('a', 120, '8A', full);
        const good = candidatesFor(A, track('b', 120, '8A', full)).find((x) => x.kind === 'outro-intro')!;
        const bad = candidatesFor(A, track('b', 140, '3B', full)).find((x) => x.kind === 'outro-intro')!;
        expect(bad.score).toBeLessThan(good.score); expect(bad.reasons.join(' ')).toMatch(/key/);
    });
    it('returns nothing when there is no trusted grid', () => {
        const x = { ...track('a', 120, '8A', full), bpm: 0 }; expect(mapTrack(x)).toBeNull(); expect(candidatesFor(x, x)).toEqual([]);
    });
    it('camelot distance', () => { expect(camelotDistance('8A', '8A')).toBe(0); expect(camelotDistance('8A', '9A')).toBe(1); expect(camelotDistance('8A', '8B')).toBe(1); expect(camelotDistance('1A', '12A')).toBe(1); expect(camelotDistance('', '8A')).toBeNull(); });
    it('shape: crossfade is half-way exactly at the bass swap beat, the swap sits on a bar line, mids and highs follow the crossfade', () => {
        for (const kind of ['main-main', 'outro-intro', 'cue-cut', 'energy-swap', 'breakdown-drop'] as const) {
            for (const L of [32, 64]) {
                const sh = shapeFor(kind, L); const x = sh.curves.xfade;
                expect(sh.bassSwapBeat % 4).toBe(0);
                expect(x[sh.bassSwapBeat].v).toBeCloseTo(0.5, 2);
                expect(x[0].v).toBe(0); expect(x[L].v).toBeCloseTo(1, 6);
                for (let i = 1; i < x.length; i++) expect(x[i].v).toBeGreaterThanOrEqual(x[i - 1].v - 1e-9); // never goes back
                expect(sh.curves.eqMid).toEqual(x); expect(sh.curves.eqHigh).toEqual(x);
            }
        }
    });
    it('chip fields carry the shape and the bass hand-off', () => {
        const A = track('a', 120, '8A', full), B = track('b', 120, '8A', full);
        const c = candidatesFor(A, B).find((x) => x.kind === 'main-main')!; const f = candidateFields(c, A, B);
        expect(f.bassSwapBeat).toBe(f.lengthBeats / 2); expect(f.curves.xfade.length).toBe(f.lengthBeats + 1);
    });
    it('a key clash and a big energy jump cost more than they used to', () => {
        const A = track('a', 120, '8A', full);
        const same = candidatesFor(A, track('b', 120, '8A', full)).find((x) => x.kind === 'main-main')!;
        const far = candidatesFor(A, track('b', 120, '2B', full)).find((x) => x.kind === 'main-main')!;
        expect(far.score).toBeLessThan(same.score * 0.6);
        const quiet: [number, number][] = [[16, 0.2], [16, 0.25], [16, 0.25], [16, 0.25], [16, 0.25], [16, 0.25], [16, 0.2]];
        const jump = candidatesFor(A, track('b', 120, '8A', quiet)).find((x) => x.kind === 'outro-intro');
        const calm = candidatesFor(A, track('b', 120, '8A', full)).find((x) => x.kind === 'outro-intro')!;
        if (jump) expect(jump.score).toBeLessThanOrEqual(calm.score);
    });
});
