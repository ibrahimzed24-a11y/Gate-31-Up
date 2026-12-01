export interface Camelot { n: number; letter: 'A' | 'B' }
export function parseCamelot(s: string | undefined | null): Camelot | null {
    const m = /^(1[0-2]|[1-9])([AB])$/i.exec((s ?? '').trim()); return m ? { n: +m[1], letter: m[2].toUpperCase() as 'A' | 'B' } : null;
}
/** Harmonic neighbours: same key, one step around the wheel, or the relative major/minor */
export function camelotCompatible(a: string, b: string): boolean {
    const x = parseCamelot(a), y = parseCamelot(b); if (!x || !y) return false;
    if (x.n === y.n) return true;
    const d = Math.abs(x.n - y.n); return x.letter === y.letter && (d === 1 || d === 11);
}
export const camelotSortKey = (s: string | undefined | null): number => { const c = parseCamelot(s); return c ? c.n * 2 + (c.letter === 'B' ? 1 : 0) : 1e9; };
