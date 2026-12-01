// View-models for the analysis, cue, grid, latency and transition-plan panels. Pure functions: no DOM, no audio. Every number is read from the AnalysisObject, the track meta or the
// transition spec; a part that is missing says so (never filled in). Latency shapes follow native/src/engine/latency.js (LatencyModel) so the same panel can read the native shell.
import type { AnalysisObject, Part } from '../../engine/core/analysisobject';
import type { TrackMeta } from '../../engine/engine';
import type { TransitionSpec } from '../../engine/studio';

export const pct = (c: number | null | undefined) => (c == null ? 'no confidence value' : `${Math.round(c * 100)}%`);
const missing = <T,>(p: Part<T>, what: string) => (p.value ? null : `${what}: not available${p.reason ? ', ' + p.reason : ''}`);

/* ---------- genre ---------- */
export interface GenreView { primary: string | null; confidence: string; secondary: string; subgenres: string; characteristics: string; evidence: string[]; version: string | null; note: string | null }
export function genreView(o: AnalysisObject): GenreView {
    const g = o.genre, v = g.value;
    if (!v) return { primary: null, confidence: '', secondary: '', subgenres: '', characteristics: '', evidence: [], version: null, note: missing(g, 'Genre') };
    return {
        primary: v.primary, confidence: pct(g.confidence), version: v.classifierVersion, evidence: v.evidence,
        secondary: 'not available: the classifier returns one genre per track, no secondary genres yet',
        subgenres: v.subGenres.length ? v.subGenres.join(', ') : 'none found',
        characteristics: 'not available: no characteristics are computed yet',
        note: v.source === 'tag' ? 'taken from the file tag, not from the audio' : 'estimated from the audio, never exact',
    };
}

/* ---------- beat grid ---------- */
export interface GridView { status: 'valid' | 'weak' | 'unavailable'; lines: string[] }
export function gridView(o: AnalysisObject): GridView {
    const b = o.beatgrid.value;
    if (!b) return { status: 'unavailable', lines: [missing(o.beatgrid, 'Beat grid') as string] };
    const c = o.beatgrid.confidence, drift = b.driftMs, lines = [`${b.beatsSamples.length} beats, ${b.downbeatSamples.length} bars, ${b.beatsPerBar} beats per bar`, `confidence ${pct(c)}`, drift == null ? 'drift not measured' : `drift ${drift.toFixed(1)} ms from a constant tempo`];
    if (o.tempo.value?.variable) lines.push('tempo varies: the grid follows the track');
    lines.push(...o.notes);
    const weak = (c ?? 0) < 0.6 || (drift != null && drift > 10) || o.notes.length > 0;
    return { status: weak ? 'weak' : 'valid', lines };
}

/* ---------- cues (sample-accurate) ---------- */
export type CueType = 'mix-in' | 'phrase' | 'drop' | 'breakdown' | 'transition' | 'mix-out' | 'user';
export interface Cue { cueId: string; type: CueType; samplePosition: number; sampleRate: number; beatPosition: number | null; barPosition: number | null; phrasePosition: number | null; confidence: number | null }
/** source sample position at another rate: exact integer maths, round half up (same rule as native/src/engine/cues.js convertSamples) */
export function convertSamples(pos: number, fromRate: number, toRate: number): number {
    const n = BigInt(pos) * BigInt(toRate), d = BigInt(fromRate);
    return Number((2n * n + d) / (2n * d));
}
/** hot cues the DJ set (seconds in the track meta) as sample-accurate cues, with their beat and bar from the beat grid. Cleared slots are skipped. */
export function cuesFromMeta(m: TrackMeta, sampleRate: number): Cue[] {
    const out: Cue[] = [], bpm = m.bpm || 0;
    for (const [slot, t] of Object.entries(m.hotcues ?? {})) {
        if (t == null || !(t >= 0)) continue;
        const beat = bpm ? Math.round((t - m.firstBeat) * bpm / 60) : null;
        out.push({ cueId: `hot_${slot}`, type: 'user', samplePosition: Math.round(t * sampleRate), sampleRate, beatPosition: beat, barPosition: beat == null ? null : Math.floor(beat / 4) + 1, phrasePosition: beat == null ? null : Math.floor(beat / 32) + 1, confidence: null });
    }
    return out.sort((a, b) => a.samplePosition - b.samplePosition);
}
export function cueRow(c: Cue, playbackRate = c.sampleRate): string {
    const at = playbackRate === c.sampleRate ? c.samplePosition : convertSamples(c.samplePosition, c.sampleRate, playbackRate);
    const sec = c.samplePosition / c.sampleRate, m = Math.floor(sec / 60);
    return `${c.cueId} (${c.type}): sample ${c.samplePosition} at ${c.sampleRate} Hz${playbackRate !== c.sampleRate ? `, ${at} at ${playbackRate} Hz` : ''}, ${m}:${(sec - m * 60).toFixed(3).padStart(6, '0')}, ${c.beatPosition == null ? 'beat ?' : 'beat ' + c.beatPosition}, ${c.barPosition == null ? 'bar ?' : 'bar ' + c.barPosition}, ${c.phrasePosition == null ? 'phrase ?' : 'phrase ' + c.phrasePosition}, ${pct(c.confidence)}`;
}

/* ---------- latency ---------- */
export interface LatencySnapshot { deviceId: string | null; deviceLabel: string | null; sampleRate: number; bufferFrames: number | null; deviceReportedMs: number; processingMs: number; measuredEndToEndMs: number | null; userOffsetMs: number; underruns: number | null; overruns: number | null; loadPct: number | null }
export interface LatencyView { rows: [string, string][]; compensationMs: number; status: string }
/** same arithmetic as LatencyModel.compensationMs() / status(): a measured end-to-end value replaces the estimate, the user offset is always added */
export function latencyView(s: LatencySnapshot): LatencyView {
    const base = s.measuredEndToEndMs !== null ? s.measuredEndToEndMs : s.deviceReportedMs + s.processingMs, comp = base + s.userOffsetMs;
    const status = s.measuredEndToEndMs !== null ? 'calibrated (measured)' : 'estimated only (not calibrated)';
    const buf = s.bufferFrames ? `${s.bufferFrames} frames, ${(s.bufferFrames / s.sampleRate * 1000).toFixed(1)} ms` : 'not exposed by this browser';
    const f1 = (v: number) => v.toFixed(1) + ' ms';
    return { compensationMs: comp, status, rows: [
        ['Audio device', s.deviceLabel || s.deviceId || 'default output'], ['Sample rate', `${s.sampleRate} Hz`], ['Buffer size', buf],
        ['Device-reported latency', f1(s.deviceReportedMs)], ['Estimated processing latency', f1(s.processingMs)], ['Measured end-to-end latency', s.measuredEndToEndMs === null ? 'not measured' : f1(s.measuredEndToEndMs)],
        ['Your calibration offset', f1(s.userOffsetMs)], ['Estimated output latency used for compensation', f1(comp)],
        ['Processing load', s.loadPct == null ? 'not measured' : s.loadPct.toFixed(0) + '%'], ['Underruns', s.underruns == null ? 'not counted in this build' : String(s.underruns)], ['Overruns', s.overruns == null ? 'not counted in this build' : String(s.overruns)], ['Calibration status', status],
    ] };
}
/** a snapshot from a Web Audio context: only what the browser reports. Everything else stays null or zero and the panel says so. */
export function snapshotFromContext(ctx: { sampleRate: number; baseLatency?: number; outputLatency?: number } | null | undefined, deviceLabel: string | null = null, userOffsetMs = 0): LatencySnapshot {
    return { deviceId: null, deviceLabel, sampleRate: ctx?.sampleRate ?? 0, bufferFrames: null, deviceReportedMs: ((ctx?.baseLatency ?? 0) + (ctx?.outputLatency ?? 0)) * 1000, processingMs: 0, measuredEndToEndMs: null, userOffsetMs, underruns: null, overruns: null, loadPct: null };
}

/* ---------- transition plan ---------- */
export interface PlanView { fields: [string, string][]; confidence: number | null }
/** the structured, explainable plan for one join, read from its spec and the two analysis objects (no value is invented: a missing one prints as unknown) */
export function planView(spec: TransitionSpec, a: AnalysisObject, b: AnalysisObject): PlanView {
    const bars = spec.lengthBeats / 4, startBar = Math.floor(spec.startBeatA / 4) + 1, bInBar = Math.floor(spec.bInBeat / 4) + 1, ca = a.beatgrid.confidence, cb = b.beatgrid.confidence;
    const conf = ca == null || cb == null ? null : Math.min(ca, cb), swap = spec.bassSwapBeat;
    const bpmA = a.tempo.value?.bpm, bpmB = b.tempo.value?.bpm, tempo = bpmA && bpmB ? `${bpmA.toFixed(1)} to ${bpmB.toFixed(1)} BPM, both played at ${spec.masterBpm.toFixed(1)}` : 'tempo unknown for one track';
    const key = a.key.value && b.key.value ? `${a.key.value.camelot} to ${b.key.value.camelot}` : 'key unknown for one track';
    const drums = a.mixRegions.value && b.mixRegions.value ? 'drum spans known in both tracks' : 'drum spans not known for one track';
    return { confidence: conf, fields: [
        ['From deck', a.name], ['To deck', b.name], ['Start cue', `bar ${startBar} of the outgoing track, beat ${Math.round(spec.startBeatA)}`], ['Target phrase', `bar ${bInBar} of the incoming track${(bInBar - 1) % 8 === 0 ? ', a phrase start' : ', not on an 8-bar phrase start'}`],
        ['Duration', `${bars} bars (${spec.lengthBeats} beats)`], ['Type', spec.kindTitle || spec.name || 'blend'],
        ['EQ and filter strategy', 'volume stays flat; the outgoing low, mid and high are cut by EQ over the blend, the incoming bands open'],
        ['Bass swap', swap === undefined ? 'follows the low curve, no single hand-off beat' : `beat ${swap} of ${spec.lengthBeats} (bar ${Math.floor(swap / 4) + 1})`],
        ['Confidence', conf == null ? 'unknown (no beat grid confidence)' : `${pct(conf)} (the weaker of the two beat grids)`],
        ['Why', `${tempo}; keys ${key}; ${drums}`],
    ] };
}

/* ---------- mix-engine plan (mix-engine v4: compat, confidence, bassSwap, explanation) ---------- */
/** the parts of the mix engine's MixPlan the panel reads (structural, so the panel does not import the engine) */
export interface MixPlanLike {
    sync: { startBarA: number; startBarB: number; bpmA: number; bpmB: number; rateB: number; maxBeatErrorMs: number; meanBeatErrorMs: number; windowOnDrumsA: boolean | null; windowOnDrumsB: boolean | null };
    order: string[]; predictedWorstDipDb: number | null; warnings: string[];
    compat: { key: { score: number | null; confidence: number | null; why: string }; energy: { score: number | null; confidence: number | null; why: string }; score: number | null };
    confidence: number; bassSwap: { beat: number; bar: number; sampleA: number }; explanation: string[];
}
const yn = (v: boolean | null) => (v === null ? 'unknown' : v ? 'yes' : 'no');
export function mixPlanView(p: MixPlanLike, nameA = 'outgoing', nameB = 'incoming'): { fields: [string, string][]; warnings: string[] } {
    const s = p.sync, sc = (x: number | null) => (x === null ? 'not scored' : x.toFixed(2));
    return { warnings: p.warnings, fields: [
        ['From deck', nameA], ['To deck', nameB], ['Start cue', `bar ${s.startBarA} of ${nameA}, bar ${s.startBarB} of ${nameB}`], ['Duration', '64 bars'],
        ['Tempo', `${s.bpmA.toFixed(2)} and ${s.bpmB.toFixed(2)} BPM, ${nameB} at ${s.rateB.toFixed(4)}x`],
        ['Measured beat error', `max ${s.maxBeatErrorMs.toFixed(1)} ms, mean ${s.meanBeatErrorMs.toFixed(1)} ms over the window`],
        ['Window on drums', `${nameA}: ${yn(s.windowOnDrumsA)}, ${nameB}: ${yn(s.windowOnDrumsB)}`],
        ['EQ strategy', `${nameA} leaves ${p.order.join(', then ')} by EQ cuts only; volume stays flat`],
        ['Bass swap', `bar ${p.bassSwap.bar} (beat ${p.bassSwap.beat}), ${nameA} sample ${p.bassSwap.sampleA}`],
        ['Key', `${sc(p.compat.key.score)}: ${p.compat.key.why}`], ['Energy', `${sc(p.compat.energy.score)}: ${p.compat.energy.why}`],
        ['Predicted worst level dip', p.predictedWorstDipDb === null ? 'not predicted (no audio given)' : `${p.predictedWorstDipDb.toFixed(1)} dB`],
        ['Confidence', `${pct(p.confidence)} (weakest tempo or beat grid of the two)`], ['Why', p.explanation.join('; ')],
    ] };
}
