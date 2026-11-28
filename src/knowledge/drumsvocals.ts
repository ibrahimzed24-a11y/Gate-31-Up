// Drum and vocal mixing knowledge. Sources, both read in full 10:57:
// DRUMS_SOURCE Avid "How to Mix Drums"; VOCAL_SOURCE Avid "How to EQ Vocals". General studio mixing, NO DJ rules. `useHere` is the agent's draft reading, unlistened.
import type { MixNote } from './mixing';
export const DRUMS_SOURCE = 'https://www.avid.com/pro-tools/learn/mixing-drums';
export const VOCAL_SOURCE = 'https://www.avid.com/pro-tools/learn/vocal-mixing/vocal-eq';
export const DRUM_NOTES: MixNote[] = [
    { id: 'kick-snare-foundation', fromPage: 'Kick and snare form the foundation of the drum mix; kick gives the rhythmic base, snare cuts through.', useHere: 'The drum check looks for the kick first (drum-backed = kick present on the beat).' },
    { id: 'kick-bands', fromPage: 'On the drum bus: high-pass the rumble below 30 to 40 Hz; about 60 to 80 Hz adds punch to the kick; 2 to 5 kHz adds clarity to snare and cymbals.', useHere: 'Kick body sits at 60 to 80 Hz, with nothing useful below 30 to 40 Hz. This fits what I measured on his six (60 Hz and up tracked trusted beats tighter on Deep Rolling Groove than 40 to 150 Hz). Snare and hat clarity band 2 to 5 kHz is a second cue for the drum check. Not yet used in code.' },
    { id: 'drum-levels', fromPage: 'Drum kit peaks about -10 dBFS with RMS -20 to -14 dBFS; final mix peaks -6 to -3 dBFS before mastering. Guidelines, not strict rules.', useHere: 'Same headroom figure as R18 (-3 dB). Drum RMS is a hint for a drum-presence level, not a pass mark.' },
    { id: 'kick-centre', fromPage: 'Kick and snare are panned centre.', useHere: 'Supports R21: kick stays centred.' },
    { id: 'eq-then-comp', fromPage: 'Corrective EQ comes before compression. Drum bus: compression slow attack 30 to 50 ms, release 100 to 200 ms, ratio 2:1 to 4:1, 1 to 3 dB reduction; slower attack lets the kick punch through.', useHere: 'Not used: Gate 31 does not compress masters. Kept for a possible sidechain or glue option later.' },
    { id: 'in-context', fromPage: 'Final drum levels are set in the full mix, not solo.', useHere: 'Same idea as R20: judge the blend, not one track alone.' },
];
export const KICK_BODY_HZ: [number, number] = [60, 80];
export const KICK_RUMBLE_BELOW_HZ = 40;
export const SNARE_HAT_CLARITY_HZ: [number, number] = [2000, 5000];
export interface VocalBand { id: string; lo: number; hi: number; what: string }
export const VOCAL_BANDS: VocalBand[] = [
    { id: 'rumble', lo: 80, hi: 150, what: 'below this vocals add only mud; high-pass here (male 80 to 150, female a little higher)' },
    { id: 'body', lo: 200, hi: 300, what: 'fullness; too much is boomy' },
    { id: 'box', lo: 300, hi: 600, what: 'warmth; too much is boxy, too little hollow' },
    { id: 'nasal', lo: 700, hi: 1200, what: 'nasal honk, cut narrow' },
    { id: 'presence', lo: 1500, hi: 4500, what: 'consonants, intelligibility' },
    { id: 'sibilance', lo: 5000, hi: 8000, what: 'harsh s and t sounds' },
    { id: 'air', lo: 10000, hi: 20000, what: 'air and sheen' },
];
export const VOCAL_NOTES: MixNote[] = [
    { id: 'boost-wide-cut-narrow', fromPage: 'Boost wide, cut narrow: wide boosts sound natural, narrow cuts remove a problem without hurting the rest.', useHere: 'Transition EQ moves follow it: boosts use a low Q, cuts may be narrower (check qPolicyOk).' },
    { id: 'vocal-vs-vocal', fromPage: 'Competing instruments in the vocal range hide the vocal; use minimal arrangement, EQ on the others, lowering or muting the others during key vocal passages, low-pass on synths or guitars to make room.', useHere: 'Two vocals at once is a clash. The blend plan keeps one lead vocal on top of the other at a time, or ducks the competing track mids 1.5 to 4.5 kHz. Needs a vocal detector, not built.' },
    { id: 'low-cut', fromPage: 'Content below 150 Hz competes with kick and bass.', useHere: 'Supports the bass swap rule (R18).' },
    { id: 'ab-test', fromPage: 'Bypass and re-engage the EQ and A/B in solo and in full mix.', useHere: 'Only Ibrahim can listen; every audible change is marked unlistened.' },
];
/** boost wide, cut narrow: a boost must not be narrower than a cut of the same size. */
export const qPolicyOk = (boostQ: number, cutQ: number) => boostQ <= cutQ;
/** Share of the band energy in the vocal presence range, 0 to 1. spectrum = magnitude per bin, binHz = bin width. A hint only, NOT a vocal detector. */
export function presenceShare(spectrum: ArrayLike<number>, binHz: number): number {
    const [lo, hi] = [1500, 4500]; let p = 0, a = 0;
    for (let i = 0; i < spectrum.length; i++) { const f = i * binHz, e = spectrum[i] * spectrum[i]; a += e; if (f >= lo && f <= hi) p += e; }
    return a > 0 ? p / a : 0;
}
