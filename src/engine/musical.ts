// Musical time helpers: positions and lengths in bars and beats (4/4), so the DJ never has to think in milliseconds.
export const BEATS_PER_BAR = 4;
/** beat offset (0-based, from the start of the transition) as 1-based bar and beat: 0 is bar 1 beat 1 */
export function barBeat(beat: number): { bar: number; beat: number } {
    const b = Math.max(0, Math.round(beat * 4) / 4);
    const bar = Math.floor(b / BEATS_PER_BAR) + 1, inBar = b - (bar - 1) * BEATS_PER_BAR;
    return { bar, beat: Math.round((inBar + 1) * 100) / 100 };
}
export const fmtBarBeat = (beat: number) => { const x = barBeat(beat); return `Bar ${x.bar} · Beat ${Number.isInteger(x.beat) ? x.beat : x.beat.toFixed(2).replace(/0$/, '')}`; };
/** the lengths a DJ thinks in, in beats (guide section 3) */
export const MUSICAL_LENGTHS: { beats: number; label: string }[] = [
    { beats: 1, label: '1/4 bar' }, { beats: 2, label: '1/2 bar' }, { beats: 4, label: '1 bar' }, { beats: 8, label: '2 bars' },
    { beats: 16, label: '4 bars' }, { beats: 32, label: '8 bars' }, { beats: 64, label: '16 bars' }, { beats: 128, label: '32 bars' },
];
/** plain label for any length: a musical name when it has one, else bars and beats */
export function fmtLength(beats: number): string {
    const m = MUSICAL_LENGTHS.find((x) => x.beats === beats); if (m) return m.label;
    if (beats < BEATS_PER_BAR) return `${beats} ${beats === 1 ? 'beat' : 'beats'}`;
    const bars = Math.floor(beats / BEATS_PER_BAR), rest = beats - bars * BEATS_PER_BAR;
    return `${bars} ${bars === 1 ? 'bar' : 'bars'}${rest ? ` ${rest} ${rest === 1 ? 'beat' : 'beats'}` : ''}`;
}
/** the picker options that fit in the room left (maxBeats), always including the current length */
export function lengthOptions(current: number, maxBeats: number): { beats: number; label: string }[] {
    const o = MUSICAL_LENGTHS.filter((x) => x.beats <= maxBeats + 1e-9);
    if (!o.some((x) => x.beats === current)) { o.push({ beats: current, label: fmtLength(current) }); o.sort((a, b) => a.beats - b.beats); }
    return o;
}
/** last beat position the block covers (start + length), for the End column */
export const endBeat = (start: number, length: number) => start + length;
/** T = 60 / BPM x beats (guide section 3). Returns seconds. */
export const beatsToSeconds = (beats: number, bpm: number) => (bpm > 0 ? (60 / bpm) * beats : 0);
