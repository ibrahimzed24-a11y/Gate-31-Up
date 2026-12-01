import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { Library, LibraryError, GenreTaxonomy, genreFromAnalysis, validateGenre, mergeCues, camelotCompatible, validateCue, defaultTaxonomy, type CueRecord } from '../../src/engine/library';
import { buildAnalysisObject } from '../../src/engine/core/analysisobject';
import { makeBeatLoop, BeatMap } from '../../src/engine/loops';

let clock = 1000; const now = () => ++clock;
const cue = (cueId: string, pos: number, o: Partial<CueRecord> = {}): CueRecord => ({ cueId, type: 'drop', samplePosition: pos, sampleRate: 48000, beatPosition: null, barPosition: null, phrasePosition: null, channelRef: 0, confidence: 0.9, meta: {}, ...o });
const meta = (id: string, bpm: number, camelot: string, genre?: string): any => ({ id, name: id, duration: 100, bpm, firstBeat: 0, key: 'x', camelot, bpmConf: 0.9, hi: new Float32Array(10), genre: genre ? { name: genre, confidence: 0.8, source: 'audio' } : undefined });
const mk = (lib: Library, id: string, bpm?: number, camelot = '8A', genre?: string, title = id) => {
    lib.add({ id, file: { path: `/m/${id}.wav`, name: `${id}.wav`, sizeBytes: 1, mtimeMs: 1 }, audio: { sampleRate: 48000, durationSamples: 48000 * 100, channels: 2 }, tags: { title } });
    if (bpm) lib.setAnalysis(id, buildAnalysisObject(meta(id, bpm, camelot, genre), 48000));
};

describe('genre data (SYNTHETIC metadata)', () => {
    it('stable ids from names and aliases; unknown genres are flagged, not dropped', () => {
        expect(defaultTaxonomy.resolve('Melodic Techno')).toBe('melodic_techno'); expect(defaultTaxonomy.resolve('DnB')).toBe('drum_and_bass');
        const o = buildAnalysisObject(meta('a', 120, '8A', 'Psy Trance'), 48000), g = genreFromAnalysis(o)!;
        expect(g.inTaxonomy).toBe(false); expect(g.primary.id).toBe('psy_trance'); expect(g.secondary).toEqual([]); expect(g.evidence.length).toBeGreaterThan(0);
        expect(genreFromAnalysis(buildAnalysisObject(meta('a', 120, '8A'), 48000))).toBeNull();
    });
    it('taxonomy extends at runtime without engine changes, and rejects bad registrations', () => {
        const t = new GenreTaxonomy(); t.register({ id: 'psy_trance', name: 'Psy Trance', parent: 'trance', aliases: ['psytrance'] });
        expect(t.resolve('psytrance')).toBe('psy_trance'); expect(() => t.register({ id: 'psy_trance', name: 'x' })).toThrow(); expect(() => t.register({ id: 'BAD ID', name: 'x' })).toThrow(); expect(() => t.register({ id: 'q', name: 'q', parent: 'nope' })).toThrow();
    });
    it('validateGenre catches bad confidence', () => {
        const g = genreFromAnalysis(buildAnalysisObject(meta('a', 120, '8A', 'House'), 48000))!; expect(validateGenre(g)).toEqual([]);
        expect(validateGenre({ ...g, primary: { ...g.primary, confidence: 1.5 } })).toHaveLength(1);
    });
});

describe('cues in the library', () => {
    it('cue records are validated against their track: rate, range, integers', () => {
        const lib = new Library(now); mk(lib, 't1'); const t = lib.get('t1')!;
        expect(validateCue(cue('a', 100), t)).toEqual([]);
        expect(validateCue(cue('a', 100, { sampleRate: 44100 }), t)[0]).toMatch(/differs/);
        expect(validateCue(cue('a', 1.5), t)[0]).toMatch(/integer/); expect(validateCue(cue('a', 48000 * 100), t)[0]).toMatch(/past the end/);
        expect(() => lib.upsertCue('t1', cue('a', 5, { sampleRate: 96000 }))).toThrow(LibraryError);
    });
    it('manual cues survive re-analysis; auto cues are replaced; manual wins an id clash', () => {
        const lib = new Library(now); mk(lib, 't1', 120);
        lib.setAnalysis('t1', buildAnalysisObject(meta('t1', 120, '8A'), 48000), [cue('drop1', 1000, { meta: { origin: 'auto' } }), cue('out', 9000)]);
        lib.upsertCue('t1', cue('mine', 5000)); lib.upsertCue('t1', cue('drop1', 1234, { meta: { label: 'fixed by ear' } }));
        lib.setAnalysis('t1', buildAnalysisObject(meta('t1', 120, '8A'), 48000), [cue('drop1', 1111), cue('newauto', 20000)]);
        const c = lib.get('t1')!.cues; expect(c.map((x) => [x.cueId, x.samplePosition, x.meta.origin])).toEqual([['drop1', 1234, 'manual'], ['mine', 5000, 'manual'], ['newauto', 20000, 'auto']]);
        expect(mergeCues([], [cue('z', 1)])[0].meta.origin).toBe('auto');
    });
    it('a hand-locked beat grid is not overwritten by re-analysis', () => {
        const lib = new Library(now); mk(lib, 't1', 120); lib.lockGrid('t1', true);
        lib.setAnalysis('t1', buildAnalysisObject(meta('t1', 128, '9A'), 48000)); const a = lib.get('t1')!.analysis!;
        expect(a.tempo.value!.bpm).toBe(120); expect(a.key.value!.camelot).toBe('9A');
    });
    it('analysis for another track or another sample rate is refused', () => {
        const lib = new Library(now); mk(lib, 't1');
        expect(() => lib.setAnalysis('t1', buildAnalysisObject(meta('other', 120, '8A'), 48000))).toThrow(/not t1/); expect(() => lib.setAnalysis('t1', buildAnalysisObject(meta('t1', 120, '8A'), 44100))).toThrow(/differs/);
    });
    const real = process.env.G31_CUES_JS;
    it.skipIf(!real || !existsSync(real!))('records made by the native engine makeCue() are accepted unchanged (contract test, runs when G31_CUES_JS points at cues.js)', () => {
        const { makeCue } = createRequire(import.meta.url)(real!); const lib = new Library(now); mk(lib, 't1');
        lib.upsertCue('t1', makeCue({ cueId: 'cue_drop_01', type: 'drop', samplePosition: 4823040 % (48000 * 100), sampleRate: 48000, beatPosition: 256, barPosition: 65, confidence: 0.96 }));
        expect(JSON.parse(JSON.stringify(lib.toJSON())).tracks[0].cues[0].samplePosition).toBe(4823040 % (48000 * 100));
    });
});

describe('loops in the library', () => {
    it('saved loops are validated and persist sorted', () => {
        const lib = new Library(now); mk(lib, 't1'); const m = new BeatMap(Array.from({ length: 300 }, (_, i) => i * 24000), 48000);
        lib.saveLoop('t1', { ...makeBeatLoop('b', m, 240000, 8), label: 'break' }); lib.saveLoop('t1', makeBeatLoop('a', m, 48000, 4));
        expect(lib.get('t1')!.loops.map((l) => l.id)).toEqual(['a', 'b']);
        expect(() => lib.saveLoop('t1', { ...makeBeatLoop('c', m, 0, 4), sampleRate: 44100 })).toThrow(/differs/);
        expect(() => lib.saveLoop('t1', { ...makeBeatLoop('c', m, 0, 4), endSample: 48000 * 200 })).toThrow(/after the end/);
        lib.removeLoop('t1', 'a'); expect(() => lib.removeLoop('t1', 'a')).toThrow();
    });
});

describe('queries and crates (SYNTHETIC metadata)', () => {
    const lib = new Library(now);
    mk(lib, 'a', 124, '8A', 'Techno', 'Alpha'); mk(lib, 'b', 62, '9A', 'House', 'Bravo'); mk(lib, 'c', 130, '8B', 'Melodic Techno', 'Charlie'); mk(lib, 'd', undefined, '3A', undefined, 'Delta');
    lib.addToCrate('a', 'warmup'); lib.addToCrate('c', 'warmup'); lib.addToCrate('a', 'warmup');
    const ids = (q: any) => lib.query(q).map((t) => t.id);
    it('text, bpm (with half/double), genre, crate, key, sorting', () => {
        expect(ids({ text: 'brav' })).toEqual(['b']); expect(ids({ bpmMin: 120, bpmMax: 126 })).toEqual(['a']); expect(ids({ bpmMin: 120, bpmMax: 126, bpmHalfDouble: true, sort: 'bpm' })).toEqual(['b', 'a']);
        expect(ids({ genreId: 'melodic_techno' })).toEqual(['c']); expect(ids({ crate: 'warmup' })).toEqual(['a', 'c']); expect(lib.get('a')!.crates).toEqual(['warmup']);
        expect(ids({ camelotNear: '8A', sort: 'key' })).toEqual(['a', 'c', 'b']); expect(ids({ analysedOnly: true, sort: 'bpm', descending: true })).toEqual(['c', 'a', 'b']); expect(ids({ sort: 'bpm' })[3]).toBe('d');
    });
    it('camelot neighbours', () => { expect(camelotCompatible('12A', '1A')).toBe(true); expect(camelotCompatible('8A', '10A')).toBe(false); expect(camelotCompatible('8A', 'x')).toBe(false); });
    it('round-trips through JSON exactly and refuses bad files with every problem listed', () => {
        lib.upsertCue('a', cue('k', 777)); const j = JSON.parse(JSON.stringify(lib.toJSON())); const back = Library.fromJSON(j);
        expect(back.list()).toEqual(lib.list()); expect(back.crates()).toEqual(['warmup']);
        const bad = JSON.parse(JSON.stringify(j)); bad.tracks[0].cues[0].samplePosition = -1; bad.tracks[1].cues.push(cue('x', 0, { sampleRate: 1 }));
        expect(() => Library.fromJSON(bad)).toThrow(/a:.*non-negative[\s\S]*b:.*differs/); expect(() => Library.fromJSON({ ...j, schema: 99 })).toThrow(/newer/); expect(() => Library.fromJSON({} as any)).toThrow(/not a library/);
    });
    it('duplicate ids and unknown ids fail loudly', () => { expect(() => mk(lib, 'a')).toThrow(/already/); expect(() => lib.addToCrate('zz', 'x')).toThrow(/unknown/); expect(() => lib.upsertCue('zz', cue('a', 1))).toThrow(); });
});
