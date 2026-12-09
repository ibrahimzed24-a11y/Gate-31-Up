# Licence-clean key model, 9 December 2026

Produced to replace the GiantSteps-trained weights (`model.ts`), whose provenance carries an
unresolved non-commercial risk (`docs/licence/provenance.json`, `tests/licence/guard.test.ts`).

## Recipe, reproducible

```
npx tsx src/engine/key/tools/synth.ts 117 30 /tmp/synth-N.json <seed>   # seeds 11..16
# merge the six JSON arrays into /tmp/synth-all.json (702 rows)
npx tsx src/engine/key/tools/train.ts /tmp/synth-all.json src/engine/key/model.synth.ts /tmp/report.json
```

Training data: 702 synthetic 30 s EDM-like clips from the project's own generator, no
third-party audio and no third-party labels.

## Measured

| Measure | Value |
| --- | --- |
| Own 5-fold CV, weighted | 0.9007 |
| Own 5-fold CV, exact | 0.8462 (594 of 702) |
| Majors, own CV | 162 of 197 exact |
| Calibration chosen by the trainer | `sureAt 0.05`, `checkAt 0.00` |
| Training time | 9.4 s |
| Data generation time | about 95 s per 117 clips |

## The number that matters, and why it is not here

The same pipeline, at 700 clips, scored **0.571 weighted / 42.1% exact on the 603 GiantSteps
tracks** (recorded in `README.md` in this folder, tested only, never trained on them), against
**0.6796 weighted / 58.9% exact** for the shipped GiantSteps-trained model. That is the cost of
the clean model: about -0.11 weighted and -17 points exact on real music, with majors collapsing
(1 of 93 in the recorded run).

It cannot be re-measured in this repository: only the CV reports are committed, not the
GiantSteps feature cache, and the audio is not in the tree. Any claim about the clean model's
real-music accuracy therefore rests on the recorded run, not on a fresh measurement.

## Two problems before this can ship

1. **Calibration is degenerate.** The trainer picked `sureAt 0.05` and `checkAt 0.00` because
   synthetic confidence is inflated. A shipped model with those thresholds would call almost
   everything SURE, which breaks the confidence promise the product is built on. The thresholds
   have to be calibrated on real music, which needs the feature cache.
2. **Majors.** 162 of 197 exact on synthetic versus 1 of 93 on GiantSteps in the recorded run.
   Synthetic major-key material is not a substitute for the real thing.

## Recommendation

Do not swap `model.ts` until the GiantSteps feature cache (or a script that regenerates it from
the licensed audio) is in the tree, so the swap is measured rather than estimated. The clean
model is committed beside the shipped one and is reproducible in about ten minutes.
