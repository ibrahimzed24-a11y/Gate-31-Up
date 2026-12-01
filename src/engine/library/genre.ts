// Structured genre data with stable ids. The taxonomy is a registry the app can extend at runtime; the DJ engine
// only ever sees ids, so adding genres never touches engine code. This file does not classify audio: it normalises
// what the analyzers report into the stored shape and records honestly what it could not know.
import type { AnalysisObject } from '../core/analysisobject';
import type { GenreData, GenreScore } from './types';

export interface TaxonomyEntry { id: string; name: string; parent?: string; aliases?: string[] }
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export class GenreTaxonomy {
    private byId = new Map<string, TaxonomyEntry>(); private byAlias = new Map<string, string>();
    constructor(entries: TaxonomyEntry[] = DEFAULT_ENTRIES) { for (const e of entries) this.register(e); }
    register(e: TaxonomyEntry) {
        if (slug(e.id) !== e.id) throw new RangeError(`genre id "${e.id}" must be a lowercase slug`);
        if (this.byId.has(e.id)) throw new RangeError(`genre id "${e.id}" already registered`);
        if (e.parent && !this.byId.has(e.parent)) throw new RangeError(`unknown parent genre "${e.parent}"`);
        this.byId.set(e.id, e); this.byAlias.set(e.id, e.id); this.byAlias.set(slug(e.name), e.id);
        for (const a of e.aliases ?? []) this.byAlias.set(slug(a), e.id);
    }
    get(id: string) { return this.byId.get(id); }
    /** name or alias to a stable id; null when unknown */
    resolve(name: string): string | null { return this.byAlias.get(slug(name)) ?? null; }
    score(name: string, confidence: number): { score: GenreScore; inTaxonomy: boolean } {
        const id = this.resolve(name), c = Math.max(0, Math.min(1, confidence));
        if (id) return { score: { id, name: this.byId.get(id)!.name, confidence: c }, inTaxonomy: true };
        return { score: { id: slug(name) || 'unknown', name, confidence: c }, inTaxonomy: false };
    }
}
export const DEFAULT_ENTRIES: TaxonomyEntry[] = [
    { id: 'house', name: 'House' }, { id: 'techno', name: 'Techno' }, { id: 'trance', name: 'Trance' },
    { id: 'drum_and_bass', name: 'Drum & Bass', aliases: ['dnb', 'drum and bass'] }, { id: 'hip_hop', name: 'Hip Hop', aliases: ['hip-hop', 'rap'] },
    { id: 'ambient', name: 'Ambient' }, { id: 'downtempo', name: 'Downtempo' }, { id: 'electro', name: 'Electro' }, { id: 'pop', name: 'Pop' },
    { id: 'deep_house', name: 'Deep House', parent: 'house' }, { id: 'progressive_house', name: 'Progressive House', parent: 'house' },
    { id: 'tech_house', name: 'Tech House', parent: 'house' }, { id: 'melodic_techno', name: 'Melodic Techno', parent: 'techno' },
    { id: 'minimal_techno', name: 'Minimal Techno', parent: 'techno' }, { id: 'peak_time_techno', name: 'Peak Time Techno', parent: 'techno' },
];
export const defaultTaxonomy = new GenreTaxonomy();

/** analysis-object genre part to the stored structure. Secondary genres and characteristics stay empty: the analyzer does not produce them yet. */
export function genreFromAnalysis(o: AnalysisObject, tax: GenreTaxonomy = defaultTaxonomy): GenreData | null {
    const g = o.genre; if (!g.value) return null;
    const { score, inTaxonomy } = tax.score(g.value.primary, g.confidence ?? 0);
    const sub = g.value.subGenres.map((n) => tax.score(n, g.confidence ?? 0));
    return { primary: score, secondary: [], subgenre: sub[0]?.score ?? null, characteristics: [], evidence: [...g.value.evidence], classificationVersion: g.value.classifierVersion, inTaxonomy };
}
export function validateGenre(g: GenreData): string[] {
    const e: string[] = [], chk = (s: GenreScore, w: string) => { if (!s.id) e.push(`${w}: missing id`); if (!(s.confidence >= 0 && s.confidence <= 1)) e.push(`${w}: confidence out of 0..1`); };
    chk(g.primary, 'primary'); g.secondary.forEach((s, i) => chk(s, `secondary[${i}]`)); if (g.subgenre) chk(g.subgenre, 'subgenre');
    if (!g.classificationVersion) e.push('missing classificationVersion');
    return e;
}
