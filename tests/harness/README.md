# QA ground-truth harness
Run: `npx vitest run tests/harness tests/spec tests/licence`. Lines starting `GT-RESULT` carry the measured numbers.
- gt.ts: seeded SYNTHETIC generators (kicks, hats, off-beat bass, chords) with exact truth; metrics (beat error ms, F-measure, tempo class incl. octave, Camelot distance).
- engine-groundtruth.test.ts: beatgrid and harmonic-fit checks. New engine pieces: add a describe block with the same helpers. Real tracks: set GATE31_REAL_DIR to a folder with truth.json ([{file,bpm,firstBeat,key}]); the block is skipped otherwise. Real-track numbers must be labelled REAL, synthetic ones SYNTHETIC.
- tests/spec/transition-contract.test.ts: 64-bar fixed length, outgoing track leaves only through EQ cuts, summed level never dips.
- `it.fails` marks a known bug: it passes while the bug exists and turns red when fixed, so remove the `.fails` then.
