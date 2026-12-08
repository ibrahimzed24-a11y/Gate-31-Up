# HARMONIC_ENGINE

Status: Phase Zero baseline, from `key/`, `keyrules.ts`, `harmony.ts`, `setkey.ts` at
`029a37000`.

## What exists

- **Detection**: a chroma profile correlated against key templates plus a trained
  model, returning key, mode, confidence and alternatives.
- **Camelot mapping** and distance: `harmony.ts` scores a pair, and adds a chroma fit
  over the actual blend window, so two tracks nominally in the same key but with
  different pitch content are not treated as identical.
- **Verdicts**: SURE, CHECK or NOT SURE, with the reason attached, driven by the
  confidence thresholds `sureAt 0.70` and `checkAt 0.47`.
- **Set key**: `setkey.ts` shifts every track by whole semitones onto one key through
  the stretch engine, leaving tempo untouched. The UI calls this "shift the set".
- **Advice**: the harmonic panel shows the verdict and the suggested shift.

## Measured accuracy

GiantSteps cross-validation, n=603: 0.6796 weighted, 0.5887 exact. Majors are the weak
class at 23 of 93 correct. A synthetic-trained fallback in the same repo reaches 0.571
weighted and 0.421 exact on the same test set.

## The gap that matters

**Nothing on a playing path enforces key.** The only code that refuses a clash is the
64-bar planner (`src/engine/mix/`), which the web app cannot reach. The web transition
runner (`livetrans.ts`) has no key check at all. So the product can warn and can advise
a set key; it cannot yet make an unsafe harmonic transition hard to perform.

## Licence

The shipped weights derive from GiantSteps material; one catalogue lists it
CC BY-NC-SA. See `SECURITY.md` and `docs/licence/provenance.json`. A clean fallback is
trained and measured, so this is a shipping decision, not a research problem.

## Next

P1: decide the model (licence-clean retrain, or licence the data), then publish the
confidence in the UI wherever a key is shown. P3: put the key veto on the live path,
with the planner's refusal sentence as the model for how it should read.
