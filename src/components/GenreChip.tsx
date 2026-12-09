'use client';
import React from 'react';
import { Tip } from './Tip';
import { familyOf, shownGenre, type Genre } from '../engine/genre';
import type { TrackMeta } from '../engine/engine';

/** the key a genre filter groups by: the family when the name maps to one, else the lower-cased name */
export const genreKey = (g?: Genre): string | null => { const sg = shownGenre(g); return sg ? (familyOf(sg.name) ?? sg.name.trim().toLowerCase()) || null : null; };
export const genreLabel = (k: string) => k.replace(/\b\w/g, (c) => c.toUpperCase());

/** small genre chip beside a track. Hidden when there is no genre. The popover says it is an estimate. */
export function GenreChip({ g }: { g?: Genre }) {
    const sg = shownGenre(g);
    if (!sg) return null;
    const tip = sg.source === 'tag' ? `Genre from the file tag: ${sg.name}. Tracks of the same genre usually mix well.` : `Genre estimate from the audio: ${sg.name} (${Math.round(sg.confidence * 100)}% sure). It can be wrong. Tracks of the same genre usually mix well.`;
    return <span className="g-genre"><Tip label={'Genre: ' + sg.name} text={tip}>{genreLabel(sg.name)}</Tip></span>;
}

/** filter chips: All plus every genre present in the library. Hidden until two or more genres exist. */
export function GenreFilter({ items, value, onChange }: { items: { meta: TrackMeta }[]; value: string; onChange: (v: string) => void }) {
    const counts = new Map<string, number>();
    for (const i of items) { const k = genreKey(i.meta.genre); if (k) counts.set(k, (counts.get(k) ?? 0) + 1); }
    if (counts.size < 2) return null;
    const keys = [...counts.keys()].sort();
    return <div className="g-genrefilter" role="group" aria-label="Filter by genre">
        <button type="button" className={'g-btn tiny' + (value === '' ? ' on' : '')} aria-pressed={value === ''} onClick={() => onChange('')}>All</button>
        {keys.map((k) => <button key={k} type="button" className={'g-btn tiny' + (value === k ? ' on' : '')} aria-pressed={value === k} onClick={() => onChange(value === k ? '' : k)}>{genreLabel(k)} <small>{counts.get(k)}</small></button>)}
    </div>;
}
