// Trained by tools/train.ts on the GiantSteps key set (603 tracks, 5-fold CV weighted 0.680, exact 0.589). Do not edit by hand.
export interface KeyModel { version: string; W: number[][]; V: number[][]; bias: number[]; calibration: { w: number[]; b: number }; sureAt: number; checkAt: number; gate: { minVoicedFrames: number; minEnergyAbove100: number; minPeaksPerFrame: number; minTonalRatio: number } }
export const KEY_MODEL: KeyModel = {
  "version": "key-v1",
  "W": [
    [
      1.61624,
      -3.30827,
      1.14538,
      -1.51847,
      1.46483,
      -1.07925,
      -0.58228,
      2.6835,
      -1.17969,
      -1.23016,
      -0.5581,
      0.75386
    ],
    [
      1.54157,
      -1.81997,
      0.16367,
      0.95329,
      -1.48897,
      -0.51565,
      -0.73737,
      2.6581,
      -0.87964,
      -1.29386,
      1.32143,
      -0.72383
    ]
  ],
  "V": [
    [
      0.77988,
      -0.27582,
      -0.56911,
      -0.32702,
      -0.04451,
      0.57109,
      -0.70428,
      0.08529,
      -0.06512,
      0.27134,
      -0.78474,
      -0.18445
    ],
    [
      0.95979,
      -0.14081,
      -0.65668,
      0.08921,
      0.38752,
      -0.20162,
      -0.54262,
      -0.02927,
      0.03452,
      -0.34517,
      -0.42638,
      -0.03321
    ]
  ],
  "bias": [
    -0.06653,
    0.06653
  ],
  "calibration": {
    "w": [
      0.80541,
      0.08988,
      0.70939,
      -0.01019,
      -1.43428
    ],
    "b": 0.45485
  },
  "sureAt": 0.7,
  "checkAt": 0.47,
  "gate": {
    "minVoicedFrames": 8,
    "minEnergyAbove100": 0.05,
    "minPeaksPerFrame": 3,
    "minTonalRatio": 0.2
  }
};
