/** Where PLAY begins: a playhead at (or within 0.5 s of) the end restarts from 0, so PLAY never shows PAUSE on a source that would end at once. */
export function playStartPos(pos: number, duration: number): number { return !(pos < duration - 0.5) ? 0 : Math.max(0, pos); }
