// What the app says when the studio-quality key/tempo engine does not load. The fallback shifter is usable but its
// key changes land up to a quarter tone off, so the DJ has to be told: silently degraded is worse than degraded.
export type StretchState = 'pending' | 'ok' | 'failed';

export const HQ_FALLBACK_TEXT =
    'Key changes and tempo changes are running on the simple shifter. A key change can land up to a quarter tone off, ' +
    'which sounds out of tune against the other deck. The studio-quality engine did not load.';

/** the notice to show, or null when there is nothing to say (engine fine, still loading, or hidden for this session) */
export function hqFallbackNotice(state: StretchState, dismissed: boolean): string | null {
    return state === 'failed' && !dismissed ? HQ_FALLBACK_TEXT : null;
}
