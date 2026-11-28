// Per-beat trust: where in the track the beat positions can be relied on.
// Measured on a real track: in a sparse intro (no clear kick) the beat tracker still prints beats, but each carries ~0 confidence and sits up to 90 ms off the kick;
// once the kick pattern starts the confidence jumps (0.4 to 0.7) and the beats sit within 3 ms of it. So confidence per beat separates the two.
export interface BeatLike { time_seconds: number; confidence: number }
export interface TrustSpan { from: number; to: number }
export const BEAT_TRUST = 0.25;

/** spans (seconds) where the beats are trusted: a run of at least `minBeats` beats whose rolling median confidence is at least BEAT_TRUST */
export function trustedSpans(beats: BeatLike[], minBeats = 16, win = 8, thr = BEAT_TRUST): TrustSpan[] {
    const n = beats.length, ok = new Array<boolean>(n).fill(false);
    for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - (win >> 1)), b = Math.min(n, a + win), s = beats.slice(a, b).map((x) => x.confidence).sort((p, q) => p - q);
        ok[i] = s[s.length >> 1] >= thr;
    }
    const out: TrustSpan[] = []; let i = 0;
    while (i < n) {
        if (!ok[i]) { i++; continue; }
        let j = i; while (j + 1 < n && ok[j + 1]) j++;
        if (j - i + 1 >= minBeats) out.push({ from: beats[i].time_seconds, to: beats[j].time_seconds });
        i = j + 1;
    }
    return out;
}
export const inTrusted = (spans: TrustSpan[], t0: number, t1 = t0) => spans.some((s) => t0 >= s.from - 0.01 && t1 <= s.to + 0.01);
/** plain summary for the Analysis chips */
export function beatTrustSummary(beats: BeatLike[], duration: number): { label: 'sure' | 'check' | 'not sure'; trustedShare: number; firstTrusted: number | null; text: string } {
    const sp = trustedSpans(beats), tot = sp.reduce((a, s) => a + (s.to - s.from), 0), share = duration > 0 ? tot / duration : 0;
    const first = sp.length ? sp[0].from : null;
    const label = share >= 0.8 ? 'sure' : share >= 0.4 ? 'check' : 'not sure';
    const text = first === null ? 'no part of the track has beats I can rely on' : first > 5 ? `beats are reliable from ${Math.round(first)} s on (${Math.round(share * 100)}% of the track); the start is a guess` : `beats are reliable on ${Math.round(share * 100)}% of the track`;
    return { label, trustedShare: share, firstTrusted: first, text };
}
