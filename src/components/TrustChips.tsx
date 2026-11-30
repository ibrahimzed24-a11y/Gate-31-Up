import { trackBadges } from '../engine/badges';
import { labelText } from '../knowledge/rules';
import type { TrackMeta } from '../engine/engine';

/** SURE / CHECK / NOT SURE for tempo and key, and the track's loudness, as a small row under a track name */
export function TrustChips({ m }: { m: TrackMeta }) {
    const b = trackBadges(m);
    const chip = (what: string, l: 'sure' | 'check' | 'not sure') => <span className={'g-trust ' + l.replace(' ', '')} title={`${what}: ${labelText(l)}`}>{what} {labelText(l)}</span>;
    return <span className="g-trusts">{chip('BPM', b.bpm)}{chip('KEY', b.key)}<span className="g-trust lufs" title="Integrated loudness of the whole track (K-weighted, ITU BS.1770)">{b.lufs}</span></span>;
}
