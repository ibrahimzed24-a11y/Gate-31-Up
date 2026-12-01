// Cue and beat-grid editing for the track panels. Pure controller over the Library edit API (addCueAt, moveCue, relabelCue, removeCue, nudgeGrid, setGrid, unlockGrid).
// Every call returns { ok, message }: a library refusal becomes a plain reason, never a thrown error in the UI. All positions are integer samples on the decoded source timeline;
// milliseconds exist only as the unit the buttons speak, converted with the track's own sample rate.
export interface CueLike { cueId: string; type: string; samplePosition: number; sampleRate: number; beatPosition: number | null; barPosition: number | null; confidence: number | null; meta: { origin?: string; label?: string } }
export interface TrackLike { id: string; audio: { sampleRate: number; durationSamples: number }; cues: CueLike[]; gridLockedByUser: boolean; analysis: { beatgrid: { value: { beatsSamples: number[]; downbeatSamples: number[]; beatsPerBar: number } | null } } | null }
export interface LibraryEditApi {
    get(id: string): TrackLike | undefined;
    addCueAt(id: string, cueId: string, type: string, sample: number, opts?: { snap?: boolean; label?: string }): unknown;
    moveCue(id: string, cueId: string, sample: number, opts?: { snap?: boolean }): unknown;
    relabelCue(id: string, cueId: string, patch: { label?: string; type?: string }): unknown;
    removeCue(id: string, cueId: string): void;
    nudgeGrid(id: string, deltaSamples: number): void;
    setGrid(id: string, beatsSamples: number[], opts?: { beatsPerBar?: number; firstDownbeatIndex?: number }): void;
    unlockGrid(id: string): void;
}
export interface EditResult { ok: boolean; message: string }
const run = (ok: string, f: () => void): EditResult => { try { f(); return { ok: true, message: ok }; } catch (e) { return { ok: false, message: String((e as Error)?.message || e) }; } };
const need = (lib: LibraryEditApi, id: string): TrackLike => { const t = lib.get(id); if (!t) throw new Error(`unknown track ${id}`); return t; };
export const msToSamples = (ms: number, sampleRate: number) => Math.round(ms * sampleRate / 1000);

/** next free id for a hand-made cue: manual_1, manual_2, ... */
export function nextCueId(cues: { cueId: string }[]): string { let n = 1; const used = new Set(cues.map((c) => c.cueId)); while (used.has('manual_' + n)) n++; return 'manual_' + n; }

export const CUE_TYPES = ['mix-in', 'phrase', 'drop', 'breakdown', 'transition', 'mix-out', 'user'] as const;

export function addCueAtPlayhead(lib: LibraryEditApi, id: string, playheadSample: number, type = 'user', snap = true): EditResult {
    return run('Cue added' + (snap ? ' on the nearest beat' : ''), () => { const t = need(lib, id); lib.addCueAt(id, nextCueId(t.cues), type, playheadSample, { snap }); });
}
/** move a cue by whole beats (needs a grid) or by milliseconds. Moving makes it a manual cue, so re-analysis keeps it. */
export function moveCueByMs(lib: LibraryEditApi, id: string, cueId: string, deltaMs: number): EditResult {
    return run(`Cue moved ${deltaMs > 0 ? '+' : ''}${deltaMs} ms, kept on re-analysis`, () => { const t = need(lib, id), c = t.cues.find((x) => x.cueId === cueId); if (!c) throw new Error(`no cue ${cueId}`); lib.moveCue(id, cueId, c.samplePosition + msToSamples(deltaMs, t.audio.sampleRate), { snap: false }); });
}
export function moveCueByBeats(lib: LibraryEditApi, id: string, cueId: string, beats: number): EditResult {
    return run(`Cue moved ${beats > 0 ? '+' : ''}${beats} beat${Math.abs(beats) === 1 ? '' : 's'}`, () => {
        const t = need(lib, id), c = t.cues.find((x) => x.cueId === cueId), g = t.analysis?.beatgrid.value; if (!c) throw new Error(`no cue ${cueId}`); if (!g || g.beatsSamples.length < 2) throw new Error('no beat grid to move along');
        let i = 0, best = Infinity; g.beatsSamples.forEach((b, k) => { const d = Math.abs(b - c.samplePosition); if (d < best) { best = d; i = k; } });
        const j = i + beats; if (j < 0 || j >= g.beatsSamples.length) throw new Error('that is outside the beat grid');
        lib.moveCue(id, cueId, g.beatsSamples[j], { snap: false });
    });
}
export const relabelCue = (lib: LibraryEditApi, id: string, cueId: string, patch: { label?: string; type?: string }): EditResult => run('Cue updated', () => { lib.relabelCue(id, cueId, patch); });
export const removeCue = (lib: LibraryEditApi, id: string, cueId: string): EditResult => run('Cue removed', () => { lib.removeCue(id, cueId); });

/** shift the whole grid; locks it, so re-analysis will not overwrite it until it is unlocked */
export function nudgeGridMs(lib: LibraryEditApi, id: string, deltaMs: number): EditResult {
    return run(`Grid moved ${deltaMs > 0 ? '+' : ''}${deltaMs} ms and locked`, () => { const t = need(lib, id); lib.nudgeGrid(id, msToSamples(deltaMs, t.audio.sampleRate)); });
}
/** make the beat under the playhead beat 1 of a bar: the grid keeps its beats, bar 1 moves */
export function setDownbeatAt(lib: LibraryEditApi, id: string, playheadSample: number): EditResult {
    return run('Bar 1 set at the nearest beat, grid locked', () => {
        const t = need(lib, id), g = t.analysis?.beatgrid.value; if (!g || !g.beatsSamples.length) throw new Error('no beat grid');
        let i = 0, best = Infinity; g.beatsSamples.forEach((b, k) => { const d = Math.abs(b - playheadSample); if (d < best) { best = d; i = k; } });
        lib.setGrid(id, g.beatsSamples, { beatsPerBar: g.beatsPerBar, firstDownbeatIndex: i % g.beatsPerBar });
    });
}
export const setBeatsPerBar = (lib: LibraryEditApi, id: string, bpb: number): EditResult => run(`${bpb} beats per bar, grid locked`, () => { const g = need(lib, id).analysis?.beatgrid.value; if (!g) throw new Error('no beat grid'); lib.setGrid(id, g.beatsSamples, { beatsPerBar: bpb, firstDownbeatIndex: 0 }); });
export const unlockGrid = (lib: LibraryEditApi, id: string): EditResult => run('Grid unlocked: the next analysis may replace it', () => { lib.unlockGrid(id); });
export function gridLockText(t: TrackLike): string { return t.gridLockedByUser ? 'Grid locked by you: re-analysis keeps it.' : 'Grid from the analyzer: re-analysis may replace it.'; }
