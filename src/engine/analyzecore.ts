// One analysis routine shared by the main-thread path (Engine.analyse) and the Worker (analysis.worker.ts), so both give the same result.
import { analyseGenre } from './genre';
import { computeBandsFromChannels } from './bands';
import { loudnessDb } from './loudness';
import { detectBpm, detectKey, downmix, peaks } from '../analysis/analysis';

export function analyseChannels(chs: Float32Array[], sr: number, dur: number) {
    const mono = downmix(chs);
    const b = detectBpm(mono, sr), k = detectKey(mono, sr);
    const genre = analyseGenre(mono, sr, b.bpm, b.firstBeat, b.confidence);
    const l = loudnessDb(chs, sr, 0, dur); // whole-track integrated loudness (LUFS), null for silent/very short audio
    return { b, k, genre, lufs: l === null ? undefined : Math.round(l * 10) / 10, hi: peaks(mono, Math.max(10, Math.floor(dur * 100))), bands: computeBandsFromChannels(chs, sr) };
}
export type AnalysisResult = ReturnType<typeof analyseChannels>;
/** worker message handler (pure, so tests can call it without a Worker) */
export function handleAnalysis(d: { id: number; chs: Float32Array[]; sr: number; dur: number }): { id: number } & Partial<AnalysisResult> & { error?: string } {
    try { return { id: d.id, ...analyseChannels(d.chs, d.sr, d.dur) }; } catch (err) { return { id: d.id, error: String(err) }; }
}
