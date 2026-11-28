// Auto-DJ: queue-based continuous mixing - harmonic next-track choice and transition math.
// Own implementation; inspired by concepts in Mixxx (GPL) and AI-DJ references (MIT/Apache-2.0),
// no code copied from either.

export interface AutoDjTrack {
    /** index in the queue */
    idx: number;
    name: string;
    bpm: number;
    bpmConf: number;
    camelot: string;
}

/** true when two Camelot keys mix harmonically: same key, relative major/minor, or a neighbour on the wheel */
export function camelotCompatible(a: string, b: string): boolean {
    const p = (k: string) => { const m = /^(\d{1,2})([AB])$/i.exec((k || '').trim()); return m ? { n: parseInt(m[1], 10), l: m[2].toUpperCase() } : null; };
    const x = p(a), y = p(b);
    if (!x || !y) return false;
    if (x.n === y.n) return true; // same key, or relative major/minor (same number)
    const d = Math.min((x.n - y.n + 12) % 12, (y.n - x.n + 12) % 12);
    return d === 1 && x.l === y.l; // adjacent on the wheel, same mode
}

/** rate that brings a track's tempo to the target */
export function autoDjRate(trackBpm: number, targetBpm: number): number { return trackBpm > 0 ? targetBpm / trackBpm : 1; }

/**
 * Pick the next track for an auto-DJ transition.
 * Requirements: not the current track, usable BPM estimate, tempo within +/-10% of the target
 * (beyond that the stretch quality suffers). Among candidates the score prefers a harmonically
 * compatible key, then the smallest tempo change, then queue order.
 */
export function pickNext(tracks: AutoDjTrack[], currentIdx: number, targetBpm: number): AutoDjTrack | null {
    const cur = tracks.find((t) => t.idx === currentIdx);
    let best: AutoDjTrack | null = null, bestScore = Infinity;
    for (const t of tracks) {
        if (t.idx === currentIdx || !t.bpm || t.bpmConf < 0.3) continue;
        const r = autoDjRate(t.bpm, targetBpm);
        if (r < 0.9 || r > 1.1) continue;
        const harmonic = cur ? camelotCompatible(t.camelot, cur.camelot) : false;
        const score = (harmonic ? 0 : 100) + Math.abs(r - 1) * 1000 + t.idx / 1000;
        if (score < bestScore) { bestScore = score; best = t; }
    }
    return best;
}

/** wall-clock seconds a transition of `beats` beats takes at the given beat length and rate */
export function transitionSeconds(beats: number, beatLen: number, rate: number): number {
    return rate > 0 ? (beats * beatLen) / rate : 0;
}

/** Manual transport (play/pause/cue on a deck) is always the DJ's. Auto-DJ stays armed: it only ever does transitions, it never starts or stops playback.
 *  If a Auto-DJ fade is running when the DJ touches a deck, that fade is cancelled (the crossfader stays where it is) and Auto-DJ keeps waiting for the next one. */
export function autoDjOnManualTransport(autoDjOn: boolean, fading = false): { autoDjOn: boolean; cancelFade: boolean; announce: string | null } {
    if (!autoDjOn) return { autoDjOn: false, cancelFade: false, announce: null };
    return fading ? { autoDjOn: true, cancelFade: true, announce: 'Auto-DJ: you took over, transition cancelled. Auto-DJ stays on for the next one.' } : { autoDjOn: true, cancelFade: false, announce: null };
}
