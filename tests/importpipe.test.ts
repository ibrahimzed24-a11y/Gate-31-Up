import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { importPipeline } from '../src/engine/importpipe';
describe('import runs the analysis first (rule R17-analyse-on-import)', () => {
    const files = [new File(['a'], 'one.mp3'), new File(['b'], 'two.mp3')];
    it('per track: decode, analyse, then the beat check starts; the library gets the tracks only after analysis started (SYNTHETIC fake steps)', async () => {
        const log: string[] = [];
        const r = await importPipeline<{ n: string }, string, { name: string }>(files, {
            decode: async (f) => { log.push('decode ' + f.name); return f.name; },
            analyse: async (_b, name) => { log.push('analyse ' + name); return { name }; },
            tags: async (f) => { log.push('tags ' + f.name); return {}; },
            makeItem: (m) => ({ n: m.name }), startGrid: async (it) => { log.push('grid ' + it.n); },
            progress: (t) => log.push('progress ' + t.slice(0, 9)), add: (items) => log.push('add ' + items.length),
        });
        expect(log).toEqual(['progress Analysing', 'decode one.mp3', 'analyse one', 'tags one.mp3', 'grid one', 'progress Analysing', 'decode two.mp3', 'analyse two', 'tags two.mp3', 'grid two', 'add 2']);
        expect(r.failed).toBe(0); expect(r.items.length).toBe(2);
    });
    it('a track that cannot be decoded is counted and never reaches the library', async () => {
        const r = await importPipeline<string, string, { name: string }>(files, { decode: async (f) => { if (f.name === 'one.mp3') throw new Error('x'); return 'b'; }, analyse: async (_b, name) => ({ name }), tags: async () => ({}), makeItem: (m) => m.name, startGrid: async () => undefined, progress: () => undefined, add: () => undefined });
        expect(r.failed).toBe(1); expect(r.items).toEqual(['two']);
    });
    it('the app imports through this pipeline and no other path', () => {
        const app = readFileSync('src/components/App.tsx', 'utf8'), blk = app.slice(app.indexOf('const importFiles'), app.indexOf('const loadTo')); expect(blk).toContain('importPipeline<Item'); expect(blk.match(/engine\.analyseAsync\(/g)!.length).toBe(1); expect(blk).not.toContain('addItems(out)');
    });
});
