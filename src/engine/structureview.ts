import type { TrackMeta } from './engine';
import { mapTrack } from './position';
// One-line structure summary for the deck header: the sections the analysis found, with the bar each one starts on.
// A section that runs over several phrases is named once, at its first phrase, so the line reads like an arrangement.
export function structureLine(m: TrackMeta | null | undefined): string {
    if (!m) return '';
    const mp = mapTrack(m);
    if (!mp || !mp.phrases.length) return '';
    const out: string[] = [];
    for (let i = 0; i < mp.phrases.length; i++) {
        const p = mp.phrases[i];
        if (mp.phrases[i - 1]?.section === p.section) continue;
        out.push(`${p.section} ${p.bar}`);
    }
    return out.join(' · ');
}
