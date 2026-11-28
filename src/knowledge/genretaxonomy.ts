// R24 Genre library: the taxonomy Gate 31 files genres under.
// SOURCE: https://www.chosic.com/list-of-music-genres/ (read 2026-11-28 from the page's own lists): 17 parent categories, 8282 sub-genres,
// each parent's list sorted by popularity (Spotify-API-derived tags, grouped by Chosic's own algorithm, per the page's text).
// WHAT THE PAGE DOES NOT STATE: tempo, rhythm or any audio trait per genre. Nothing here claims a BPM range from the source.
// MINE (not from the source, marked): FAMILY_TO_CHOSIC and the folder helpers. Names are the page's own tags (lower case, as listed).
import raw from './data/chosic-genres.json';

export const CHOSIC_SOURCE = 'https://www.chosic.com/list-of-music-genres/';
export const TAXONOMY: Record<string, string[]> = raw as Record<string, string[]>;
export const PARENTS: string[] = Object.keys(TAXONOMY);

const norm = (s: string) => s.toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
let index: Map<string, string[]> | null = null;
function idx() {
    if (index) return index;
    index = new Map();
    for (const p of PARENTS) for (const g of TAXONOMY[p]) {
        const k = norm(g); const a = index.get(k);
        if (a) { if (!a.includes(p)) a.push(p); } else index.set(k, [p]);
    }
    return index;
}
/** is this name a tag in the library (exact tag, case and spacing ignored) */
export function isKnownGenre(name: string): boolean { return idx().has(norm(name)); }
/** parent categories that list this tag. A tag can sit under more than one parent in the source. */
export function parentsOf(name: string): string[] { return idx().get(norm(name)) ?? []; }
/** popularity position inside one parent list (0 = most popular), or -1 */
export function popularityRank(parent: string, name: string): number { return (TAXONOMY[parent] ?? []).findIndex(g => norm(g) === norm(name)); }
/** the library tags a free-text genre (a file tag) matches: exact tag first, otherwise the longest library tag contained in the text as whole words */
export function matchTag(text: string | undefined): string | null {
    const t = norm(text || ''); if (!t) return null;
    if (idx().has(t)) return t;
    let best: string | null = null;
    for (const k of idx().keys()) {
        if (k.length < 4 || k.length <= (best?.length ?? 0)) continue;
        if ((' ' + t + ' ').includes(' ' + k + ' ')) best = k;
    }
    return best;
}
/** MINE, not from the source: our coarse tempo/kick families to the library's parent. Only used to file an estimate. */
export const FAMILY_TO_CHOSIC: Record<string, string> = { house: 'Electronic', techno: 'Electronic', trance: 'Electronic', 'drum and bass': 'Electronic', dubstep: 'Electronic', 'hip-hop': 'Hip Hop', pop: 'Pop' };
/** MINE: the library tag a family is filed under inside Electronic (all of these are tags on the page). */
export const FAMILY_TAG: Record<string, string> = { house: 'house', techno: 'techno', trance: 'trance', 'drum and bass': 'drum and bass', dubstep: 'dubstep', 'hip-hop': 'hip hop', pop: 'pop' };
/** folder path for filing a track: Parent / tag. Estimates are filed by the tag only when the tag is in the library, else under the parent alone. */
export function folderFor(tagOrFamily: string): { parent: string; tag: string | null; path: string } | null {
    const tag = matchTag(tagOrFamily) ?? matchTag(FAMILY_TAG[tagOrFamily] ?? '');
    if (tag) { const p = parentsOf(tag)[0]; return { parent: p, tag, path: p + '/' + tag }; }
    const p = FAMILY_TO_CHOSIC[tagOrFamily]; return p ? { parent: p, tag: null, path: p } : null;
}
