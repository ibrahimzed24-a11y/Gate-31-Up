// analyzeFile: mono float32 samples in, Analysis Object out. Plain local deterministic code: no network, no DOM, no audio output.
import { analyseBeatgrid } from '../beatgrid';
import { detectKey as detectKeyOld } from '../../analysis/analysis';
import { detectKey } from '../key/classify';
import { analyseGenre } from '../genre/classify';
import { buildAnalysisObject, generateAnalysisReport } from './analysisobject';
import type { AnalysisObject } from './analysisobject';
import type { TrackMeta } from '../engine';
export { buildAnalysisObject, generateAnalysisReport };
export type { AnalysisObject };
export function analyzeFile(mono: Float32Array, sr: number, name = 'track'): AnalysisObject {
    const g = analyseBeatgrid(mono, sr), k = detectKeyOld(mono, sr);
    const m = { id: name, name, duration: mono.length / sr, bpm: g.tempo.global_bpm, firstBeat: g.beat_events[0]?.time_seconds ?? 0, key: k.key ?? '', camelot: k.camelot ?? '', keyConf: k.confidence, bpmConf: g.overall_confidence, hi: new Float32Array(0), grid: g } as unknown as TrackMeta;
    const o = buildAnalysisObject(m, sr);
    // key: calibrated classifier (GiantSteps cross-validated). null when there is no usable key evidence.
    const kr = detectKey(mono, sr);
    o.key = kr.key ? { value: { key: kr.key.name, camelot: kr.key.camelot }, confidence: kr.confidence, reason: kr.verdict === 'sure' ? undefined : `${kr.verdict}: ${kr.evidence.reason}` } : { value: null, confidence: null, reason: kr.evidence.reason };
    // genre: trained model, shown as an estimate (top-1 about 41% on cross-validation)
    const ga = analyseGenre(mono, sr), gp = ga?.genre.primary;
    if (ga && gp) o.genre = { value: { primary: gp.name, source: 'audio', subGenres: ga.genre.secondary.map((x) => x.name), taxonomyId: gp.id, evidence: ga.genre.characteristics, classifierVersion: ga.genre.classificationVersion }, confidence: gp.confidence, reason: `estimate (${ga.genre.verdict})` };
    return o;
}
