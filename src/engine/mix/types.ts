// Mix engine types. Pure data, no DOM, no audio graph, no network. Curves are dB per beat (gain lanes are linear 0..1).
export const MIX_BARS = 64, BEATS_PER_BAR = 4, MIX_BEATS = MIX_BARS * BEATS_PER_BAR;
/** a cut is an EQ move only: -60 dB counts as closed */
export const CUT_DB = -60;
export type Band = 'low' | 'mid' | 'high';
export interface CurvePoint { beat: number; v: number }
export interface BandLanes { low: CurvePoint[]; mid: CurvePoint[]; high: CurvePoint[] }
export interface MixCurves {
    /** linear gain, constant 1 on both decks: the mix never uses volume to hide a track */
    gainA: CurvePoint[]; gainB: CurvePoint[];
    eqA: BandLanes; eqB: BandLanes;
}
export interface BeatBands { low: number[]; mid: number[]; high: number[] }
/** per-beat mean product of A's and B's band signals (signed): the cross term that makes two aligned kicks add in amplitude, not power */
export interface CrossBands { low: number[]; mid: number[]; high: number[] }
export interface MixSyncPlan {
    /** B plays at rate rateB relative to its own speed so its tempo equals A's */
    rateB: number; bpmA: number; bpmB: number; foldedB: 'none' | 'half' | 'double';
    startSampleA: number; startSampleB: number; sampleRate: number;
    startBarA: number; startBarB: number;
    /** worst gap between each A beat and the matching B beat over the whole 64 bars, in ms, from the measured grids */
    maxBeatErrorMs: number; meanBeatErrorMs: number;
    windowOnDrumsA: boolean | null; windowOnDrumsB: boolean | null;
}
export interface MixPlan {
    ok: true; sync: MixSyncPlan; curves: MixCurves; order: Band[]; cutStartBeats: number[]; cutEndBeats: number[];
    /** predicted summed level from the band energies; null when no audio was given */
    predictedWorstDipDb: number | null; warnings: string[];
    /** key / energy compatibility with its confidence; score null when nothing could be scored */
    compat: import('./compat').Compat;
    /** grid confidence of the weaker track, 0..1 */
    confidence: number;
    /** where A's bass leaves (middle of its low cut), in the 64-bar window and in A's source samples */
    bassSwap: { beat: number; bar: number; sampleA: number };
    /** short plain-words reasons for the choices */
    explanation: string[];
}
export interface MixRefusal { ok: false; reason: string }
