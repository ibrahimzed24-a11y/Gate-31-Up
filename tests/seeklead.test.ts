import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { leadSeconds, builtLate } from '../src/engine/seeklead';

describe('Studio click-to-play start time', () => {
    it('a build that ends after its start time is late (curves already behind the audio clock)', () => {
        expect(builtLate(10.2, 10.1)).toBe(true);
        expect(builtLate(10.0, 10.1)).toBe(false);
        expect(builtLate(10.095, 10.1)).toBe(true); // inside the 10 ms guard
    });
    it('lead grows with the measured build time, so the second try lands ahead of the clock', () => {
        const buildMs = 6700, l1 = leadSeconds(buildMs, 1, false);
        expect(l1).toBeGreaterThan(buildMs / 1000); // starts after the build can finish
        expect(leadSeconds(buildMs, 2, false)).toBeGreaterThan(l1);
        expect(leadSeconds(0, 1, false)).toBeCloseTo(0.1, 5); // nothing measured yet: short lead, the late check rebuilds
        expect(leadSeconds(1e9, 4, true)).toBeLessThanOrEqual(30);
    });
    it('simulated clock: after the retry the audio start is ahead of the finished build', () => {
        let now = 0, buildMs = 0, T = 0, tries = 0, ok = false;
        while (!ok && tries++ < 4) {
            T = now + leadSeconds(buildMs, tries, false);
            now += 6.7; buildMs = 6700; // the build takes 6.7 s of audio clock
            ok = !builtLate(now, T);
        }
        expect(ok).toBe(true); expect(tries).toBeLessThanOrEqual(3);
    });
    it('source: the check applies to every start, not only edit rebuilds, and a zone click seeks', () => {
        const src = readFileSync('src/components/ArrangerView.tsx', 'utf8');
        expect(src).toMatch(/if \(builtLate\(ctx\.currentTime, T\)\)/);
        expect(src).not.toMatch(/handoff && seek < 0 && ctx\.currentTime/);
        expect(src).toMatch(/closest\('button:not\(\.g-zone\)'\)/);
    });
});
