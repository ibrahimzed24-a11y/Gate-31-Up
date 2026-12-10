import { describe, it, expect, beforeEach } from 'vitest';
// the preset store lives in localStorage; this environment has none, so give it a plain one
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

import { saveLiveShape, livePresetShapes, armShape } from '../../src/engine/livetrans';
import { loadPresets, deletePreset } from '../../src/engine/studio';

const save = (name: string, kind: 'echo-out' | 'main-main' = 'main-main', bars = 16) =>
    saveLiveShape(armShape({ aSrc: 0, bSrc: 0, bars, kind }), name);

describe('deleting a saved transition', () => {
    it('removes the named one and leaves the others exactly as they were', () => {
        save('Keep me');
        save('Delete me', 'echo-out', 8);
        const before = loadPresets().find((p) => p.name === 'Keep me')!;
        const left = deletePreset('Delete me');
        expect(left.map((p) => p.name)).toEqual(['Keep me']);
        expect(loadPresets().map((p) => p.name)).toEqual(['Keep me']);
        // the survivor is untouched, curves and length included
        expect(loadPresets()[0].curves).toEqual(before.curves);
        expect(loadPresets()[0].lengthBeats).toBe(before.lengthBeats);
    });

    it('drops it from the list Live arms from, not only from Studio', () => {
        save('Gone from Live', 'echo-out', 4);
        save('Still here');
        expect(livePresetShapes().map((s) => s.name).sort()).toEqual(['Gone from Live', 'Still here']);
        deletePreset('Gone from Live');
        expect(livePresetShapes().map((s) => s.name)).toEqual(['Still here']);
    });

    it('deleting a name that is not there changes nothing and does not throw', () => {
        save('Only one');
        const left = deletePreset('Never saved');
        expect(left.map((p) => p.name)).toEqual(['Only one']);
        expect(loadPresets().length).toBe(1);
    });

    it('deleting the last one leaves an empty store rather than a broken one', () => {
        save('Last');
        expect(deletePreset('Last')).toEqual([]);
        expect(loadPresets()).toEqual([]);
        expect(livePresetShapes()).toEqual([]);
    });
});
