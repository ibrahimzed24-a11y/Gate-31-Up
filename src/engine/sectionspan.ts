import type { TrackMeta } from './engine';
import { mapTrack, type Section, type TrackMap } from './position';

/** One labelled section of a track, in seconds. */
export interface SectionSpan { start: number; end: number; section: Section; bar: number }

/**
 * Where each labelled section sits in the track, as time ranges, built from the phrase map the planner already uses.
 * Pure and testable: nothing here touches audio, the grid or the deck.
 *
 * Rules, all of them chosen so the waveform can never show a block the analysis did not measure:
 * - no map, or a map with no phrases, gives an empty list (the caller draws nothing);
 * - consecutive phrases with the same label merge into one block, because a 16-bar drop is one drop;
 * - a phrase whose bar has no measured start time is skipped rather than guessed;
 * - the last block ends at the end of the track, never past it;
 * - blocks are returned in order, and each one starts where the previous ended or later, never earlier.
 */
export function sectionSpansFromMap(map: TrackMap | null | undefined, duration: number): SectionSpan[] {
    if (!map || !map.phrases.length || !map.bars.length) return [];
    const end = Math.max(0, duration || 0);
    const ordered = [...map.phrases].filter((p) => Number.isFinite(p.bar) && p.bar >= 0 && p.bar < map.bars.length).sort((a, b) => a.bar - b.bar);
    const out: SectionSpan[] = [];
    for (let i = 0; i < ordered.length; i++) {
        const p = ordered[i];
        const start = map.bars[p.bar];
        if (!Number.isFinite(start) || start < 0) continue;
        const next = ordered[i + 1];
        const rawEnd = next ? map.bars[next.bar] : end;
        const stop = Math.min(end > 0 ? end : rawEnd, Number.isFinite(rawEnd) ? rawEnd : end);
        if (!(stop > start)) continue;
        const last = out[out.length - 1];
        if (last && last.section === p.section && Math.abs(last.end - start) < 1e-6) { last.end = stop; continue; }
        out.push({ start, end: stop, section: p.section, bar: p.bar });
    }
    return out;
}

const cache = new WeakMap<TrackMeta, SectionSpan[]>();

/** Same, for a track: empty when the track has no section map (no bar grid, or no measured phrases). Cached per track:
 *  the map is expensive to rebuild and the waveform asks for this every frame. */
export function sectionSpans(m: TrackMeta | null | undefined): SectionSpan[] {
    if (!m) return [];
    const hit = cache.get(m); if (hit) return hit;
    let map: TrackMap | null = null;
    try { map = mapTrack(m); } catch { map = null; }
    const out = sectionSpansFromMap(map, m.duration);
    cache.set(m, out);
    return out;
}

/** The section covering a time, or null when the time is outside every measured block. */
export function sectionAt(spans: SectionSpan[], t: number): SectionSpan | null {
    for (const s of spans) if (t >= s.start && t < s.end) return s;
    return null;
}
