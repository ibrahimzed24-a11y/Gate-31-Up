import type { AnalysisObject } from '../core/analysisobject';
export interface CompatPart { score: number | null; confidence: number | null; why: string }
export interface Compat { key: CompatPart; energy: CompatPart; /** mean of the available scores, null when none could be scored */ score: number | null; /** the weakest confidence among scored parts, null when none */ confidence: number | null; notes: string[] }
/** Camelot wheel distance rule: same = 1.0; neighbour on the wheel (+-1 number) or relative key (same number, other letter) = 0.9; +-2 numbers = 0.6; same number +-1 other letter = 0.4; else 0.1 (clash) */
export function camelotScore(a: string, b: string): { score: number; why: string } | null {
    const p = (s: string) => { const m = /^(\d{1,2})([AB])$/.exec(s.trim().toUpperCase()); return m ? { n: +m[1], l: m[2] } : null; };
    const x = p(a), y = p(b); if (!x || !y || x.n < 1 || x.n > 12 || y.n < 1 || y.n > 12) return null;
    const d = Math.min((x.n - y.n + 12) % 12, (y.n - x.n + 12) % 12), same = x.l === y.l;
    if (d === 0 && same) return { score: 1, why: `same key ${a}` };
    if (d === 0) return { score: 0.9, why: `relative keys ${a} / ${b}` };
    if (d === 1 && same) return { score: 0.9, why: `neighbours on the Camelot wheel ${a} / ${b}` };
    if (d === 2 && same) return { score: 0.6, why: `two steps apart ${a} / ${b}` };
    if (d === 1) return { score: 0.4, why: `one step and the other mode ${a} / ${b}` };
    return { score: 0.1, why: `keys clash ${a} / ${b}` };
}
/** energy: loudness gap in LUFS from the analysis objects (the only measured energy figure the analyzer gives today). 0 dB gap = 1.0, 6 dB or more = 0. */
export function energyScore(a: AnalysisObject, b: AnalysisObject): CompatPart {
    const la = a.energy.value?.lufs, lb = b.energy.value?.lufs;
    if (la == null || lb == null) return { score: null, confidence: null, why: 'loudness not measured on both tracks' };
    const gap = Math.abs(la - lb); return { score: Math.max(0, 1 - gap / 6), confidence: Math.min(a.energy.confidence ?? 0.6, b.energy.confidence ?? 0.6), why: `loudness gap ${gap.toFixed(1)} LU` };
}
export function compatibility(a: AnalysisObject, b: AnalysisObject): Compat {
    const notes: string[] = [];
    let key: CompatPart;
    if (a.key.value && b.key.value) { const k = camelotScore(a.key.value.camelot, b.key.value.camelot); key = k ? { score: k.score, confidence: Math.min(a.key.confidence ?? 0.6, b.key.confidence ?? 0.6), why: k.why } : { score: null, confidence: null, why: 'Camelot code not readable' }; }
    else key = { score: null, confidence: null, why: 'key not measured on both tracks' };
    const energy = energyScore(a, b), parts = [key, energy].filter((p) => p.score != null);
    if (key.score != null && key.score < 0.5) notes.push('key clash: 64 bars of both tracks together will sound off, shift one key or pick another pair');
    if (energy.score != null && energy.score < 0.5) notes.push('large loudness gap between the tracks');
    if (!parts.length) notes.push('no key or energy data: compatibility unknown, not assumed good');
    return { key, energy, score: parts.length ? parts.reduce((s, p) => s + (p.score as number), 0) / parts.length : null, confidence: parts.length ? Math.min(...parts.map((p) => p.confidence as number)) : null, notes };
}
