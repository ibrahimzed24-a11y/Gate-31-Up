// Track library model: records, crates, queries, cue and loop persistence. Pure data, no I/O: the app saves toJSON()
// through whatever store it has (file, IndexedDB). Offline by construction; nothing here touches the network.
import type { AnalysisObject } from '../core/analysisobject';
import { BeatMap } from '../loops/beatmap';
import { validateLoop } from '../loops/loop';
import { camelotCompatible, camelotSortKey } from './camelot';
import { mergeCues, validateCue } from './cues';
import { genreFromAnalysis, validateGenre } from './genre';
import { LIBRARY_SCHEMA_VERSION, type CueRecord, type GenreData, type LibraryJSON, type SavedLoop, type TrackRecord } from './types';

export class LibraryError extends Error {}
export interface NewTrack { id: string; file: TrackRecord['file']; audio: TrackRecord['audio']; tags?: TrackRecord['tags'] }
export interface Query { text?: string; bpmMin?: number; bpmMax?: number; /** also match half and double tempo */ bpmHalfDouble?: boolean; genreId?: string; crate?: string; camelotNear?: string; analysedOnly?: boolean; sort?: 'title' | 'bpm' | 'key' | 'added'; descending?: boolean }

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
export function trackBpm(t: TrackRecord): number | null { return t.analysis?.tempo.value?.bpm ?? null; }
export function trackCamelot(t: TrackRecord): string | null { return t.analysis?.key.value?.camelot ?? null; }

export class Library {
    private tracks = new Map<string, TrackRecord>(); private crateSet = new Set<string>();
    constructor(private now: () => number = Date.now) {}
    get size() { return this.tracks.size; }
    get(id: string): TrackRecord | undefined { return this.tracks.get(id); }
    private must(id: string): TrackRecord { const t = this.tracks.get(id); if (!t) throw new LibraryError(`unknown track ${id}`); return t; }
    private touch(t: TrackRecord) { t.updatedAt = this.now(); }

    add(n: NewTrack): TrackRecord {
        if (this.tracks.has(n.id)) throw new LibraryError(`track ${n.id} already in the library`);
        if (!Number.isInteger(n.audio.sampleRate) || n.audio.sampleRate <= 0 || !Number.isInteger(n.audio.durationSamples) || n.audio.durationSamples <= 0) throw new LibraryError('audio.sampleRate and audio.durationSamples must be positive integers');
        const t: TrackRecord = { id: n.id, schema: LIBRARY_SCHEMA_VERSION, file: { ...n.file }, audio: { ...n.audio }, tags: { ...(n.tags ?? {}) }, analysis: null, genre: null, gridLockedByUser: false, cues: [], loops: [], crates: [], addedAt: this.now(), updatedAt: this.now() };
        this.tracks.set(t.id, t); return t;
    }
    remove(id: string) { if (!this.tracks.delete(id)) throw new LibraryError(`unknown track ${id}`); }
    list(): TrackRecord[] { return [...this.tracks.values()]; }

    /** store an analysis result. The beat grid is kept when the user locked it by hand; auto cues are replaced, manual cues kept. */
    setAnalysis(id: string, a: AnalysisObject, autoCues: CueRecord[] = []) {
        const t = this.must(id);
        if (a.trackId !== id) throw new LibraryError(`analysis is for track ${a.trackId}, not ${id}`);
        if (a.sampleRate !== t.audio.sampleRate) throw new LibraryError(`analysis sampleRate ${a.sampleRate} differs from decoded rate ${t.audio.sampleRate}`);
        const errs = autoCues.flatMap((c) => validateCue(c, t)); if (errs.length) throw new LibraryError('invalid cues: ' + errs.join('; '));
        if (t.gridLockedByUser && t.analysis) { a = { ...a, tempo: t.analysis.tempo, beatgrid: t.analysis.beatgrid }; }
        t.analysis = clone(a); t.genre = genreFromAnalysis(a); t.cues = mergeCues(t.cues, autoCues); this.touch(t);
    }
    setGenre(id: string, g: GenreData) { const e = validateGenre(g); if (e.length) throw new LibraryError('invalid genre: ' + e.join('; ')); const t = this.must(id); t.genre = clone(g); this.touch(t); }
    lockGrid(id: string, locked: boolean) { const t = this.must(id); t.gridLockedByUser = locked; this.touch(t); }

    /** add or replace a cue by id. Cues set here are manual unless they say otherwise. */
    upsertCue(id: string, c: CueRecord) {
        const t = this.must(id), e = validateCue(c, t); if (e.length) throw new LibraryError('invalid cue: ' + e.join('; '));
        const cue = { ...c, meta: { origin: 'manual' as const, ...c.meta } };
        t.cues = [...t.cues.filter((x) => x.cueId !== c.cueId), cue].sort((a, b) => a.samplePosition - b.samplePosition || a.cueId.localeCompare(b.cueId)); this.touch(t);
    }
    removeCue(id: string, cueId: string) { const t = this.must(id), n = t.cues.length; t.cues = t.cues.filter((c) => c.cueId !== cueId); if (t.cues.length === n) throw new LibraryError(`no cue ${cueId}`); this.touch(t); }

    saveLoop(id: string, l: SavedLoop) {
        const t = this.must(id), e = validateLoop(l, t.audio.durationSamples); if (l.sampleRate !== t.audio.sampleRate) e.push('loop sampleRate differs from the decoded rate');
        if (e.length) throw new LibraryError('invalid loop: ' + e.join('; '));
        t.loops = [...t.loops.filter((x) => x.id !== l.id), { ...l }].sort((a, b) => a.startSample - b.startSample); this.touch(t);
    }
    removeLoop(id: string, loopId: string) { const t = this.must(id), n = t.loops.length; t.loops = t.loops.filter((l) => l.id !== loopId); if (t.loops.length === n) throw new LibraryError(`no loop ${loopId}`); this.touch(t); }


    // ---- manual edits the UI calls ----
    /** beat map from the stored grid, or null when the track has none */
    beatMap(id: string): BeatMap | null {
        const t = this.must(id), g = t.analysis?.beatgrid.value; if (!g || g.beatsSamples.length < 2) return null;
        return new BeatMap(g.beatsSamples, t.audio.sampleRate);
    }
    /** musical position of a sample on the stored grid; null without a grid. beat counts from bar 1 (0-based), bar from 1. */
    musicalPosition(id: string, sample: number): { beatPosition: number; barPosition: number } | null {
        const t = this.must(id), g = t.analysis?.beatgrid.value, m = this.beatMap(id); if (!g || !m) return null;
        const first = g.downbeatSamples.length ? m.beatAtSample(g.downbeatSamples[0]) : 0, beat = Math.round((m.beatAtSample(sample) - first) * 1e4) / 1e4;
        return { beatPosition: beat, barPosition: Math.floor(beat / g.beatsPerBar + 1e-9) + 1 };
    }
    private restamp(t: TrackRecord) { for (const c of t.cues) { const p = this.musicalPosition(t.id, c.samplePosition); if (p) { c.beatPosition = p.beatPosition; c.barPosition = p.barPosition; } } }
    /** move a cue to an exact sample (optionally snapped to the nearest beat). The cue becomes manual and keeps its id and type. */
    moveCue(id: string, cueId: string, sample: number, opts: { snap?: boolean } = {}): CueRecord {
        const t = this.must(id), i = t.cues.findIndex((c) => c.cueId === cueId); if (i < 0) throw new LibraryError(`no cue ${cueId}`);
        const m = this.beatMap(id); let pos = Math.round(sample); if (opts.snap && m) pos = m.nearestBeatSample(pos);
        const p = this.musicalPosition(id, pos), next: CueRecord = { ...t.cues[i], samplePosition: pos, beatPosition: p?.beatPosition ?? null, barPosition: p?.barPosition ?? null, confidence: null, meta: { ...t.cues[i].meta, origin: 'manual' } };
        const e = validateCue(next, t); if (e.length) throw new LibraryError('invalid cue: ' + e.join('; '));
        t.cues = [...t.cues.slice(0, i), ...t.cues.slice(i + 1), next].sort((a, b) => a.samplePosition - b.samplePosition || a.cueId.localeCompare(b.cueId)); this.touch(t); return next;
    }
    relabelCue(id: string, cueId: string, patch: { label?: string; type?: string }): CueRecord {
        const t = this.must(id), c = t.cues.find((x) => x.cueId === cueId); if (!c) throw new LibraryError(`no cue ${cueId}`);
        if (patch.type !== undefined) c.type = patch.type; if (patch.label !== undefined) c.meta = { ...c.meta, label: patch.label }; c.meta = { ...c.meta, origin: 'manual' }; this.touch(t); return c;
    }
    /** new cue at an exact sample, e.g. at the playhead. Beat/bar are filled from the grid when there is one. */
    addCueAt(id: string, cueId: string, type: string, sample: number, opts: { snap?: boolean; label?: string } = {}): CueRecord {
        const t = this.must(id); if (t.cues.some((c) => c.cueId === cueId)) throw new LibraryError(`cue ${cueId} already exists`);
        const m = this.beatMap(id); let pos = Math.round(sample); if (opts.snap && m) pos = m.nearestBeatSample(pos);
        const p = this.musicalPosition(id, pos), c: CueRecord = { cueId, type, samplePosition: pos, sampleRate: t.audio.sampleRate, beatPosition: p?.beatPosition ?? null, barPosition: p?.barPosition ?? null, phrasePosition: null, channelRef: 0, confidence: null, meta: { origin: 'manual', ...(opts.label ? { label: opts.label } : {}) } };
        this.upsertCue(id, c); return this.get(id)!.cues.find((x) => x.cueId === cueId)!;
    }
    /** Replace the beat grid by hand and lock it. beats = integer samples, strictly increasing. firstDownbeatIndex = which beat is bar 1. Needs an analysed track. Cue beat/bar positions are recomputed; cue samples never move. */
    setGrid(id: string, beatsSamples: number[], opts: { beatsPerBar?: number; firstDownbeatIndex?: number } = {}) {
        const t = this.must(id); if (!t.analysis) throw new LibraryError('analyse the track before editing its grid');
        const bpb = opts.beatsPerBar ?? t.analysis.beatgrid.value?.beatsPerBar ?? 4, fd = opts.firstDownbeatIndex ?? 0;
        if (!Number.isInteger(bpb) || bpb < 1 || bpb > 16) throw new LibraryError('beatsPerBar must be 1..16');
        if (!Number.isInteger(fd) || fd < 0 || fd >= bpb) throw new LibraryError('firstDownbeatIndex must be 0..beatsPerBar-1');
        let m: BeatMap; try { m = new BeatMap(beatsSamples, t.audio.sampleRate); } catch (e) { throw new LibraryError('invalid grid: ' + (e as Error).message); }
        if (beatsSamples[beatsSamples.length - 1] >= t.audio.durationSamples + t.audio.sampleRate) throw new LibraryError('grid runs well past the end of the track');
        const iv = beatsSamples.slice(1).map((b, i) => b - beatsSamples[i]).sort((a, b) => a - b), med = iv[iv.length >> 1], variable = (iv[iv.length - 1] - iv[0]) / med > 0.02;
        const down = beatsSamples.filter((_, i) => i >= fd && (i - fd) % bpb === 0);
        const a = t.analysis; a.beatgrid = { value: { beatsSamples: [...beatsSamples], downbeatSamples: down, beatsPerBar: bpb, driftMs: null }, confidence: 1, reason: 'set by hand' };
        a.tempo = { value: { bpm: 60 * m.sampleRate / med, variable, candidates: [60 * m.sampleRate / med], segments: [] }, confidence: 1, reason: 'from the hand-set grid (median beat interval)' };
        t.gridLockedByUser = true; this.restamp(t); this.touch(t);
    }
    /** shift the whole grid by a whole number of samples (positive = later) and lock it */
    nudgeGrid(id: string, deltaSamples: number) {
        const g = this.must(id).analysis?.beatgrid.value; if (!g) throw new LibraryError('no grid to nudge'); if (!Number.isInteger(deltaSamples)) throw new LibraryError('deltaSamples must be an integer');
        const fd = Math.max(0, g.beatsSamples.indexOf(g.downbeatSamples[0] ?? g.beatsSamples[0]));
        this.setGrid(id, g.beatsSamples.map((b) => b + deltaSamples), { beatsPerBar: g.beatsPerBar, firstDownbeatIndex: fd % g.beatsPerBar });
    }
    /** let the next analysis replace the grid again (the current grid stays until then) */
    unlockGrid(id: string) { this.lockGrid(id, false); }

    addToCrate(id: string, crate: string) { const t = this.must(id); if (!crate.trim()) throw new LibraryError('crate name is empty'); this.crateSet.add(crate); if (!t.crates.includes(crate)) t.crates.push(crate); this.touch(t); }
    removeFromCrate(id: string, crate: string) { const t = this.must(id); t.crates = t.crates.filter((c) => c !== crate); this.touch(t); }
    crates(): string[] { return [...this.crateSet].sort(); }

    query(q: Query = {}): TrackRecord[] {
        const text = q.text?.toLowerCase().trim();
        const bpmOk = (b: number | null) => {
            if (q.bpmMin === undefined && q.bpmMax === undefined) return true; if (b === null) return false;
            const inR = (x: number) => x >= (q.bpmMin ?? -Infinity) && x <= (q.bpmMax ?? Infinity);
            return inR(b) || (q.bpmHalfDouble === true && (inR(b * 2) || inR(b / 2)));
        };
        const r = this.list().filter((t) => {
            if (q.analysedOnly && !t.analysis) return false;
            if (text && !`${t.tags.title ?? ''} ${t.tags.artist ?? ''} ${t.tags.album ?? ''} ${t.file.name}`.toLowerCase().includes(text)) return false;
            if (!bpmOk(trackBpm(t))) return false;
            if (q.genreId && t.genre?.primary.id !== q.genreId && !t.genre?.secondary.some((s) => s.id === q.genreId)) return false;
            if (q.crate && !t.crates.includes(q.crate)) return false;
            if (q.camelotNear) { const k = trackCamelot(t); if (!k || !camelotCompatible(q.camelotNear, k)) return false; }
            return true;
        });
        const by = q.sort ?? 'title', dir = q.descending ? -1 : 1;
        const key = (t: TrackRecord): number | string => by === 'bpm' ? trackBpm(t) ?? 1e9 : by === 'key' ? camelotSortKey(trackCamelot(t)) : by === 'added' ? t.addedAt : (t.tags.title ?? t.file.name).toLowerCase();
        return r.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : a.id.localeCompare(b.id)) * dir; });
    }

    toJSON(): LibraryJSON { return { schema: LIBRARY_SCHEMA_VERSION, savedAt: this.now(), tracks: clone(this.list()), crates: this.crates() }; }
    /** Strict load: any invalid track throws with every problem listed (no silent dropping). A newer schema is refused, an older one needs a migration. */
    static fromJSON(j: LibraryJSON, now: () => number = Date.now): Library {
        if (!j || typeof j.schema !== 'number' || !Array.isArray(j.tracks)) throw new LibraryError('not a library file');
        if (j.schema > LIBRARY_SCHEMA_VERSION) throw new LibraryError(`library schema ${j.schema} is newer than this app understands (${LIBRARY_SCHEMA_VERSION})`);
        if (j.schema < 1) throw new LibraryError(`no migration from schema ${j.schema}`);
        const lib = new Library(now), errs: string[] = [];
        for (const t of j.tracks) {
            const ce = t.cues.flatMap((c) => validateCue(c, t)), le = t.loops.flatMap((l) => validateLoop(l, t.audio.durationSamples));
            const ge = t.genre ? validateGenre(t.genre) : [], dup = lib.tracks.has(t.id) ? ['duplicate track id'] : [];
            const all = [...ce, ...le, ...ge, ...dup]; if (all.length) errs.push(`${t.id}: ${all.join('; ')}`);
            lib.tracks.set(t.id, clone(t)); t.crates.forEach((c) => lib.crateSet.add(c));
        }
        (j.crates ?? []).forEach((c) => lib.crateSet.add(c));
        if (errs.length) throw new LibraryError('library has invalid data:\n' + errs.join('\n'));
        return lib;
    }
}
