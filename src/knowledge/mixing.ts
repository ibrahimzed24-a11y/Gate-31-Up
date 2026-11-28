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
// Third page, read in full 10:55: https://www.avid.com/pro-tools/learn/mixing/volume-balancing (static mix, volume balancing).
export const LEVEL_SOURCE = 'https://www.avid.com/pro-tools/learn/mixing/volume-balancing';
export const LEVEL_NOTES: MixNote[] = [
    { id: 'static-first', fromPage: 'A static mix is the first, fairly fixed balance of levels. Set the main element first (peaks about -12 to -6 dB), then add supporting ones.', useHere: 'Blend start level: the outgoing (main) track stays as is, the incoming track enters under it and rises; peaks of the sum stay inside headroom (R18).' },
    { id: 'reference-level-match', fromPage: 'When comparing to a reference, lower its volume to match your mix so you compare balance, not loudness.', useHere: 'A/B comparisons (his by-ear checks, Loudness Match) are done at matched level: matchGainDb below.' },
    { id: 'no-clipping', fromPage: 'Do not push levels so high that tracks clip; keep gain staging consistent along the chain.', useHere: 'Every gain stage in the engine stays under full scale; the summed peak is checked (blendHasHeadroom).' },
    { id: 'judge-in-context', fromPage: 'Do not judge by soloing; solo only to find a problem, then check the balance in the whole mix.', useHere: 'A transition is judged on the blended output, never on one track alone. Tests measure the sum.' },
    { id: 'space-not-volume', fromPage: 'Volume alone cannot give balance: too many sounds in one frequency range stay unclear whatever the faders say. EQ, panning, stereo image, dynamics and automation all matter.', useHere: 'Level fades are paired with the EQ bass swap (R18 masking); a pure volume crossfade of two full-range tracks is the weakest option.' },
];
// Fourth page, read in full 10:56: https://www.avid.com/pro-tools/learn/mixing/audio-panning (panning).
export const PAN_SOURCE = 'https://www.avid.com/pro-tools/learn/mixing/audio-panning';
export const PAN_NOTES: MixNote[] = [
    { id: 'low-centre', fromPage: 'Pan low-frequency sounds like bass and kick to the centre: they are non-directional, and side-panned lows weaken impact, especially with separate subwoofers.', useHere: 'During a blend the low end stays centred. Check: lowEndWidth below.' },
    { id: 'mono-check', fromPage: 'After panning, check the mix in mono so nothing is lost; this finds phase problems.', useHere: 'A blend must not lose level when summed to mono: monoLossDb below. Stereo widening effects on a transition are checked this way.' },
    { id: 'symmetry', fromPage: 'Balance with symmetry; a lopsided mix is disorienting.', useHere: 'No effect on a transition leans the whole image to one side: left and right levels stay within about 1 dB (my DRAFT number).' },
    { id: 'automate-sparingly', fromPage: 'Automated panning adds motion; too much is distracting, use sparingly.', useHere: 'Auto-pan is an optional effect, off by default.' },
    { id: 'genre', fromPage: 'Electronic genres may use more extreme panning than rock.', useHere: 'Not used: the tool does not re-pan masters; it only guards the low end and mono.' },
];
export const MAX_LR_IMBALANCE_DB = 1; // DRAFT
/** Mono loss in dB: how much weaker the L+R sum is than the average level of L and R. 0 = mono safe, large = phase cancellation. */
export function monoLossDb(l: Float32Array, r: Float32Array): number {
    let s = 0, e = 0;
    for (let i = 0; i < l.length; i++) { const m = (l[i] + r[i]) / 2; s += m * m; e += (l[i] * l[i] + r[i] * r[i]) / 2; }
    return e < 1e-12 ? 0 : 10 * Math.log10(e / Math.max(s, 1e-12));
}
/** Share of low-end energy that sits in the side channel (0 = centred, 1 = fully side). Input must already be low-passed. */
export function lowEndWidth(l: Float32Array, r: Float32Array): number {
    let m = 0, sd = 0;
    for (let i = 0; i < l.length; i++) { const a = (l[i] + r[i]) / 2, b = (l[i] - r[i]) / 2; m += a * a; sd += b * b; }
    return m + sd < 1e-12 ? 0 : sd / (m + sd);
}
export const lrBalanced = (lDb: number, rDb: number) => Math.abs(lDb - rDb) <= MAX_LR_IMBALANCE_DB;
/** Gain (dB) to apply to a comparison track so it matches the mix level. */
export const matchGainDb = (mixLufs: number, refLufs: number) => mixLufs - refLufs;
export const MAX_LEVEL_STEP_DB = 3; // DRAFT, not from the page
export const levelStepOk = (beforeDb: number, afterDb: number) => Math.abs(afterDb - beforeDb) <= MAX_LEVEL_STEP_DB;
export const HEADROOM_PEAK_DB = -3; // page: aim for peaks around -3 to -6 dB
export const peakDb = (linear: number) => 20 * Math.log10(Math.max(linear, 1e-9));
/** Summed blend peak: true when it leaves the headroom the page asks for. */
export const blendHasHeadroom = (sumPeakLinear: number) => peakDb(sumPeakLinear) <= HEADROOM_PEAK_DB;
/** Bass ownership: during a blend the two low-end gains should not both be full. */
export const lowEndClash = (outLow: number, inLow: number) => outLow > 0.7 && inLow > 0.7;
