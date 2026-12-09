// Licence-clean alternative key model. Trained 9 December 2026 by tools/train.ts on 702
// synthetic 30 s clips from tools/synth.ts (seeds 11-16), no third-party audio or labels.
// Own 5-fold CV: weighted 0.9007, exact 0.8462. That number says nothing about real music:
// the same pipeline scored 0.571 weighted / 42.1% exact on the 603 GiantSteps tracks.
// NOT wired in yet. See results/synth-clean-model.md for the decision it needs.
// Trained by tools/train.ts on the GiantSteps key set (702 tracks, 5-fold CV weighted 0.901, exact 0.846). Do not edit by hand.
export interface KeyModel { version: string; W: number[][]; V: number[][]; bias: number[]; calibration: { w: number[]; b: number }; sureAt: number; checkAt: number; gate: { minVoicedFrames: number; minEnergyAbove100: number; minPeaksPerFrame: number; minTonalRatio: number } }
export const KEY_MODEL: KeyModel = {
  "version": "key-v1",
  "W": [
    [
      0.45778,
      -1.71294,
      -0.32468,
      -0.73804,
      0.55392,
      1.44333,
      -1.56306,
      1.92151,
      -1.33227,
      1.74079,
      -2.69414,
      2.5542
    ],
    [
      0.37758,
      -3.13043,
      2.59063,
      0.87992,
      -1.47109,
      0.54926,
      -0.54692,
      0.7034,
      2.46016,
      -2.0237,
      1.3821,
      0.01411
    ]
  ],
  "V": [
    [
      0.90059,
      -0.26636,
      0.51744,
      -0.1164,
      -0.02327,
      -0.33883,
      0.18448,
      -0.15358,
      -0.09038,
      -0.1941,
      -0.55085,
      -1.33838
    ],
    [
      1.18768,
      -0.2992,
      -0.6122,
      -0.21084,
      -0.27833,
      0.53296,
      -0.1323,
      -0.03194,
      -0.53985,
      -0.79278,
      -0.32632,
      -0.85088
    ]
  ],
  "bias": [
    -0.27653,
    0.27653
  ],
  "calibration": {
    "w": [
      -0.50207,
      1.41182,
      -0.36513,
      0.08058,
      -0.19916
    ],
    "b": 0.36835
  },
  "sureAt": 0.05,
  "checkAt": 0,
  "gate": {
    "minVoicedFrames": 8,
    "minEnergyAbove100": 0.05,
    "minPeaksPerFrame": 3,
    "minTonalRatio": 0.2
  }
};
