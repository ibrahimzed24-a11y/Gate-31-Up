import { tempoVerdict } from '../analysis/tempoverdict';
import { labelOf, type SureLabel } from '../knowledge/rules';
import type { TrackMeta } from './engine';

/** what a track row shows about how sure the analysis is: tempo and key labels (SURE / CHECK / NOT SURE) and the loudness text */
export function trackBadges(m: TrackMeta): { bpm: SureLabel; key: SureLabel; lufs: string } {
    const tv = tempoVerdict(m);
    return { bpm: tv.label as SureLabel, key: m.camelot === '?' ? 'not sure' : labelOf(m.keyConf), lufs: m.lufs === undefined ? 'LUFS ?' : `${m.lufs.toFixed(1)} LUFS` };
}
