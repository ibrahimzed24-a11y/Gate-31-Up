// Cue persistence rules for the library. Cue records come from the native engine's makeCue (cues.js); this file
// only validates them against their track and merges auto and manual cues. It does no sample-rate conversion.
import type { CueRecord, TrackRecord } from './types';

export function validateCue(c: CueRecord, t: Pick<TrackRecord, 'audio'>): string[] {
    const e: string[] = [];
    if (!c.cueId) e.push('missing cueId');
    if (!Number.isInteger(c.samplePosition) || c.samplePosition < 0) e.push(`${c.cueId}: samplePosition must be a non-negative integer`);
    else if (c.samplePosition >= t.audio.durationSamples) e.push(`${c.cueId}: samplePosition is past the end of the track`);
    if (c.sampleRate !== t.audio.sampleRate) e.push(`${c.cueId}: cue sampleRate ${c.sampleRate} differs from the track's decoded rate ${t.audio.sampleRate} (convert first)`);
    if (c.confidence !== null && !(c.confidence >= 0 && c.confidence <= 1)) e.push(`${c.cueId}: confidence out of 0..1`);
    return e;
}
export const isManual = (c: CueRecord) => c.meta?.origin === 'manual';
/** Re-analysis: all auto cues are replaced by `fresh`; every manual cue is kept untouched, and a fresh cue never overwrites a manual cue with the same id. */
export function mergeCues(existing: CueRecord[], fresh: CueRecord[]): CueRecord[] {
    const keep = existing.filter(isManual), ids = new Set(keep.map((c) => c.cueId));
    const next = fresh.filter((c) => !ids.has(c.cueId)).map((c) => ({ ...c, meta: { ...c.meta, origin: 'auto' as const } }));
    return [...keep, ...next].sort((a, b) => a.samplePosition - b.samplePosition || a.cueId.localeCompare(b.cueId));
}
