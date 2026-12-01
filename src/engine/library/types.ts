import type { AnalysisObject } from '../core/analysisobject';
import type { Loop } from '../loops/loop';

export const LIBRARY_SCHEMA_VERSION = 1;
/** same shape as native/src/engine/cues.js makeCue(); positions are integer samples on the decoded SOURCE timeline */
export interface CueRecord {
    cueId: string; type: string; samplePosition: number; sampleRate: number;
    beatPosition: number | null; barPosition: number | null; phrasePosition: number | null;
    channelRef: number; confidence: number | null;
    /** meta.origin: 'auto' (generated, replaced on re-analysis) or 'manual' (user made or edited, always kept) */
    meta: { origin?: 'auto' | 'manual'; label?: string; [k: string]: unknown };
}
export interface GenreScore { id: string; name: string; confidence: number }
export interface GenreData {
    primary: GenreScore; secondary: GenreScore[]; subgenre: GenreScore | null;
    characteristics: string[]; evidence: string[]; classificationVersion: string;
    /** false when the id is not in the taxonomy yet */ inTaxonomy: boolean;
}
export interface SavedLoop extends Loop { label?: string }
export interface TrackRecord {
    id: string; schema: number;
    file: { path: string; name: string; sizeBytes: number; mtimeMs: number };
    audio: { sampleRate: number; durationSamples: number; channels: number };
    tags: { title?: string; artist?: string; album?: string };
    /** null until the analyzer has run; stored verbatim, never edited by the library */
    analysis: AnalysisObject | null;
    genre: GenreData | null;
    /** the user fixed the beat grid by hand; re-analysis must not overwrite it */
    gridLockedByUser: boolean;
    cues: CueRecord[]; loops: SavedLoop[]; crates: string[];
    addedAt: number; updatedAt: number;
}
export interface LibraryJSON { schema: number; savedAt: number; tracks: TrackRecord[]; crates: string[] }
