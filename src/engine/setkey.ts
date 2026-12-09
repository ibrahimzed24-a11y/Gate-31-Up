// Set key: Camelot wheel <-> root note, and the semitone shift between two keys.
// Roots use C=0. Standard wheel: 8A = A minor (9), 8B = C major (0).
const A_ROOTS = [8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6, 1]; // 1A..12A (minor)
const B_ROOTS = [11, 6, 1, 8, 3, 10, 5, 0, 7, 2, 9, 4]; // 1B..12B (major)

export const CAMELOT_KEYS: string[] = [
    ...A_ROOTS.map((_, i) => `${i + 1}A`),
    ...B_ROOTS.map((_, i) => `${i + 1}B`),
];

/** root note of a Camelot key (C=0), or null when the key is unknown */
export function camelotRoot(camelot: string): number | null {
    const m = /^(\d{1,2})([AB])$/i.exec((camelot || '').trim());
    if (!m) return null;
    const n = parseInt(m[1], 10);
    if (n < 1 || n > 12) return null;
    return (m[2].toUpperCase() === 'A' ? A_ROOTS : B_ROOTS)[n - 1];
}

/**
 * Semitone shift that moves a track from one Camelot key to another, in -6..+6
 * (shortest path; a tritone tie goes up). Only the root moves: a minor track
 * shifted into a major set key keeps its own mode, like hardware key shift.
 * Returns null when either key is unknown (no shift applied then).
 */
export function keyDeltaSemis(fromCamelot: string, toCamelot: string): number | null {
    const a = camelotRoot(fromCamelot), b = camelotRoot(toCamelot);
    if (a === null || b === null) return null;
    let d = (b - a) % 12;
    if (d > 6) d -= 12;
    if (d < -6) d += 12;
    return d;
}

/** move a Camelot key by whole semitones, keeping its mode (A stays minor, B stays major); null when unknown */
export function stepCamelot(camelot: string, semis: number): string | null {
    const m = /^(\d{1,2})([AB])$/i.exec((camelot || '').trim());
    if (!m) return null;
    const root = camelotRoot(camelot); if (root === null) return null;
    const target = ((root + semis) % 12 + 12) % 12;
    const roots = m[2].toUpperCase() === 'A' ? A_ROOTS : B_ROOTS;
    const idx = roots.indexOf(target);
    return idx < 0 ? null : `${idx + 1}${m[2].toUpperCase()}`;
}

/**
 * What the deck is actually playing after a set-key shift. A pitch shift moves the root and keeps the mode, so a
 * minor track shifted into a major set key lands on a minor key, not on the set key: the deck must say the key it
 * is really in. modeKept is true when the result is not the set key for that reason.
 */
export function keyShift(camelot: string, setKey: string): { semis: number; to: string; modeKept: boolean } | null {
    const semis = keyDeltaSemis(camelot, setKey);
    if (semis === null) return null;
    const to = stepCamelot(camelot, semis);
    if (!to) return null;
    return { semis, to, modeKept: to !== setKey };
}
