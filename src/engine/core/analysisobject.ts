// Versioned Analysis Object: one plain, serialisable record per track, built ONLY from what the analyzers already measured (TrackMeta).
// Nothing is invented: a part the analyzers did not produce is null with a reason. No audio, no DOM, no network.
import type { TrackMeta } from '../engine';
import { sectionMarks } from '../sections';
import { mapTrack } from '../position';
export const ANALYSIS_OBJECT_VERSION = 'analysis-object-v1';
export interface Part<T> { value: T | null; confidence: number | null; reason?: string }
export interface AnalysisObject {
    version: string; trackId: string; name: string; durationSec: number; sampleRate: number;
    tempo: Part<{ bpm: number; variable: boolean; candidates: number[]; segments: { startSample: number; endSample: number; startBpm: number; endBpm: number; /** share of the window's beats on real onsets; under 0.5 the window is too sparse to measure a tempo */ confidence: number }[] }>;
    beatgrid: Part<{ beatsSamples: number[]; downbeatSamples: number[]; beatsPerBar: number; driftMs: number | null }>;
    key: Part<{ key: string; camelot: string }>;
    energy: Part<{ lufs: number | null; perBar: number[] }>;
    structure: Part<{ introEndBar: number | null; outroStartBar: number | null; labelled: boolean; sections: { bar: number; section: string; level: number }[] }>;
    genre: Part<{ primary: string; source: 'tag' | 'audio'; subGenres: string[]; taxonomyId: string | null; evidence: string[]; classifierVersion: string }>;
    mixRegions: Part<{ drumSpansSec: { from: number; to: number }[] }>;
    notes: string[];
}
export const KEY_MIN_CONF = 0.3;
const none = <T>(reason: string): Part<T> => ({ value: null, confidence: null, reason });
export function buildAnalysisObject(m: TrackMeta, sampleRate = 44100): AnalysisObject {
    const g = m.grid, sr = sampleRate, S = (t: number) => Math.round(t * sr), notes: string[] = [];
    const gReason = g && !g.beat_events.length ? (g.low_confidence_reasons.join('; ') || 'no beats found') : '';
    const tempo: AnalysisObject['tempo'] = gReason ? none(gReason) : g ? { value: { bpm: g.tempo.global_bpm, variable: g.tempo.variable, candidates: g.tempo.candidates_bpm, segments: g.tempo_segments.map((s) => ({ startSample: S(s.start_seconds), endSample: S(s.end_seconds), startBpm: s.start_bpm, endBpm: s.end_bpm, confidence: s.confidence ?? 1 })) }, confidence: g.overall_confidence } : m.bpm ? { value: { bpm: m.bpm, variable: false, candidates: [m.bpm], segments: [] }, confidence: m.bpmConf } : none('no tempo measured');
    const beatgrid: AnalysisObject['beatgrid'] = gReason ? none(gReason) : g && g.beat_events.length ? { value: { beatsSamples: g.beat_events.map((b) => S(b.time_seconds)), downbeatSamples: g.beat_events.filter((b) => b.beat_in_bar === 1).map((b) => S(b.time_seconds)), beatsPerBar: g.meter.numerator, driftMs: g.tempo.max_drift_ms ?? null }, confidence: g.overall_confidence } : none(m.gridFailed ? 'beat analysis found no usable beats' : 'no beat grid yet');
    if (g && g.beat_events.length && g.meter.downbeat_confidence < 0.3) notes.push(`downbeat (bar 1) confidence is low (${g.meter.downbeat_confidence.toFixed(2)}): bar numbers may be off by a beat or more`);
    // KEY_MIN_CONF is NOT yet calibrated against labelled keys (planned: GiantSteps key set); until then it only hides pitch evidence that is clearly absent
    const kc = m.keyConf ?? null;
    const key: AnalysisObject['key'] = !m.key ? none('no key measured') : kc !== null && kc < KEY_MIN_CONF ? none(`pitch content too weak or unclear to name a key (confidence ${kc.toFixed(2)}, shown guess: ${m.key})`) : { value: { key: m.key, camelot: m.camelot }, confidence: kc, reason: kc !== null && kc < 0.6 ? 'low confidence, treat as a guess' : undefined };
    // per-bar energy and the section labels come from the same phrase map the planner uses (position.ts), so the object
    // and the planner can never disagree about where the drop is.
    const mp = mapTrack(m);
    const energy: AnalysisObject['energy'] = m.hi && m.hi.length ? { value: { lufs: m.lufs ?? null, perBar: mp ? mp.energy.map((v) => Math.round(v * 1000) / 1000) : [] }, confidence: null, reason: mp ? undefined : 'per-bar energy needs a bar grid' } : none('no loudness profile');
    const sm = sectionMarks(m);
    const structure: AnalysisObject['structure'] = mp && mp.phrases.length
        ? { value: { introEndBar: sm?.introEndBar ?? null, outroStartBar: sm?.outroStartBar ?? null, labelled: true, sections: mp.phrases.map((p) => ({ bar: p.bar, section: p.section, level: Math.round(p.level * 1000) / 1000 })) }, confidence: mp.sure ? 1 : 0.5, reason: mp.sure ? undefined : 'bar lines come from a constant grid, not measured downbeats' }
        : sm ? { value: { introEndBar: sm.introEndBar, outroStartBar: sm.outroStartBar, labelled: false, sections: [] }, confidence: null, reason: 'only intro end and outro start; no bar grid for build/drop/breakdown labels' } : none('no structure measured');
    const genre: AnalysisObject['genre'] = m.genre ? { value: { primary: m.genre.name, source: m.genre.source, subGenres: [], taxonomyId: null, evidence: [m.genre.source === 'tag' ? 'file tag' : 'rules over tempo, kick pattern, onset density, band balance'], classifierVersion: 'genre-rules-v1' }, confidence: m.genre.confidence } : none('no genre estimate');
    const mixRegions: AnalysisObject['mixRegions'] = g?.drum_spans ? { value: { drumSpansSec: g.drum_spans }, confidence: g.overall_confidence } : none('no drum-backed spans');
    return { version: ANALYSIS_OBJECT_VERSION, trackId: m.id, name: m.name, durationSec: m.duration, sampleRate: sr, tempo, beatgrid, key, energy, structure, genre, mixRegions, notes };
}
/** one plain-words report from the object: what is known, how sure, and what is missing */
export function generateAnalysisReport(o: AnalysisObject): string {
    const L: string[] = [`${o.name} (${o.version})`];
    const line = (label: string, p: Part<unknown>, ok: string) => L.push(`${label}: ${p.value ? ok + (p.confidence != null ? ` (confidence ${p.confidence.toFixed(2)})` : '') : 'NOT AVAILABLE, ' + p.reason}`);
    const sparse = o.tempo.value ? o.tempo.value.segments.filter((s) => s.confidence < 0.5).length : 0;
    line('Tempo', o.tempo, o.tempo.value ? `${o.tempo.value.bpm.toFixed(2)} BPM${o.tempo.value.variable ? ', varies' : ', steady'}${sparse ? `, ${sparse} of ${o.tempo.value.segments.length} tempo windows too sparse to measure` : ''}` : '');
    line('Beat grid', o.beatgrid, o.beatgrid.value ? `${o.beatgrid.value.beatsSamples.length} beats, ${o.beatgrid.value.downbeatSamples.length} bars${o.beatgrid.value.driftMs != null ? `, beats drift up to ${o.beatgrid.value.driftMs} ms from a constant tempo` : ''}` : '');
    line('Key', o.key, o.key.value ? `${o.key.value.key} (${o.key.value.camelot})${o.key.reason ? ', ' + o.key.reason : ''}` : '');
    line('Energy', o.energy, 'loudness profile present');
    line('Structure', o.structure, o.structure.value ? (o.structure.value.labelled ? `${o.structure.value.sections.map((x) => `${x.bar}:${x.section}`).join(' ')}` : `intro ends bar ${o.structure.value.introEndBar ?? '?'}, outro from bar ${o.structure.value.outroStartBar ?? '?'}`) : '');
    line('Genre', o.genre, o.genre.value ? `${o.genre.value.primary} (from ${o.genre.value.source})` : '');
    line('Mix regions', o.mixRegions, o.mixRegions.value ? `${o.mixRegions.value.drumSpansSec.length} drum-backed spans` : '');
    for (const n of o.notes) L.push('Note: ' + n);
    return L.join('\n');
}
