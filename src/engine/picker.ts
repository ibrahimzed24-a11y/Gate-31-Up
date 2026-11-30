// Transition picker: one of the listed shapes and a length, built as mixer automation lanes (the same data the preview and the WAV export play).
import { startShape, START_SHAPE_LABELS, type StartShapeKind } from './lanes';
import type { TransitionSpec } from './studio';

/** Ibrahim 11:01 PM: Blend and Bass swap are ONE choice (volumes cross, bass changes hands in the middle). The picker shows it once, as Blend; the 'bassSwap' lanes stay in the engine, identical, for old specs and tests. */
export const PICK_KINDS: StartShapeKind[] = ['blend', 'filterBlend', 'echoOut', 'loopBuild'];
/** an old spec built as Bass swap shows as the combined Blend */
export const shownKind = (k: StartShapeKind | null | undefined): StartShapeKind | null => (k === 'bassSwap' ? 'blend' : k ?? null);
/** lengths in beats: 8, 16, 32 for every shape; Blend and Bass swap also 16 and 32 BARS (64 and 128 beats) */
export const BEAT_LENGTHS = [8, 16, 32] as const;
export const BAR_LENGTHS_BEATS = [64, 128] as const;
export const lengthsFor = (kind: StartShapeKind): number[] => (kind === 'blend' || kind === 'bassSwap' ? [...BEAT_LENGTHS, ...BAR_LENGTHS_BEATS] : [...BEAT_LENGTHS]);
export const lengthLabel = (beats: number): string => (beats >= 64 ? `${beats / 4} bars` : `${beats} beats`);
export const pickLabel = (kind: StartShapeKind): string => START_SHAPE_LABELS[kind];

/** can this length run here? A needs `beats` left from the start beat; B needs `beats` from its entry beat. */
export function lengthFits(beats: number, startBeatA: number, bInBeat: number, aBeatsTotal: number, bBeatsTotal: number): { ok: boolean; why: string } {
    if (startBeatA + beats > aBeatsTotal) return { ok: false, why: `Track A has ${Math.max(0, Math.floor(aBeatsTotal - startBeatA))} beats left from the start, ${lengthLabel(beats)} needs ${beats}` };
    if (bInBeat + beats > bBeatsTotal) return { ok: false, why: `Track B has ${Math.max(0, Math.floor(bBeatsTotal - bInBeat))} beats from its entry, ${lengthLabel(beats)} needs ${beats}` };
    return { ok: true, why: '' };
}

/** the spec with this shape and length: lanes replace the old curves, so preview and export play exactly the picked shape */
export function applyPick(spec: TransitionSpec, kind: StartShapeKind, beats: number): TransitionSpec {
    if (!lengthsFor(kind).includes(beats)) throw new Error(`${kind} cannot be ${beats} beats`);
    return { ...spec, lengthBeats: beats, slideBeats: 0, version: 2, lanes: startShape(kind, beats), pickKind: kind, name: `${pickLabel(kind)} ${lengthLabel(beats)}` };
}
