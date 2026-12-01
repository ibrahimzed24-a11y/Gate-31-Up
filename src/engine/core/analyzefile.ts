// analyzeFile: mono float32 samples in, Analysis Object out. Plain local deterministic code: no network, no DOM, no audio output.
import { analyseBeatgrid } from '../beatgrid';
import { detectKey } from '../../analysis/analysis';
import { buildAnalysisObject, generateAnalysisReport } from './analysisobject';
import type { AnalysisObject } from './analysisobject';
import type { TrackMeta } from '../engine';
export { buildAnalysisObject, generateAnalysisReport };
export type { AnalysisObject };
export function analyzeFile(mono: Float32Array, sr: number, name = 'track'): AnalysisObject {
    const g = analyseBeatgrid(mono, sr), k = detectKey(mono, sr) as { key?: string; camelot?: string; conf?: number };
    const m = { id: name, name, duration: mono.length / sr, bpm: g.tempo.global_bpm, firstBeat: g.beat_events[0]?.time_seconds ?? 0, key: k.key ?? '', camelot: k.camelot ?? '', bpmConf: g.overall_confidence, hi: new Float32Array(0), grid: g } as unknown as TrackMeta;
    return buildAnalysisObject(m, sr);
}
