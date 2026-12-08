# MUSIC_ANALYSIS

Status: Phase Zero baseline, from `src/engine/analysis.ts`, `beatgrid.ts`,
`analysisobject.ts`, `sections.ts`, `key/`, `genre/` at `029a37000`.

## Pipeline

1. Decode the file to an AudioBuffer.
2. Copy channels for the worker (a real memory cost: about 105 MB per 5-minute stereo
   track, doubled during the handoff).
3. `analyseChannels` builds an onset envelope, a tempo hypothesis with pulse repair,
   beats, downbeats, a constant grid plus drum spans, an integrated loudness, a chroma
   profile, a key and mode with confidence, a phrase map, and section labels.
4. The result is written as a versioned analysis object: every value carries a
   confidence, or is `null` with a reason. This is the strongest design decision in the
   repository and should survive any rebuild.

## Measured accuracy

All figures below are reproducible in this tree. **None of them comes from real DJ
music**: the twelve real tracks were not available to this audit.

| Measure | Value | Source |
| --- | --- | --- |
| Synthetic tempo, 25 known-answer cases | 22 of 25 within 0.05 BPM | `tests/accuracy/bpmgrid.accuracy.test.ts` |
| Synthetic beats | 23 of 25 within 10 ms at the 95th percentile | same harness |
| Bar 1 correct | 23 of 25 | same harness |
| Tempo failures | 70 read as 140.01, 80 as 160, 90 as 180 (octave errors) | same harness |
| Beat failures | offbeat bass at 128 and 140: 0% within 10 ms | same harness |
| Key, GiantSteps cross-validation | 0.6796 weighted, 0.5887 exact, n=603, majors 23 of 93 | `src/engine/key/results/giantsteps-cv-report.json` |
| Key, synthetic-trained fallback | 0.571 weighted, 0.421 exact | key results README |
| Genre top-1 / family / top-3 | 0.4106 / 0.6195 / 0.7416, n=565; techno recall 18%, electronica 0% | `src/engine/genre/results/giantsteps-genre-cv-report.json` |
| Analysis speed | about 3 s for a 5-minute track in a worker | temporary measurement, see `PERFORMANCE.md` |

## Honest limits

- Tempo has a documented octave-error class; half and double are folded where the
  grid is trusted, but the harness shows the failure is real on 3 of 25 cases.
- Offbeat bass defeats the beat tracker outright.
- Structure: `sections.ts` labels intro, build, main, drop, breakdown and outro, but the
  analysis object exports only the intro end and outro start (`structure.labelled:
  false`), and `energy.perBar` is an empty array. Any UI reading those fields shows
  less than the engine knows.
- Vocal detection is an estimate from pitch correlation plus 3 to 8 Hz envelope
  modulation, and its own header says it is not validated on vocal-free real music.
- Genre is a rule estimate with a model on top; techno and electronica recall make it
  unsafe as a promise.

## Licence dependency

Key and genre weights derive from GiantSteps material. `docs/licence/provenance.json`
marks `giantsteps-key-model` as needs-owner with an unclear, possibly non-commercial
catalogue entry, and `tests/licence/guard.test.ts` pins that risk with `it.fails`. A
licence-clean synthetic fallback is already trained and measured at 0.571 / 42.1%.

## Next

P1: publish the analysis object fields the engine already computes; fix the octave
error class; add the twelve real tracks as a permanent regression set with expected
values; decide the model licence (retrain on the synthetic set or licence the data).
