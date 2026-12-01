// Normalised genre taxonomy with stable ids. Extend by adding rows here; the classifier model lists which ids it can actually predict.
export interface GenreNode { id: string; name: string; family: FamilyId; /** label used by the Beatport-style GiantSteps annotation, for evaluation only */ beatport?: string }
export type FamilyId = 'house' | 'techno' | 'trance' | 'bass' | 'breaks' | 'downtempo' | 'dance_pop' | 'hard' | 'urban' | 'other';
export const FAMILY_NAMES: Record<FamilyId, string> = { house: 'House', techno: 'Techno', trance: 'Trance', bass: 'Bass and Drum and Bass', breaks: 'Breaks', downtempo: 'Electronica and Downtempo', dance_pop: 'Indie Dance and Pop', hard: 'Hard Dance', urban: 'Hip-Hop, Funk and Reggae', other: 'Other' };
export const TAXONOMY: GenreNode[] = [
    { id: 'progressive_house', name: 'Progressive House', family: 'house', beatport: 'progressive-house' },
    { id: 'tech_house', name: 'Tech House', family: 'house', beatport: 'tech-house' },
    { id: 'deep_house', name: 'Deep House', family: 'house', beatport: 'deep-house' },
    { id: 'electro_house', name: 'Electro House', family: 'house', beatport: 'electro-house' },
    { id: 'house', name: 'House', family: 'house', beatport: 'house' },
    { id: 'techno', name: 'Techno', family: 'techno', beatport: 'techno' },
    { id: 'minimal', name: 'Minimal', family: 'techno', beatport: 'minimal' },
    { id: 'trance', name: 'Trance', family: 'trance', beatport: 'trance' },
    { id: 'psy_trance', name: 'Psy-Trance', family: 'trance', beatport: 'psy-trance' },
    { id: 'drum_and_bass', name: 'Drum and Bass', family: 'bass', beatport: 'drum-and-bass' },
    { id: 'dubstep', name: 'Dubstep', family: 'bass', beatport: 'dubstep' },
    { id: 'glitch_hop', name: 'Glitch Hop', family: 'bass', beatport: 'glitch-hop' },
    { id: 'breaks', name: 'Breaks', family: 'breaks', beatport: 'breaks' },
    { id: 'electronica', name: 'Electronica', family: 'downtempo', beatport: 'electronica' },
    { id: 'chill_out', name: 'Chill Out', family: 'downtempo', beatport: 'chill-out' },
    { id: 'indie_dance_nu_disco', name: 'Indie Dance / Nu Disco', family: 'dance_pop', beatport: 'indie-dance nu-disco' },
    { id: 'pop_rock', name: 'Pop / Rock', family: 'dance_pop', beatport: 'pop rock' },
    { id: 'hard_dance', name: 'Hard Dance', family: 'hard', beatport: 'hard-dance' },
    { id: 'hardcore_hard_techno', name: 'Hardcore / Hard Techno', family: 'hard', beatport: 'hardcore hard-techno' },
    { id: 'hip_hop', name: 'Hip-Hop', family: 'urban', beatport: 'hip-hop' },
    { id: 'funk_rnb', name: 'Funk / R&B', family: 'urban', beatport: 'funk r&b' },
    { id: 'reggae_dub', name: 'Reggae / Dub', family: 'urban', beatport: 'reggae dub' },
];
export const byId = (id: string) => TAXONOMY.find((g) => g.id === id);
export const idFromBeatport = (label: string) => TAXONOMY.find((g) => g.beatport === label.trim().toLowerCase())?.id ?? null;
/** mapping to the 7 families the existing transition map (src/engine/genre.ts) understands; null = no equivalent */
export const LEGACY_FAMILY: Record<string, 'house' | 'techno' | 'trance' | 'drum and bass' | 'hip-hop' | 'dubstep' | 'pop' | null> = {
    progressive_house: 'house', tech_house: 'house', deep_house: 'house', electro_house: 'house', house: 'house', techno: 'techno', minimal: 'techno', hardcore_hard_techno: 'techno', hard_dance: 'techno',
    trance: 'trance', psy_trance: 'trance', drum_and_bass: 'drum and bass', dubstep: 'dubstep', glitch_hop: 'dubstep', hip_hop: 'hip-hop', pop_rock: 'pop', indie_dance_nu_disco: 'pop', funk_rnb: 'pop',
    breaks: null, electronica: null, chill_out: null, reggae_dub: null,
};
