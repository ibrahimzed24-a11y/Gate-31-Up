GiantSteps key set (604 Beatport previews, annotations from user corrections). 603 usable (1837440 does not decode).
5-fold cross-validation (profiles trained on 4/5, scored on the other 1/5), MIREX weighted score:
  key-v1 (this folder)             0.680   exact 58.9%  (class-balance weight 0.5; majors 23 of 93 exact)
  app detector before (analysis.ts) 0.429   exact 29.7%
  Krumhansl on our chroma           0.441   Temperley on our chroma 0.363
Weak spot: major keys (93 tracks, 15%): 23 exact (Essentia bgate: 45).
Confidence: calibrated on CV predictions. sure >= 0.70 -> 24.2% of tracks, 75.3% exact. check >= 0.47 -> 77.3% of tracks, 65.0% exact.
Not compared: Essentia and libkeyfinder (harness bug / not built in time). Labels are noisy (forum corrections); synthetic tests are sanity only.

Licence-clean fallback (tools/synth.ts: 700 synthetic 30 s EDM-like clips from our own generator, no third-party audio or labels), trained with tools/train.ts, tested on all 603 GiantSteps tracks (test only, never trained on):
  weighted 0.571, exact 42.1%, majors 1/93 exact. (Own CV on the synthetic clips: 0.893, which says nothing about real music.)
  Gap to the GiantSteps-trained model: -0.109 weighted (0.680 -> 0.571). Still above the old app detector (0.429) and Krumhansl (0.441).
