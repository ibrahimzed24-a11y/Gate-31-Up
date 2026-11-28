// Mixing knowledge. Source: Avid, "How to Mix Music: A Complete Guide to Audio Mixing", read in full 10:52.
// https://www.avid.com/pro-tools/learn/mixing . General studio mixing, NO DJ transition rules. `fromPage` = what the page says; `useHere` = agent reading for Gate 31, a DRAFT, not listened.
export const MIX_SOURCE = 'https://www.avid.com/pro-tools/learn/mixing';
export interface MixNote { id: string; fromPage: string; useHere: string }
export const MIX_NOTES: MixNote[] = [
    { id: 'five-elements', fromPage: 'Mixing shapes five things: balance, stereo image, tonal balance, dynamics, space.', useHere: 'A blend is judged on these: level balance between the two tracks, bass kept centred, no frequency clash, no level jump, no added wash.' },
    { id: 'masking', fromPage: 'When instruments share a frequency range they mask each other (harsh or muddy). EQ carves separate space; start with cuts, not boosts.', useHere: 'Only one track owns the low end at a time: the bass swap cuts the outgoing lows as the incoming lows come in. Cuts before boosts.' },
    { id: 'low-end', fromPage: 'Remove unneeded low end from non-bass elements. Keep bass and main elements centred.', useHere: 'The low end of the blend stays mono and centred; no stereo width on bass during a transition.' },
    { id: 'sidechain', fromPage: 'Sidechain compression: bass drops briefly whenever the kick hits so the kick cuts through.', useHere: 'When both basses must overlap briefly, duck the incoming/outgoing bass on the kick. Not built in the engine.' },
    { id: 'headroom', fromPage: 'Loud elements peak around -12 to -6 dB while mixing. Leave peaks around -3 to -6 dB before mastering. Commercial loudness about -14 to -10 LUFS.', useHere: 'Two tracks summed can clip: the blend sum must keep peak headroom (check below). Loudness target is genre dependent, so loudness match stays a user choice.' },
    { id: 'automation', fromPage: 'Automate volume, EQ, effect parameters and mutes over time for movement.', useHere: 'Transitions are automation curves (volume, EQ, filter) that start and end on beats; they never jump.' },
    { id: 'reverb-delay', fromPage: 'Reverb and delay add depth; use a little. Saturation and chorus add warmth and width.', useHere: 'Echo/reverb on a transition is an effect choice, kept small by default.' },
    { id: 'reference', fromPage: 'Compare against professionally mixed reference tracks and on different playback systems.', useHere: 'Only Ibrahim can listen; every audible change is marked unlistened until he checks it.' },
];
// Second page, read in full 10:54: https://www.avid.com/pro-tools/learn/mixing/mixing-vs-mastering (mixing vs mastering).
export const MASTER_SOURCE = 'https://www.avid.com/pro-tools/learn/mixing/mixing-vs-mastering';
export const MASTER_NOTES: MixNote[] = [
    { id: 'sequencing', fromPage: 'Mastering includes sequencing: thoughtful transitions between tracks, flow, and adjusting the fades between songs for a smooth transition.', useHere: 'A set is a sequence: each transition is judged on flow, and fades are shaped, not left at default.' },
    { id: 'consistent-loudness', fromPage: 'Mastering keeps a consistent loudness from one song to the next, measured in LUFS.', useHere: 'Tracks of a set should reach the blend at similar loudness: Loudness Match. Whether it is on by default is his choice (still open).' },
    { id: 'no-sudden-level-changes', fromPage: 'Managing dynamics means no sudden level changes that surprise or overwhelm the listener.', useHere: 'No level step above the limit at a transition point (check below). The limit number is my DRAFT, the page gives none.' },
    { id: 'scope', fromPage: 'Mixing works on individual elements; mastering works on the whole finished track and is subtle.', useHere: 'Gate 31 works on finished masters, so it applies no mixing-style heavy EQ or compression to a track by default; moves stay subtle and live only inside the blend.' },
    { id: 'error-checking', fromPage: 'Check for clicks, pops and artifacts.', useHere: 'A transition must not add clicks: gain and filter moves are ramped, never stepped.' },
];
export const MAX_LEVEL_STEP_DB = 3; // DRAFT, not from the page
export const levelStepOk = (beforeDb: number, afterDb: number) => Math.abs(afterDb - beforeDb) <= MAX_LEVEL_STEP_DB;
export const HEADROOM_PEAK_DB = -3; // page: aim for peaks around -3 to -6 dB
export const peakDb = (linear: number) => 20 * Math.log10(Math.max(linear, 1e-9));
/** Summed blend peak: true when it leaves the headroom the page asks for. */
export const blendHasHeadroom = (sumPeakLinear: number) => peakDb(sumPeakLinear) <= HEADROOM_PEAK_DB;
/** Bass ownership: during a blend the two low-end gains should not both be full. */
export const lowEndClash = (outLow: number, inLow: number) => outLow > 0.7 && inLow > 0.7;
