// Gate 31 DJ knowledge in code: every standing rule about mixing, music, DJing and track analysis, with the numbers the code really uses.
// Human-readable version: docs/knowledge/DJ-RULES.md (each rule id appears there). Test: tests/rules.test.ts checks that the values below are the live constants
// and that every rule marked "enforced" points to a real source file and a real test file.
// Numbers marked DRAFT were tuned without listening; only Ibrahim can judge sound.
import { BEAT_TRUST } from '../analysis/beattrust';
import { KICK_DELAY_MS } from '../analysis/drumlock';
import { BPM_SURE, KEY_SURE, MAX_STRETCH_PCT } from '../engine/autoset';
import { PHRASE_BARS } from '../engine/position';
import { FLAT_Q, RESONANCE_CAP_DB, EQ_PHASE } from './eqmoves';

export type RuleStatus = 'enforced' | 'partial' | 'not built';
export interface DjRule { id: string; owner: string; /** every rule is mandatory: Ibrahim 10:21 */ mandatory: true; /** why the rule exists, in plain words */ why: string; statement: string; values?: Record<string, number | string>; source?: string; test?: string; status: RuleStatus; gap?: string }

export const LABELS = { sure: 'SURE', check: 'CHECK', notSure: 'NOT SURE' } as const;
export type SureLabel = 'sure' | 'check' | 'not sure';
/** the one place that turns a 0..1 confidence into a label; thresholds are DRAFT */
export const LABEL_AT = { sure: 0.7, check: 0.35 };
export function labelOf(conf: number | undefined): SureLabel { return conf === undefined || Number.isNaN(conf) ? 'not sure' : conf >= LABEL_AT.sure ? 'sure' : conf >= LABEL_AT.check ? 'check' : 'not sure'; }
export const labelText = (l: SureLabel) => (l === 'sure' ? LABELS.sure : l === 'check' ? LABELS.check : LABELS.notSure);

type Raw = Omit<DjRule, 'mandatory' | 'why'>;
const WHY: Record<string, string> = {
    'R1-golden-drums': 'Without drums on the beat nothing keeps two tracks at the same speed and in sync, so a blend there can drift.',
    'R2-analysis-first': 'Picks made on unchecked values are guesses; the tool must know a track before it places it.',
    'R3-labels': 'The user must see how sure the tool is; a wrong value shown as certain is worse than an honest NOT SURE.',
    'R4-beat-trust': 'Measured on his tracks: guessed beats sit up to 150 ms off the kick, he heard it.',
    'R5-same-bpm': 'Every track is played at one tempo so all of them stay in sync.',
    'R6-stretch-limit': 'Stretching far from a track own tempo can degrade its sound.',
    'R7-tempo-agree': 'One detector can be silently wrong (half/double); agreement is the check.',
    'R8-phrases': 'Mixes sound right when they start and end on phrase boundaries.',
    'R9-never-off-beat-or-key': 'The goal is never out of beat or key; it can only be minimised, so the tool must say what it could not check.',
    'R10-manual-control': 'The DJ decides; the tool only proposes.',
    'R11-genre-flow': 'Genre decides which transitions suit the tracks and saves effort.',
    'R12-plain-ui': 'The users are music makers with little DJ background.',
    'R13-kick-delay': 'The detector has a fixed delay that has to be removed to compare it with the beat.',
    'R15-flat-filters': 'Source S1: a flat pass filter is clean and natural; resonance colours the sound and is a choice, not the default.',
    'R16-minimum-phase': 'Source S3: linear-phase EQ adds 100 ms or more of delay, which would push a deck off the beat in a blend.',
    'R17-analyse-on-import': 'Nothing can be placed well before the tool knows the track, so analysis starts the moment a track is imported and the user sees progress.',
    'R18-mixing-basics': 'Two tracks both full in the low end, or a summed peak near clipping, sounds muddy or distorted.',
    'R19-sequencing-flow': 'A sudden level jump or click at a transition is heard immediately.',
    'R20-level-balance': 'Level comparisons at different loudness mislead, and a summed peak above full scale distorts.',
    'R21-low-centre-mono': 'Side-heavy bass weakens the kick on a club system, and phase cancellation disappears in mono.',
    'R14-drum-tail': 'Core mixing rule from Ibrahim: the outgoing track gives about 16 bars of drums as a tail so the next track can come in on a steady beat.',
};
const RAW: Raw[] = [
    { id: 'R1-golden-drums', owner: 'Ibrahim 10:11', statement: 'A transition starts and ends only inside drum-backed spans of BOTH tracks (steady beats AND real kicks on them). A plain crossfade follows the same rule, or the card says it cannot.', values: { kickBand: '40-150 Hz', blockBeats: 16, minHitsOf16: 12, medianOffsetMs: 10, steadyMs: 8 }, source: 'src/analysis/drumlock.ts + src/engine/autoset.ts (plainOnDrums, pairTransition)', test: 'tests/drumlock.test.ts + tests/autoset2.test.ts', status: 'partial', gap: 'AUTO SET follows it. Hand-made transitions are not blocked (manual control stays). The engine still plays one constant tempo per track.' },
    { id: 'R2-analysis-first', owner: 'Ibrahim 9:21', statement: 'AUTO SET runs only after every track is fully analysed (tempo, beat grid with drum check, key). Old imports are re-checked in the background.', source: 'src/components/ArrangerView.tsx (pendingAnalysis), src/components/App.tsx', test: 'tests/autoset2.test.ts (rules), browser check', status: 'partial', gap: 'Loudness, sections and vocals are not analysed yet.' },
    { id: 'R3-labels', owner: 'Ibrahim 9:21', statement: 'Every analysis result carries SURE / CHECK / NOT SURE. NOT SURE is shown plainly and never used to choose anything.', values: { sureAt: LABEL_AT.sure, checkAt: LABEL_AT.check, BPM_SURE, KEY_SURE, BEAT_TRUST }, source: 'src/knowledge/rules.ts (labelOf), src/engine/autoset.ts (trust)', test: 'tests/rules.test.ts', status: 'partial', gap: 'AUTO SET card words it as "not sure"; chips with these labels are not in the UI yet.' },
    { id: 'R4-beat-trust', owner: 'by ear 9:31', statement: 'Beats count only in runs of at least 16 beats with steady confidence; a guessed beat can sit 90 to 150 ms off the kick.', values: { BEAT_TRUST, minBeats: 16 }, source: 'src/analysis/beattrust.ts', test: 'tests/beattrust.test.ts', status: 'enforced' },
    { id: 'R5-same-bpm', owner: 'Ibrahim 9:16', statement: 'One Set BPM for the whole set, taken from the opener; the tool picks the opener, only from tracks within 6% of the median tempo.', values: { openerWithinPct: 6 }, source: 'src/engine/autoset.ts (openerChoices, setBpmFromFirst)', test: 'tests/autoset2.test.ts + tests/autoset.test.ts', status: 'enforced' },
    { id: 'R6-stretch-limit', owner: 'agent draft (DRAFT, not listened)', statement: 'A track stretched more than the limit to reach Set BPM is warned about on the card.', values: { MAX_STRETCH_PCT }, source: 'src/engine/autoset.ts (bigStretches)', test: 'tests/autoset2.test.ts', status: 'enforced' },
    { id: 'R7-tempo-agree', owner: 'agent', statement: 'Two tempo methods must agree within 0.8%; below 95 or above 160 BPM half/double is flagged, never silently fixed.', values: { agreePct: 0.8, octaveBelow: 95, octaveAbove: 160 }, source: 'src/analysis/tempoverdict.ts', test: 'tests/tempoverdict.test.ts', status: 'enforced' },
    { id: 'R8-phrases', owner: 'Ibrahim 11:36', statement: 'Transitions sit on phrase boundaries (8/16/32 bars), never hard-coded bar numbers.', values: { PHRASE_BARS }, source: 'src/engine/position.ts', test: 'existing position tests', status: 'enforced' },
    { id: 'R9-never-off-beat-or-key', owner: 'Ibrahim 9:26', statement: 'Off-beat and off-key are minimised, not guaranteed: picks use only sure tempo/key and drum-backed spans; key shift with quality warning is not built.', source: 'src/engine/autoset.ts', test: 'tests/autoset.test.ts', status: 'partial', gap: 'No key pitch-shift, no beat map in the engine, no measured overlap check yet.' },
    { id: 'R10-manual-control', owner: 'Ibrahim 11:34', statement: 'Everything automatic can be overridden by hand; AUTO SET is one undo step and keeps locked joins. Auto-DJ never starts or stops playback.', source: 'src/components/ArrangerView.tsx (autoSet)', test: 'browser check', status: 'enforced' },
    { id: 'R11-genre-flow', owner: 'Ibrahim 10:09', statement: 'Genre detected, tracks grouped per genre folder, Combinations assigned per genre, AUTO order and picks by genre.', source: 'src/engine/genre.ts (BPM-range guess only)', status: 'not built', gap: 'Real genre detection, folders, Combinations picker, genre-driven AUTO SET are planned.' },
    { id: 'R12-plain-ui', owner: 'Ibrahim', statement: 'Plain words for music makers, technical names only as hover hints, nothing unwired shown, empty space used well, no clutter.', status: 'partial', gap: 'Convention and review, not machine-checkable. Kept in docs/knowledge/DJ-RULES.md.' },
    { id: 'R13-kick-delay', owner: 'measured', statement: 'Kick detector delay constant calibrated on the six real tracks (median offset 13 ms with the first guess); synthetic kicks 9.8 ms.', values: { KICK_DELAY_MS }, source: 'src/analysis/drumlock.ts', test: 'tests/drumlock.test.ts', status: 'enforced' },
    { id: 'R15-flat-filters', owner: 'Sonarworks S1 + agent draft', statement: 'Transition high-pass and low-pass filters are flat (Butterworth Q) with 12 dB/octave per stage, two stages for the sweeps; resonance only through the Amount knob and capped.', values: { FLAT_Q, RESONANCE_CAP_DB }, source: 'src/knowledge/eqmoves.ts + src/engine/pluginbus.ts + src/engine/arranger.ts', test: 'tests/eqmoves.test.ts', status: 'enforced' },
    { id: 'R16-minimum-phase', owner: 'Sonarworks S3 + agent draft', statement: 'Blends use only minimum-phase (biquad) EQ, never linear-phase, so no EQ delay can break the beat.', values: { EQ_PHASE }, source: 'src/knowledge/eqmoves.ts', test: 'tests/eqmoves.test.ts', status: 'enforced' },
    { id: 'R17-analyse-on-import', owner: 'Ibrahim 10:36', statement: 'Analysis starts automatically the moment tracks are imported, before anything else, with progress in plain words. Old imports are analysed in the background when the app opens.', source: 'src/engine/importpipe.ts + src/components/App.tsx (importFiles, gridFor)', test: 'tests/importpipe.test.ts', status: 'partial', gap: 'Order and the single import path are tested. Not yet: the genre label and genre-folder sorting step of the pipeline (genre flow R11 is not built), and the progress text is checked only in a browser.' },
    { id: 'R18-mixing-basics', owner: 'Ibrahim 10:51 (Avid mixing page)', statement: 'Mixing basics from the Avid guide are coded: one track owns the low end at a time, cuts before boosts, bass stays centred, the summed blend keeps peak headroom (about -3 dB), transitions are automation curves.', values: { headroomPeakDb: -3 }, source: 'src/knowledge/mixing.ts', test: 'tests/mixing.test.ts', status: 'partial', gap: 'Checks exist as functions and are tested. The engine does not yet measure the summed peak live, no sidechain ducking, bass-mono not enforced.' },
    { id: 'R19-sequencing-flow', owner: 'Ibrahim 10:53 (Avid mixing vs mastering page)', statement: 'A set is a sequence: smooth shaped fades, similar loudness from track to track, no sudden level step at a transition, no clicks (ramped moves), no heavy processing of finished masters.', values: { maxLevelStepDb: 3 }, source: 'src/knowledge/mixing.ts', test: 'tests/mixing.test.ts', status: 'partial', gap: 'Check function tested. The 3 dB limit is my draft. Loudness is not measured in the app yet, so no live level check.' },
    { id: 'R20-level-balance', owner: 'Ibrahim 10:54 (Avid volume balancing page)', statement: 'Blends are balanced at the summed output: main track first, incoming under it, no clipping, comparisons at matched level, volume paired with EQ space, judged in context not solo.', source: 'src/knowledge/mixing.ts', test: 'tests/mixing.test.ts', status: 'partial', gap: 'matchGainDb and the headroom check are tested functions. No live loudness measurement in the app, so no live match or sum check yet.' },
    { id: 'R21-low-centre-mono', owner: 'Ibrahim 10:55 (Avid panning page)', statement: 'The low end stays centred and the blend must be mono safe: no level loss when summed to mono, no side-heavy bass, no lopsided image.', values: { maxLrImbalanceDb: 1 }, source: 'src/knowledge/mixing.ts (monoLossDb, lowEndWidth, lrBalanced)', test: 'tests/mixing.test.ts', status: 'partial', gap: 'Measurement functions tested on synthetic signals only. Not yet run on the engine output or on his six tracks, and the 1 dB limit is my draft.' },
    { id: 'R14-drum-tail', owner: 'Ibrahim (core mixing rule)', statement: 'Each transition has a 16-bar drum tail. CONFIRM WITH HIM, two wordings exist: (A) the outgoing track keeps only its drums with NO bass, the incoming track plays fully, then the outgoing track fades; (B) kick, bass and drums of the outgoing track stay 16 bars after the transition, then a gradual automatic mix-out. They differ on whether the bass stays.', values: { tailBars: 16 }, status: 'not built', gap: 'Wording A or B not confirmed. Not enforced yet: AUTO SET checks drum spans for the whole blend window, but there is no explicit 16-bar tail check or tail-aware length.' },
];
export const RULES: DjRule[] = RAW.map((r) => ({ ...r, mandatory: true as const, why: WHY[r.id] ?? '' }));
