import { describe, it, expect } from 'vitest';
import { CHAINS, chainPlugins, chainSwapBeat, applyChain } from '../src/engine/chains';
import { defaultSpec, evalCurve } from '../src/engine/studio';
import type { TrackMeta } from '../src/engine/engine';
const meta = (id: string) => ({ id, name: id, duration: 200, bpm: 128, firstBeat: 0, key: '', camelot: '8A', bpmConf: 1, hi: new Float32Array(10) }) as TrackMeta;
describe('Transition Designer chains (guide 9.3)', () => {
    const prog = CHAINS.find((c) => c.id === 'progressive-16')!;
    it('Progressive 16-bar follows the guide: sweep bars 5-8, bass swap bars 9-10, tails bars 11-14', () => {
        const p = chainPlugins(prog, 64), by = (id: string) => p.find((x) => x.plugin === id)!;
        expect(by('filterSweep')).toMatchObject({ startBeat: 16, lengthBeats: 16, mode: 'hp' });
        expect(by('bassSwap')).toMatchObject({ startBeat: 32, lengthBeats: 8 });
        expect(by('echoOut').startBeat).toBe(40); expect(by('reverbWash').startBeat).toBe(48);
        for (const x of p) { expect(x.startBeat + x.lengthBeats).toBeLessThanOrEqual(64); expect(x.startBeat % 4).toBe(0); expect(x.on).toBe(true); }
        expect(new Set(p.map((x) => x.id)).size).toBe(p.length);
    });
    it('applying a chain sets the length, the blocks and a crossfade that is exactly half way at the bass swap', () => {
        for (const c of CHAINS) {
            const s = applyChain(defaultSpec(meta('a'), meta('b')), c), swap = chainSwapBeat(c)!;
            expect(s.lengthBeats).toBe(c.bars * 4); expect(s.plugins!.length).toBe(c.steps.length); expect(s.bassSwapBeat).toBe(swap); expect(swap % 4).toBe(0);
            expect(evalCurve(s.curves.xfade, swap)).toBeCloseTo(0.5, 2);
            expect(evalCurve(s.curves.xfade, 0)).toBeCloseTo(0, 6); expect(evalCurve(s.curves.xfade, s.lengthBeats)).toBeCloseTo(1, 6);
        }
    });
    it('old effect slots that duplicate a chain block are switched off', () => {
        const base = defaultSpec(meta('a'), meta('b')); base.fx = base.fx.map((f) => ({ ...f, on: true }));
        const s = applyChain(base, prog); const dup = ['filter', 'delay', 'reverb'];
        for (const f of s.fx) if (dup.includes(f.type)) expect(f.on).toBe(false);
    });
    it('a chain longer than the transition is clipped, never overruns', () => {
        const p = chainPlugins(prog, 32); for (const x of p) expect(x.startBeat + x.lengthBeats).toBeLessThanOrEqual(32);
    });
});
