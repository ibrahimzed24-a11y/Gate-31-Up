// One analysis routine shared by the main-thread path (Engine.analyse) and the Worker (analysis.worker.ts), so both give the same result.
// Key and genre come from the trained, measured models in ./key and ./genre (see their results/README). The adapters below keep the
// {key, camelot, confidence} and {name, confidence, source} shapes the rest of the app already reads, so nothing downstream moves.
import { computeBandsFromChannels } from './bands';
import type { Genre } from './genre';
import { analyseGenre as analyseGenreModel, type GenreAnalysis } from './genre/classify';
import { detectKey as detectKeyModel, type KeyResult as ModelKeyResult } from './key/classify';
import { loudnessDb } from './loudness';
import { detectBpm, downmix, peaks } from '../analysis/analysis';

/** the key fields TrackMeta stores. '?' means no key evidence, which the app already reads as "not sure". */
export interface MetaKey {
    key: string; camelot: string; confidence: number;
    tuningCents?: number; alternativeKey?: string; alternativeCamelot?: string;
    /** 'sure' | 'check' | 'not sure' | 'no key', from the model's calibrated thresholds */
    verdict?: string; modelVersion?: string;
}
/** model result -> TrackMeta shape. Never invents a key: no evidence gives '?' with confidence 0. */
export function keyForMeta(r: ModelKeyResult): MetaKey {
    if (!r.key) return { key: '?', camelot: '?', confidence: 0, tuningCents: r.tuningCents, verdict: r.verdict, modelVersion: r.modelVersion };
    const alt = r.alternatives[0];
    return { key: r.key.name, camelot: r.key.camelot, confidence: r.confidence, tuningCents: r.tuningCents, alternativeKey: alt?.name, alternativeCamelot: alt?.camelot, verdict: r.verdict, modelVersion: r.modelVersion };
}
export interface MetaGenre extends Genre { taxonomyId?: string; subGenres?: string[]; verdict?: string; version?: string }
/** model result -> TrackMeta shape. null when the model abstains (audio outside what it was trained on): no genre beats a guess. */
export function genreForMeta(a: GenreAnalysis | null): MetaGenre | null {
    const p = a?.genre.primary;
    if (!a || !p) return null;
    return { name: p.name, confidence: p.confidence, source: 'audio', taxonomyId: p.id, subGenres: a.genre.secondary.map((s) => s.name), verdict: a.genre.verdict, version: a.genre.classificationVersion };
}

export function analyseChannels(chs: Float32Array[], sr: number, dur: number) {
    const mono = downmix(chs);
    const b = detectBpm(mono, sr), k = keyForMeta(detectKeyModel(mono, sr));
    const genre = genreForMeta(analyseGenreModel(mono, sr));
    const l = loudnessDb(chs, sr, 0, dur); // whole-track integrated loudness (LUFS), null for silent/very short audio
    return { b, k, genre, lufs: l === null ? undefined : Math.round(l * 10) / 10, hi: peaks(mono, Math.max(10, Math.floor(dur * 100))), bands: computeBandsFromChannels(chs, sr) };
}
export type AnalysisResult = ReturnType<typeof analyseChannels>;
/** worker message handler (pure, so tests can call it without a Worker) */
export function handleAnalysis(d: { id: number; chs: Float32Array[]; sr: number; dur: number }): { id: number } & Partial<AnalysisResult> & { error?: string } {
    try { return { id: d.id, ...analyseChannels(d.chs, d.sr, d.dur) }; } catch (err) { return { id: d.id, error: String(err) }; }
}
