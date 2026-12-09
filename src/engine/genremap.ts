// Genre to transition map. STARTING POINT ONLY: these numbers are a first draft from general DJ practice plus the research notes (tempo gap, vocal and bass rules);
// the research PDF itself has no per-genre rules. Ibrahim tunes them by ear. They are soft weights on the Auto Pick score, never a filter, and the genre is an on-device estimate.
// Override any value at runtime with localStorage g31-genremap = {"house":{"kinds":{"cue-cut":1.2},"maxBars":8}}.
import type { Kind } from './seamless';
import { familyOf, type Family, type Genre } from './genre';

export interface GenreSettings {
    /** weight per transition kind (1 = neutral) */
    kinds: Record<Kind, number>;
    /** blends longer than this many bars are weighted down a little */
    maxBars: number;
    /** suggested effect plugins for this genre (information shown in the pick reasons) */
    effects: string[];
}
const K = (outroIntro: number, mainMain: number, breakdownDrop: number, cueCut: number, energySwap: number, mashup: number, echoOut = 0.95): Record<Kind, number> =>
    ({ 'outro-intro': outroIntro, 'main-main': mainMain, 'breakdown-drop': breakdownDrop, 'cue-cut': cueCut, 'energy-swap': energySwap, mashup, 'echo-out': echoOut });

export const GENRE_MAP: Record<Family, GenreSettings> = {
    'house': { kinds: K(1.1, 1.1, 1.0, 0.8, 1.0, 0.9), maxBars: 32, effects: ['Bass Swap', 'Filter Sweep', 'Echo Out'] },
    'techno': { kinds: K(1.05, 1.1, 1.0, 0.75, 1.1, 0.85), maxBars: 32, effects: ['Bass Swap', 'Filter Sweep', 'Reverb Wash'] },
    'trance': { kinds: K(1.1, 1.0, 1.15, 0.7, 0.95, 0.8), maxBars: 32, effects: ['Reverb Wash', 'Filter Sweep', 'Bass Swap'] },
    'drum and bass': { kinds: K(0.95, 1.05, 1.15, 1.0, 1.0, 0.85), maxBars: 16, effects: ['Bass Swap', 'Echo Out', 'Filter Sweep'] },
    'hip-hop': { kinds: K(0.9, 0.9, 0.85, 1.15, 1.0, 1.1), maxBars: 8, effects: ['Echo Out', 'Tape Stop', 'Beat Repeat'] },
    'dubstep': { kinds: K(0.9, 0.95, 1.15, 1.05, 0.95, 0.85), maxBars: 16, effects: ['Reverb Wash', 'Echo Out', 'Filter Sweep'] },
    'pop': { kinds: K(1.1, 1.0, 0.9, 0.9, 1.05, 1.0), maxBars: 16, effects: ['Echo Out', 'Filter Sweep', 'Bass Swap'] },
};

function overrides(): Partial<Record<Family, Partial<GenreSettings>>> {
    try { return typeof localStorage !== 'undefined' ? JSON.parse(localStorage.getItem('g31-genremap') || '{}') || {} : {}; } catch { return {}; }
}
export function settingsFor(f: Family): GenreSettings {
    const base = GENRE_MAP[f], o = overrides()[f];
    return o ? { kinds: { ...base.kinds, ...(o.kinds || {}) }, maxBars: o.maxBars ?? base.maxBars, effects: o.effects ?? base.effects } : base;
}
/** soft score factor for a transition kind and length out of the outgoing track's genre; 1 when the genre is unknown. The note says what was applied. */
export function genreKindFactor(kind: Kind, bars: number, outgoing?: Genre): { factor: number; note: string | null } {
    const fam = familyOf(outgoing?.name); if (!outgoing || !fam) return { factor: 1, note: null };
    const s = settingsFor(fam), c = Math.max(0.3, Math.min(1, outgoing.confidence));
    const w = 1 + (s.kinds[kind] - 1) * c, len = bars > s.maxBars ? 1 - 0.1 * c : 1, factor = w * len;
    if (Math.abs(factor - 1) < 0.02) return { factor: 1, note: null };
    return { factor, note: `${fam} (estimate): ${factor > 1 ? 'suits' : 'less typical for'} this kind${len < 1 ? ', long blend' : ''}` };
}

/** usual tempo range per family, for suggesting a set BPM. Draft numbers from general DJ practice, not measured. */
export const GENRE_BPM: Record<Family, [number, number]> = {
    'house': [118, 132], 'techno': [124, 140], 'trance': [130, 145], 'drum and bass': [165, 180], 'hip-hop': [78, 100], 'dubstep': [136, 150], 'pop': [100, 130],
};
/** Suggested set BPM from the first track: its own tempo, moved by a factor of 2 only when that lands inside its genre's usual range (a detector halving or doubling). Never changes a set the user already tuned. */
export function suggestSetBpm(bpm: number, genre?: Genre): { bpm: number; family: Family | null } {
    const fam = familyOf(genre?.name); const own = Math.round(bpm);
    if (!(bpm > 0)) return { bpm: 120, family: fam };
    if (!fam) return { bpm: own, family: null };
    const [lo, hi] = GENRE_BPM[fam];
    if (bpm >= lo - 3 && bpm <= hi + 3) return { bpm: own, family: fam };
    for (const c of [bpm * 2, bpm / 2]) if (c >= lo && c <= hi) return { bpm: Math.round(c), family: fam };
    return { bpm: own, family: fam };
}
