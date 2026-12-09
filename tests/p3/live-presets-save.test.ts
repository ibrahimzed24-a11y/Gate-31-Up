import { describe, it, expect, beforeEach } from 'vitest';
// the Studio preset store keeps presets in localStorage; this environment has none, so give it a plain one
class Mem {
    private m = new Map<string, string>();
    getItem(k: string) { return this.m.get(k) ?? null; }
    setItem(k: string, v: string) { this.m.set(k, String(v)); }
    removeItem(k: string) { this.m.delete(k); }
    clear() { this.m.clear(); }
    key(i: number) { return [...this.m.keys()][i] ?? null; }
    get length() { return this.m.size; }
}
beforeEach(() => { (globalThis as unknown as { localStorage: Mem }).localStorage = new Mem(); });

import { saveLiveShape, livePresetShapes, armShape, builtinShapes } from '../../src/engine/livetrans';
import { loadPresets } from '../../src/engine/studio';

describe('saving a Live transition as a preset', () => {
    it('lands in the store Studio reads, with its length, curves and bass hand-off beat', () => {
        const sh = armShape({ aSrc: 0, bSrc: 0, bars: 16, kind: 'echo-out' });
        saveLiveShape(sh, 'Echo out, mine');
        const fromStudio = loadPresets();
        expect(fromStudio.length).toBe(1);
        expect(fromStudio[0].name).toBe('Echo out, mine');
        expect(fromStudio[0].lengthBeats).toBe(sh.lengthBeats);
        expect(fromStudio[0].curves).toEqual(sh.curves);
        expect(fromStudio[0].bassSwapBeat).toBe(sh.seamless!.swapBeat);
    });
    it('comes back as a shape the Live list can arm, unchanged', () => {
        const sh = builtinShapes().find((x) => x.name === 'Filter sweep (16 beats)')!;
        saveLiveShape(sh, 'My sweep');
        const back = livePresetShapes();
        expect(back.map((x) => x.name)).toEqual(['My sweep']);
        expect(back[0].lengthBeats).toBe(sh.lengthBeats);
        expect(back[0].curves).toEqual(sh.curves);
        expect(back[0].builtin).toBe(false);
    });
    it('saving the same name twice replaces it instead of piling up', () => {
        saveLiveShape(armShape({ aSrc: 0, bSrc: 0, bars: 8, kind: 'main-main' }), 'Mine');
        saveLiveShape(armShape({ aSrc: 0, bSrc: 0, bars: 16, kind: 'main-main' }), 'Mine');
        const all = loadPresets();
        expect(all.length).toBe(1);
        expect(all[0].lengthBeats).toBe(64);
    });
});
