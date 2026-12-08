// Versioned Analysis Object: one plain, serialisable record per track, built ONLY from what the analyzers already measured (TrackMeta).
// Nothing is invented: a part the analyzers did not produce is null with a reason. No audio, no DOM, no network.
import type { TrackMeta } from '../engine';
import { GENRE_MODEL } from '../genre/model';
import { TAXONOMY } from '../genre/taxonomy';
import { sectionMarks } from '../sections';
export const ANALYSIS_OBJECT_VERSION = 'analysis-object-v1';
export interface Part<T> { value: T | null; confidence: number | null; reason?: string }
export interface AnalysisObject {
    version: string; trackId: string; name: string; durationSec: number; sampleRate: number;
    tempo: Part<{ bpm: number; variable: boolean; candidates: number[]; segments: { startSample: number; endSample: number; startBpm: number; endBpm: number }[] }>;
    beatgrid: Part<{ beatsSamples: number[]; downbeatSamples: number[]; beatsPerBar: number; driftMs: number | null }>;
    key: Part<{ key: string; camelot: string }>;
    energy: Part<{ lufs: number | null; perBar: number[] }>;
    structure: Part<{ introEndBar: number | null; outroStartBar: number | null; labelled: false }>;
    genre: Part<{ primary: string; source: 'tag' | 'audio'; subGenres: string[]; taxonomyId: string | null; evidence: string[]; classifierVersion: string }>;
    mixRegions: Part<{ drumSpansSec: { from: number; to: number }[] }>;
    notes: string[];
}
/** Below this the key is not shown at all. Calibrated on the GiantSteps key set (603 tracks, 5-fold CV): 0.47 is the "check" threshold (covers 77% of tracks at 65% exact), 0.70 is "sure" (24% of tracks at 75% exact). */
export const KEY_MIN_CONF = 0.47;
const KEY_SURE_CONF = 0.7;
const none = <T>(reason: string): Part<T> => ({ value: null, confidence: null, reason });
export function buildAnalysisObject(m: TrackMeta, sampleRate = 44100): AnalysisObject {
    const g = m.grid, sr = sampleRate, S = (t: number) => Math.round(t * sr), notes: string[] = [];
    const gReason = g && !g.beat_events.length ? (g.low_confidence_reasons.join('; ') || 'no beats found') : '';
    const tempo: AnalysisObject['tempo'] = gReason ? none(gReason) : g ? { value: { bpm: g.tempo.global_bpm, variable: g.tempo.variable, candidates: g.tempo.candidates_bpm, segments: g.tempo_segments.map((s) => ({ startSample: S(s.start_seconds), endSample: S(s.end_seconds), startBpm: s.start_bpm, endBpm: s.end_bpm })) }, confidence: g.overall_confidence } : m.bpm ? { value: { bpm: m.bpm, variable: false, candidates: [m.bpm], segments: [] }, confidence: m.bpmConf } : none('no tempo measured');
    const beatgrid: AnalysisObject['beatgrid'] = gReason ? none(gReason) : g && g.beat_events.length ? { value: { beatsSamples: g.beat_events.map((b) => S(b.time_seconds)), downbeatSamples: g.beat_events.filter((b) => b.beat_in_bar === 1).map((b) => S(b.time_seconds)), beatsPerBar: g.meter.numerator, driftMs: null }, confidence: g.overall_confidence } : none(m.gridFailed ? 'beat analysis found no usable beats' : 'no beat grid yet');
    if (g && g.beat_events.length && g.meter.downbeat_confidence < 0.3) notes.push(`downbeat (bar 1) confidence is low (${g.meter.downbeat_confidence.toFixed(2)}): bar numbers may be off by a beat or more`);
    const kc = m.keyConf ?? null;
    const key: AnalysisObject['key'] = !m.key || m.key === '?' ? none('no key evidence (sub-bass only, silence or noise)') : kc !== null && kc < KEY_MIN_CONF ? none(`pitch content too weak or unclear to name a key (confidence ${kc.toFixed(2)}, shown guess: ${m.key})`) : { value: { key: m.key, camelot: m.camelot }, confidence: kc, reason: kc !== null && kc < KEY_SURE_CONF ? `estimate below the sure threshold (${KEY_SURE_CONF.toFixed(2)}), treat as a guess` : undefined };
    const energy: AnalysisObject['energy'] = m.hi && m.hi.length ? { value: { lufs: m.lufs ?? null, perBar: [] }, confidence: null, reason: 'per-bar energy list not built yet' } : none('no loudness profile');
    const sm = sectionMarks(m);
    const structure: AnalysisObject['structure'] = sm ? { value: { introEndBar: sm.introEndBar, outroStartBar: sm.outroStartBar, labelled: false }, confidence: null, reason: 'only intro end and outro start; no build/drop/breakdown labels yet' } : none('no structure measured');
    const gNode = m.genre ? TAXONOMY.find((t) => t.name.toLowerCase() === m.genre!.name.toLowerCase()) ?? null : null;
    const genre: AnalysisObject['genre'] = m.genre ? { value: { primary: m.genre.name, source: m.genre.source, subGenres: [], taxonomyId: gNode?.id ?? null, evidence: [m.genre.source === 'tag' ? 'file tag' : 'audio features (24-band mel profile, spectral shape, per-band onset rhythm); cross-validated top-1 about 41%, treat as an estimate'], classifierVersion: m.genre.source === 'tag' ? 'file-tag' : GENRE_MODEL?.version ?? 'none' }, confidence: m.genre.confidence } : none('no genre estimate');
    const mixRegions: AnalysisObject['mixRegions'] = g?.drum_spans ? { value: { drumSpansSec: g.drum_spans }, confidence: g.overall_confidence } : none('no drum-backed spans');
    return { version: ANALYSIS_OBJECT_VERSION, trackId: m.id, name: m.name, durationSec: m.duration, sampleRate: sr, tempo, beatgrid, key, energy, structure, genre, mixRegions, notes };
}
/** one plain-words report from the object: what is known, how sure, and what is missing */
export function generateAnalysisReport(o: AnalysisObject): string {
    const L: string[] = [`${o.name} (${o.version})`];
    const line = (label: string, p: Part<unknown>, ok: string) => L.push(`${label}: ${p.value ? ok + (p.confidence != null ? ` (confidence ${p.confidence.toFixed(2)})` : '') : 'NOT AVAILABLE, ' + p.reason}`);
    line('Tempo', o.tempo, o.tempo.value ? `${o.tempo.value.bpm.toFixed(2)} BPM${o.tempo.value.variable ? ', varies' : ', steady'}` : '');
    line('Beat grid', o.beatgrid, o.beatgrid.value ? `${o.beatgrid.value.beatsSamples.length} beats, ${o.beatgrid.value.downbeatSamples.length} bars` : '');
    line('Key', o.key, o.key.value ? `${o.key.value.key} (${o.key.value.camelot})${o.key.reason ? ', ' + o.key.reason : ''}` : '');
    line('Energy', o.energy, 'loudness profile present');
    line('Structure', o.structure, o.structure.value ? `intro ends bar ${o.structure.value.introEndBar ?? '?'}, outro from bar ${o.structure.value.outroStartBar ?? '?'}` : '');
    line('Genre', o.genre, o.genre.value ? `${o.genre.value.primary} (from ${o.genre.value.source})` : '');
    line('Mix regions', o.mixRegions, o.mixRegions.value ? `${o.mixRegions.value.drumSpansSec.length} drum-backed spans` : '');
    for (const n of o.notes) L.push('Note: ' + n);
    return L.join('\n');
}
