// Loop model. start/end are integer samples on the decoded source timeline (end exclusive), so a loop never drifts
// when tempo changes: its musical location is fixed, only the time it takes to play changes.
import { BeatMap } from './beatmap';

export interface Loop {
    id: string; startSample: number; endSample: number; sampleRate: number;
    /** length in beats when the loop was made on the grid, else null (free loop) */
    beats: number | null; origin: 'beat' | 'manual';
}
export const BEAT_LOOP_LENGTHS = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32] as const;
export const MIN_LOOP_SAMPLES = 16;

export function validateLoop(l: Loop, durationSamples?: number): string[] {
    const e: string[] = [];
    if (!Number.isInteger(l.startSample) || l.startSample < 0) e.push('startSample must be a non-negative integer');
    if (!Number.isInteger(l.endSample)) e.push('endSample must be an integer');
    if (!Number.isInteger(l.sampleRate) || l.sampleRate <= 0) e.push('sampleRate must be a positive integer');
    if (e.length) return e;
    if (l.endSample - l.startSample < MIN_LOOP_SAMPLES) e.push(`loop shorter than ${MIN_LOOP_SAMPLES} samples`);
    if (durationSamples !== undefined && l.endSample > durationSamples) e.push('loop ends after the end of the track');
    return e;
}
function mk(id: string, s: number, en: number, sr: number, beats: number | null, origin: Loop['origin'], dur?: number): Loop {
    const l: Loop = { id, startSample: s, endSample: en, sampleRate: sr, beats, origin };
    const err = validateLoop(l, dur); if (err.length) throw new RangeError(`invalid loop: ${err.join('; ')}`);
    return l;
}
/** beat loop: starts on the beat nearest `anchorSample` (or exactly there when snap is false), lasts `beats` beats of the map */
export function makeBeatLoop(id: string, map: BeatMap, anchorSample: number, beats: number, opts: { snap?: boolean; durationSamples?: number } = {}): Loop {
    if (!(beats > 0)) throw new RangeError('beats must be positive');
    const snap = opts.snap !== false;
    const start = snap ? map.nearestBeatSample(anchorSample) : anchorSample;
    const startBeat = map.beatAtSample(start);
    return mk(id, start, map.sampleAtBeat(startBeat + beats), map.sampleRate, beats, 'beat', opts.durationSamples);
}
/** manual loop-in / loop-out; with a map and snap, both points land on beats */
export function makeManualLoop(id: string, inSample: number, outSample: number, sampleRate: number, opts: { map?: BeatMap; snap?: boolean; durationSamples?: number } = {}): Loop {
    let a = inSample, b = outSample;
    if (opts.map && opts.snap) { a = opts.map.nearestBeatSample(a); b = opts.map.nearestBeatSample(b); }
    return mk(id, a, b, sampleRate, null, 'manual', opts.durationSamples);
}
const lenOf = (l: Loop) => l.endSample - l.startSample;
/** halve: beat loops keep their start and take half the beats; free loops halve the sample length */
export function halveLoop(l: Loop, map?: BeatMap): Loop {
    if (l.beats !== null && map) return makeBeatLoop(l.id, map, l.startSample, l.beats / 2, { snap: false });
    return mk(l.id, l.startSample, l.startSample + Math.floor(lenOf(l) / 2), l.sampleRate, l.beats === null ? null : l.beats / 2, l.origin);
}
export function doubleLoop(l: Loop, map?: BeatMap, durationSamples?: number): Loop {
    if (l.beats !== null && map) return makeBeatLoop(l.id, map, l.startSample, l.beats * 2, { snap: false, durationSamples });
    return mk(l.id, l.startSample, l.startSample + lenOf(l) * 2, l.sampleRate, l.beats === null ? null : l.beats * 2, l.origin, durationSamples);
}
/** move forward/back by whole loop lengths (beat loops follow the grid, so variable tempo stays correct) */
export function moveLoop(l: Loop, dir: 1 | -1, map?: BeatMap, durationSamples?: number): Loop {
    if (l.beats !== null && map) return makeBeatLoop(l.id, map, map.sampleAtBeat(map.beatAtSample(l.startSample) + dir * l.beats), l.beats, { snap: false, durationSamples });
    const d = lenOf(l) * dir;
    return mk(l.id, l.startSample + d, l.endSample + d, l.sampleRate, l.beats, l.origin, durationSamples);
}
/** convert to another source rate (exact rational math, round half up); the musical location is unchanged */
export function convertLoop(l: Loop, toRate: number): Loop {
    const c = (p: number) => { const n = BigInt(p) * BigInt(toRate), d = BigInt(l.sampleRate); return Number((2n * n + d) / (2n * d)); };
    return mk(l.id, c(l.startSample), c(l.endSample), toRate, l.beats, l.origin);
}
