/** Crossfader position that makes deck `idx` (0 = A, 1 = B) audible, or a notice when it must stay muted.
 *  A deck whose crossfader side is closed is silent while its clock runs: that looked like "the other tracks don't play" (found Nov 30).
 *  Nobody else audible: move the crossfader fully to this deck. The other deck is playing: leave the mix alone and say why this deck is silent. */
export function xfadeFix(xf: number, idx: number, otherPlaying: boolean): { xf?: number; notice?: string } {
    const gain = idx === 0 ? Math.cos(xf * Math.PI / 2) : Math.sin(xf * Math.PI / 2);
    if (gain >= 0.05) return {};
    if (!otherPlaying) return { xf: idx === 0 ? 0 : 1, notice: `Crossfader moved to deck ${'AB'[idx]} so you can hear it.` };
    return { notice: `Deck ${'AB'[idx]} is silent: the crossfader is on deck ${'AB'[1 - idx]}. Move it to hear both.` };
}

/** A silence notice stays on screen over later auto-sync messages for this long (ms). */
export const PIN_MS = 8000;
export interface PinnedNotice { text: string; until: number }
/** Status line to show for an incoming auto-sync message while a silence notice may be pinned: the notice leads, the sync message follows. */
export function statusWithPin(pin: PinnedNotice | null, now: number, msg: string): string {
    return pin && now < pin.until ? (msg ? `${pin.text} (${msg})` : pin.text) : msg;
}
