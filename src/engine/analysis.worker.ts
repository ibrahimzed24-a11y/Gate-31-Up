import { analyseGenre } from './genre';
import { detectBpm, detectKey, peaks } from '../analysis/analysis';
self.onmessage = (e: MessageEvent<{ id: number; mono: Float32Array; sr: number; dur: number }>) => {
    const { id, mono, sr, dur } = e.data;
    try { const b = detectBpm(mono, sr), k = detectKey(mono, sr), genre = analyseGenre(mono, sr, b.bpm, b.firstBeat, b.confidence); (self as unknown as Worker).postMessage({ id, b, k, genre, hi: peaks(mono, Math.max(10, Math.floor(dur * 100))) }); } catch (err) { (self as unknown as Worker).postMessage({ id, error: String(err) }); }
};
