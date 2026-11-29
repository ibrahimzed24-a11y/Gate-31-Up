# Handoff (written 11:18, Nov 28)

Ear result on repaired parts: Deep Rolling Groove NO (late), Ethereal YES, Call and Answer pending (see DJ-RULES.md).

Branch integration, HEAD after this commit. Production = main 93e0970 (https://gate-31-up.vercel.app). Rollbacks: 982d429, d7ab5fc, eb218c1 (see deploy notes of the parent chat).

## Not deployed since 93e0970
R14 text, EQ notes and moves (entrance high-pass Q 1.0 to 0.707, unlistened), R15 to R22 (knowledge modules: eq, eqmoves, mixing, drumsvocals, beatsources), import pipeline (R17), pulse check R23 (combpulse.ts, drum spans now use it, grid v5). Tests 228 pass. Real six AUTO SET run OK on the build of 0ea76c1 (desktop only).

## Prototype, not wired
combpulse.ts: pulseFit, pulseRuns, repairBeats. Waiting for Ibrahim's ear verdict on the repaired-part click files (Deep Rolling Groove, Ethereal, Call and Answer). If yes: apply repair in beatgrid analysis, bump GRID_VERSION, add a test, re-run real six.

## Paused
Beat-check click TEMPLATE as a mandatory import step: Ibrahim said the first reading was NOT what he meant (11:14). Draft in `git stash` (beatcheck.ts, importpipe beatCheck dep, App runBeatCheck, BEAT CHECKS button). Do not apply until he explains.

## Open
R14 wording A or B; genre names; Combinations rollout; Loudness Match default; desktop chip type; beat map in the engine; SURE/CHECK/NOT SURE chips; loudness, sections, vocals; key pitch-shift; genre flow.

## Analysis Upgrade Pass (Nov 29)
- `src/analysis/analysis.ts`: Fixed `detectBpm` octave-folding (`<85` / `>175`) so `firstBeat` phase re-fits to the folded tempo; upgraded `detectKey` with 5-frame temporal-median HPSS, A440 tuning deviation compensation (`tuningCents`), and bass-weighted Shaath/Temperley-blended tonal profiles (`alternativeKey` / `alternativeCamelot` included).
- `src/engine/beatgrid.ts`: Confirmed `combpulse.ts` (`repairIfSafe`, `beatgrid-v6`) is wired; refactored `analyseBeatgrid` to use local `onsetStrengthWithAux` instead of the mutable module-global `aux` (kept `aux` export synced for backwards compatibility).
- `src/engine/loudness.ts`: Upgraded `loudnessDb` to ITU-R BS.1770-4 K-weighted integrated LUFS (+4 dB high-shelf + 38 Hz RLB high-pass biquads, -70 LKFS absolute gate, -10 dB relative gate).
- `src/engine/genre_model.ts`, `src/engine/genre.ts`, `src/engine/analysis.worker.ts`, `docs/ml/train_genre_model.py`: Trained 85-feature (13 rhythm + 72 Mel-24/spectral/flux-periodicity) balanced L2 multinomial logistic regression on `docs/ml/fma-sample-features.json` (45.0% 5-fold CV vs 22.9% rules; 60.8% on `sure` predictions >= 0.65), wired into `analyseGenre` with rule fallback and reusable `--audio-dir` retraining script.
- `src/engine/position.ts`: Upgraded `mapTrack` with multi-band bar-to-bar novelty phrase-phase alignment (preserves bar-0 alignment on standard 8-bar tracks while handling pickup intros), kick-entrance/exit detection for drops/breakdowns, and `trackEnergy`.
