GiantSteps key set (604 Beatport previews, annotations from user corrections). 603 usable (1837440 does not decode).
5-fold cross-validation (profiles trained on 4/5, scored on the other 1/5), MIREX weighted score:
  key-v1 (this folder)             0.680   exact 58.9%  (class-balance weight 0.5; majors 23 of 93 exact)
  app detector before (analysis.ts) 0.429   exact 29.7%
  Krumhansl on our chroma           0.441   Temperley on our chroma 0.363
Weak spot: major keys (93 tracks, 15%): 23 exact (Essentia bgate: 45).
Confidence: calibrated on CV predictions. sure >= 0.70 -> 24.2% of tracks, 75.3% exact. check >= 0.47 -> 77.3% of tracks, 65.0% exact.
Not compared: Essentia and libkeyfinder (harness bug / not built in time). Labels are noisy (forum corrections); synthetic tests are sanity only.
