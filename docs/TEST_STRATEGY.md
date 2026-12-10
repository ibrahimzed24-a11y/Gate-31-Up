# TEST_STRATEGY

Status: Phase Zero baseline, from `tests/` at `029a37000`.

## What runs today

Three gates, all green at `029a37000`:

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit` | clean |
| Tests | `npx vitest run` | 81 files, 549 passed, 2 skipped, 13 todo, 99.9 s |
| Build | `npx next build` | ok, 229 kB first load, 43 s |

Plus: `npm audit --omit=dev` reports two advisories (one high in postcss through Next
15.5.29, one moderate in Next), and a licence guard test (`tests/licence/guard.test.ts`)
pins the non-commercial model risk with `it.fails`, so the suite fails if someone
"fixes" the risk by deleting the note.

Browser scripts under `tests/browser/` are manual: they are not run by CI.

## What the tests are good at

- Pure analysis logic: grids, drift, pulse repair, key templates, Camelot distance,
  phrase maps, cue generation, set ordering.
- Transport and scheduling behaviour: play, seek, set-seek, autochain, lane scheduling.
- The local-only rule (`tests/no-external/`).
- The synthetic accuracy harness in `tests/accuracy/` with 25 known-answer cases.

## What is missing, in the order that matters

1. **No test renders audio and inspects samples.** A gain, filter, limiter, key-lock or
   transition regression passes every gate. This is the largest hole.
2. **No real-track regression.** Every accuracy number in the repo comes from synthetic
   or public-dataset audio. The twelve real tracks are the acceptance set and are not
   in the repository.
3. **No integration test of a full transition**: import, plan, render, assert level and
   key continuity.
4. **No performance test**: nothing measures analysis time, memory or underruns in CI.
5. **No parity test** between the web engine and the desktop engine.
6. **No visual regression** on the Live and Studio screens.

## Target test tiers

| Tier | Content | Gate |
| --- | --- | --- |
| Unit | as today, kept | every commit |
| Rendered audio | sine, click and noise fixtures through the graph; assert gain, timing, limiter ceiling, key-lock pitch | every commit |
| Analysis regression | the twelve real tracks with expected BPM, key, grid confidence and drum spans, tolerance-based | every commit |
| Transition regression | one rendered transition per pair, asserting no dip over 3 dB and no key clash | every commit |
| Performance | analysis time, peak memory, underruns | nightly |
| Parity | same fixture through both engines while two exist | every commit |
| Visual | Live and Studio screens at 390 and 1280 | nightly |

### Where the rendered-audio row lives

`tests/render/harness.ts` runs the worklet source the app actually loads (`SHIFTER_SRC` in
`src/engine/engine.ts`) in a sandbox with the two globals an AudioWorkletGlobalScope gives it,
pushes fixtures through it in 128-frame quanta, and measures the output. `tests/render/render.test.ts`
asserts the limiter ceiling (0.944, -0.5 dBFS), unity gain below the ceiling, the 127-sample
lookahead delay, the shifter's pitch ratio at 1 and at +2 semitones, and the deck's dB-to-amplitude
trim. `tests/render/planner-refusal.test.ts` asserts that the AUTO MIX refusal is a rendered
measurement, printing the dip it refused on.

Coverage boundary, stated so it is not overread: this renders the DSP the audio thread runs, not the
Web Audio node graph. The graph (fades, EQ node values, master chain order) is covered by the
planner's own offline render tests in `src/engine/mix/render.test.ts`.

## Rule

A feature is not done because a control exists or a test name exists. It is done when a
test asserts its output, and the assertion is specific enough to fail on a plausible
regression.

## Measuring the HQ (Signalsmith) stretch path

Two routes do not work, so nobody should spend a day on them again:

- **OfflineAudioContext with a streaming source.** Adding `/vendor/SignalsmithStretch.mjs` as a worklet in an
  `OfflineAudioContext`, connecting an oscillator into it and calling `schedule({rate, semitones})` produces either
  silence or an unshifted pass-through (measured: 110 Hz and 440 Hz in, the same frequency out at every shift from
  -6 to +6). The node is buffer-driven, not stream-driven, and the schedule message does not reach the processor
  before an offline render finishes.
- **A live context with a streaming source.** Same result: the analyser sees nothing at all through the node.

What does work is how the app itself drives it: `st.addBuffers([L, R], [L.buffer, R.buffer])` to load a buffer,
then `st.schedule({ output: now + 0.05, active: true, input: 0, rate, semitones, tonalityHz: 14000, loopStart: 0,
loopEnd: 0 })`, read with an `AnalyserNode`. Headless Chrome runs the live graph fine (`AudioContext` state
`running`, clock advancing), so this route needs no sound device.

Resolution limit: an `AnalyserNode` with `fftSize` 32768 at 48 kHz has 1.46 Hz bins, which is about 4 cents at
440 Hz but about 16 cents at 110 Hz. Bass accuracy cannot be judged from the analyser; record the graph and
analyse the recording for that.

### HQ bass accuracy is a real error, not a pure-tone artifact

Measured by tapping the stretch node's output with a small worklet and analysing 0.96 s of exact samples (~1 Hz
resolution), so the result does not depend on the analyser's 1.46 Hz bins:

| input | shift | pure sine | bass-like tone (4 harmonics) |
| --- | --- | --- | --- |
| 110 Hz | +6 st | +12.3 cents | +13.0 cents |
| 110 Hz | -6 st | +22.2 cents | +19.9 cents |
| 55 Hz  | +6 st | - | +23.6 cents |

The error survives harmonics and gets worse as the note drops, so it is the stretch itself, not the test signal.

What that rules out: a pure-sine artefact, and any diagnosis that blames the test signal or the measurement. It does
not say which part of the stretch is at fault (grain size, transient handling, or the tonality setting), and it does
not transfer to the vendor module's internals, which we do not modify.

### Bass accuracy: the table below is SUSPENDED, do not quote it

A corrected null test (two incommensurate tones, 110 Hz plus 137.3 Hz, zero shift, rate 1) shows the stretch node
returns its input **sample for sample**: lag 0, peak difference 0.00000 over a full second, first divergent sample
none. A bit-identical pass-through cannot be 5 cents sharp, so the 5-7 cent reading at zero shift came from the
measurement window (reaching into the silence before the scheduled start, or crossing a tap chunk boundary), not from
the engine. Every number in the table below inherits that flaw and is withdrawn until each point is measured inside a
window proven clean: null test first, then the shift, and any point whose null test is not bit-identical is discarded.

### Bass accuracy, at a resolution that can decide it

4 s of exact samples, parabolic interpolation on the peak (not the bin), Hann window. Resolution is stated with
each figure; "margin" is how far the reading sits from the 10-cent requirement in units of that resolution.

| input | shift | error | resolution | margin |
| --- | --- | --- | --- | --- |
| 110 Hz | -6 st | 22.2 cents | 5.6 cents | 2.2x, decisive: outside |
| 110 Hz | -3 st | 24.3 cents | 4.7 cents | 3.0x, decisive: outside |
| 110 Hz | +3 st | 17.3 cents | 3.3 cents | 2.2x, decisive: outside |
| 110 Hz | +6 st | 12.3 cents | 2.8 cents | 0.8x, not decisive: at or just past the line |
| 440 Hz | +6 st | 1.7 cents | 0.7 cents | 12x inside |

Script: tests/browser/hq-bass-measure.py

### Four traps in measuring the stretch node by hand (all four caught the hard way)

Driving `/vendor/SignalsmithStretch.mjs` directly is possible but four things silently produce a plausible, wrong
number. Anyone measuring it again should clear all four before trusting a figure.

1. **`addBuffers` takes the buffers away.** The call transfers the `ArrayBuffer`s, so the array you passed is detached
   afterwards and `L[i]` reads `undefined`. A null test written against it compares `NaN`, every difference compares
   false, and the test reports "bit-identical" no matter what the node did. Keep a `.slice()` copy before the call.
2. **The tap's frame counter is per worklet, not per run.** Without resetting it, the window's offset is in the tap's
   own timeline and lands past the end of the source, which again makes the comparison read as a pass.
3. **A single tone cannot be aligned.** 110 Hz has a 436.36-sample period, and 0.5 s is exactly 55 cycles, so a
   sample-for-sample comparison at a half-second offset matches whether or not the output is the input. Cross-
   correlation has the same problem: it finds a peak at every multiple of the period. Use an incommensurate two-tone
   signal for alignment and the pure tone only for pitch.
4. **The analysis window must sit wholly inside the played part of the buffer.** With a 13 s source and a 9 s capture
   the window can run past the end of the buffer; the reading then includes whatever the node emits beyond it and the
   pitch comes out a few cents off for reasons that have nothing to do with the engine.

State of the bass row after all four fixes: the source slice reads 0.00 cents and the output window still reads 5.36
cents at zero shift, with a peak sample difference of 1.03 against a signal whose own peak is 0.52. That is not a
pass-through and not a clean measurement either: the alignment is not yet right, so the row stays **unmeasured**.
The next route is to stop driving the node by hand and measure the app's own graph instead (import a generated tone
as a track, apply the set key, tap the master output), because the app is what the number has to describe.

### Key-shift accuracy through the app's own graph (110 Hz, first defensible figures)

Chain measured: decode -> engine -> deck -> limiter/trim -> master output, tapped with a worklet that posts whole
quanta and a 5.4 s analysis window (Hann, parabolic peak). Control row: no set key, **110.0000 Hz, 0.00 cents**, so the
chain is pitch-transparent when it is not shifting. Every shifted row below is therefore the shift, not the harness.

| shift | measured | error | resolution | margin |
| --- | --- | --- | --- | --- |
| -1 st | 103.6006 Hz | -3.77 cents | 3.08 cents | 2.0x inside |
| +1 st | 117.6964 Hz | +17.08 cents | 2.75 cents | 6.2x outside |
| +2 st | 125.2257 Hz | +24.43 cents | 2.59 cents | 5.6x outside |
| +3 st | 133.1353 Hz | +30.47 cents | 2.45 cents | 12x outside |
| -3 st | 91.1082 Hz | -26.22 cents | 3.46 cents | 4.7x outside |
| -6 st | 76.8352 Hz | -21.20 cents | 4.12 cents | 2.7x outside |

Read: at 110 Hz the shift is exact only at zero, close at one semitone, and 17 to 30 cents out from two semitones
on. The error grows with the size of the shift and flips sign with its direction. Script: tests/browser/hq-app-path.py.
### The same chain at 55 Hz and 220 Hz (one octave either side)

Same harness, same clean control at each frequency (0.00 cents, 0.00 Hz error), longer analysis window at 55 Hz.
`python3 tests/browser/hq-app-path.py "<shifts>" <f0> <window_seconds>`.

| f0 | shift | measured | error | resolution | margin |
| --- | --- | --- | --- | --- | --- |
| 55 Hz | +1 st | 58.8371 Hz | +16.75 cents | 1.48 cents | 11x outside |
| 55 Hz | +2 st | 62.4555 Hz | +20.08 cents | 1.40 cents | 14x outside |
| 55 Hz | +3 st | 66.6573 Hz | +32.80 cents | 1.32 cents | 25x outside |
| 220 Hz | +1 st | 234.0973 Hz | +7.53 cents | 1.37 cents | 5.5x outside |
| 220 Hz | +2 st | 248.0999 Hz | +8.10 cents | 1.30 cents | 6.2x outside |
| 220 Hz | +3 st | 262.7573 Hz | +7.47 cents | 1.22 cents | 6.1x outside |

Read: the error is not a constant offset, it falls as pitch rises. Up one semitone it is 16.8 cents at 55 Hz, 17.1 at
110 Hz, 7.5 at 220 Hz. Up three semitones it is 32.8, 30.5, 7.5. So 220 Hz sits just inside the 10-cent line and both
lower octaves sit far outside it; the 10-cent crossing for upward shifts lies between 110 Hz and 220 Hz. The direction
of the error also flips with the sign of the shift, which rules out a plain tuning offset.

Hypothesis, not a finding: an error that scales roughly with 1/f and grows with shift size points at a fixed-time
artifact in the shift stage (grain or crossfade boundary, fractional-delay quantisation), not at the resampling ratio
itself. Isolating the stage means measuring the stretch output before the shifter, which is the next step on this row.

Still not measured: the intermediate semitones between the three probes, and the stage that owns the error (every
figure above is a measurement of the whole chain, not a diagnosis of one component).

### Isolation: the Signalsmith node driven alone (10:07)

Harness: tests/browser/hq-direct-drive.py. Node created with the app's own options, scheduled with the app's own
parameters (rate 1, tonalityHz 14000), same two-tone track, same context rate (44100), same tap and window method.
No deck, no engine graph, no limiter, no decode. Chain measured: stretch node -> tap.

| f0 | shift | node alone | app graph (earlier table) | difference |
| --- | --- | --- | --- | --- |
| 110 Hz | +1 st | +17.08 c | +17.08 c | 0.00 |
| 110 Hz | +2 st | +24.43 c | +24.43 c | 0.00 |
| 110 Hz | +3 st | +30.46 c | +30.47 c | 0.01 |
| 220 Hz | +1 st | +7.50 c | +7.53 c | 0.03 |
| 220 Hz | +3 st | +7.46 c | +7.47 c | 0.01 |

Result: the shift error is in the node, not around it. Decode, deck, limiter and output add nothing measurable
(differences 0.00 to 0.03 cents against resolutions of 1.7 to 2.8 cents).

Correction to the earlier control: the app-graph control (no set key) read 0.00 cents because with no shift and rate 1
the deck plays a plain buffer source and never touches the stretch node. It proved the harness and the non-stretch
path are transparent; it did not prove the stretch node is. Driven alone at zero shift the node reads +6.38 cents at
110 Hz (res 2.91) and +3.40 cents at 220 Hz (res 1.96). The second tone in the same window reads +2.72, +1.56 and
+0.79 cents at 220 Hz for 0, +1 and +3 st, so the error differs between tones in one window: not a single ratio error.
Not yet known: whether the zero-shift offset is node behaviour or window leakage from the node's own modulation. A
bit-for-bit zero-shift comparison against the source is what separates them and is not done.

### Zero-shift null and configure() grid, node alone (10:16)

Harness: tests/browser/hq-node-grid.py "<shifts>" <f0> <win> '<configure json>'. Chain: Signalsmith node -> tap, 44100 Hz,
4 s window (resolution 3.3-3.9 cents at 110 Hz, 1.65-1.96 at 220 Hz). One run per cell, no repeats yet.

Null test (rate 1, 0 st, 4096 samples, integer lag searched 0..3 s from the window): NOT bit-identical. Best peak
difference 0.017 to 0.40 against a signal peak of 0.5, and the best lag changes run to run, so no true alignment was
found. Reading: the node at rate 1 is an STFT resynthesis, not a pass-through, or its latency lies outside the search.
Unresolved which. The earlier 'bit-identical' result was the deck's plain buffer path, not the node.

| config | 110 Hz 0 st | 110 +1 | 110 +3 | 220 Hz 0 st | 220 +1 | 220 +3 |
| --- | --- | --- | --- | --- | --- | --- |
| default preset | 6.36 | 17.07 | 30.45 | 3.40 | 7.50 | 7.46 |
| block 50 / int 12.5 (app 'smooth') | 3.07 | 13.19 | 17.23 | 8.90 | 25.37 | 36.27 |
| block 20 / int 5 (app 'punchy') | 16.32 | 2.90 | 41.11 | 26.10 | 15.37 | 36.54 |
| block 100 / int 25 | 8.92 | 25.39 | 36.68 | 2.42 | 11.63 | 10.24 |
| block 200 / int 50 | 2.45 | 11.78 | 10.49 | 2.00 | 1.78 | 4.58 |

Cents, signed. Not monotonic in block size and the 0-st offset moves with config, so these are not a stable bias.
Only block 200 / int 50 comes near the line (110 Hz at 10.5 to 11.8, about 3x resolution above 10; 220 Hz inside).
Cost of 200 ms blocks (latency, CPU, transient smear) is not measured. Nothing in the app was changed.

### Phase-slope estimator, single tone, node alone (10:19)

Harness: tests/browser/hq-node-phase.py "<shifts>" 110 8 '<configure json>'. Single 110 Hz tone, 8 s window, 0.25 s
demodulation blocks, unwrapped phase, linear fit; error bar is 2 sigma of the fit slope.

Estimator validation first (no node, synthetic tone, known shift, small noise): known 0 / 5 / 17 / 30 / -17 cents read
0 / 5 / 17 / 29.998 / -17 cents, error bar 0.000 to 0.002 cents. It reads a known 17 cents back.

| config | 0 st | +1 st | +3 st | note |
| --- | --- | --- | --- | --- |
| default | 6.20 | 10.79 | 10.30 | rerun: 6.20 / 10.79 / 10.29 |
| block 200 / int 50 | 3.99 | 7.95 | 7.52 | one run |

Fit residual is tiny (error bar under 0.01 cents, 32 blocks), so on a clean tone the node output is a steady tone at a
fixed frequency offset. Runs repeat to 0.01 cents.

Verdict: the two-tone DFT table is withdrawn for shifted rows. It read +17.1 and +30.5 cents at 110 Hz +1/+3; a single
tone reads +10.8 and +10.3. The 0 st row agrees (6.38 DFT, 6.20 phase), so the node does offset a held tone by about 6
cents with no shift. Cause of the DFT overstatement is not isolated (second tone interaction is the likely one, unproven).
Not measured: music, other frequencies by this method, what the 6 cents is.

### Phase-slope table, three pitches, default config, node alone (10:23). Replaces every DFT row above.

Single tone, 8 s window, demodulation block = 13.75 cycles of the tone. Validated at each pitch on a synthetic tone with
known shifts 0 / 5 / 17 / 30 / -17 cents (all read back within 0.005 cents; error bar 0.001-0.008). A first 220 Hz run
with a fixed 0.25 s block FAILED validation (17 cents read as -14.5, phase aliasing) and was discarded; the block now
scales with pitch and the 55 and 110 Hz rows were re-validated or kept only where validation passed.

| pitch | 0 st | +1 st | +3 st | 2-sigma fit bar |
| --- | --- | --- | --- | --- |
| 55 Hz | +14.22 | +22.18 | +19.64 | <= 0.02 cents |
| 110 Hz | +6.20 | +10.78 | +10.30 | < 0.01 cents (rerun agrees to 0.01) |
| 220 Hz | +3.55 | +7.18 | +6.66 | < 0.01 cents |

Cents, signed, clean single tone, 44100 Hz. Error scales about 1/f. The zero-shift offset is nearly constant in Hz (0.39, 0.45, 0.45 Hz at
110, 220, 55 Hz); the +1 st offset is 0.73, 0.97, 0.75 Hz at 110, 220, 55. A roughly fixed offset in Hz is a
hypothesis for the cause, not a finding. 220 Hz is inside 10 cents at all three rows; 110 Hz is 0.3 to 0.8 cents above; 55 Hz is 14 to 22. One run
each at 55 and 220. Not measured: music, config changes, what the constant offset in Hz is.

### P4: AUTO MIX through the real UI (12:21)

Harnesses: tests/browser/auto-mix-gate.py (loaded straight onto the decks) and tests/browser/auto-mix-demo.py (through the
real drop-import path, grid computed by the app's own worker). Chain: button click -> plannerGate -> LiveTransitionRunner.arm.
Text is what the user sees next to the control. Synthetic audio only (a kick plus hat at 124 BPM, 150 s, and two sines).

| case | shown to the user | armed |
| --- | --- | --- |
| no tracks | "Load a track on both decks first." | no |
| two sines (no grid) | "track A: no beat grid (no beat grid yet)" | no |
| drums 8A + drums 2A (tritone) | "Harmonic protection: deck A is 8A and deck B is 2A, ... refused rather than warned about." | no |
| built-in demo pair, 72 s each | "track A has no downbeat with 64 bars of measured grid after it" | no |
| two imported 150 s drum tracks, deck A stopped | "Deck A must be playing: it is the track you mix out of." | no |
| same pair, deck A playing | "Automatic transition armed: the planner accepted this pair. It starts on the next bar." | yes |

Wording defect found and fixed (tests/p3/refusal-wording.test.ts, fails on the old code with "no beat grid (no beat grid yet)"): refusal now reads "track A: no beat grid yet".
Not measured here: that the armed transition, once it runs for its 64 bars, keeps the output level within 3 dB. The
planner's level model is unit tested (src/engine/mix/mix.test.ts, SYNTHETIC band model); the executed path in the live
graph needs about 130 s of real-time playback per run and has not been measured.

### P4: master level while an armed transition runs (12:30), a weak result

Harness: tests/browser/auto-mix-level.py. Chain: both decks -> master -> tap, RMS per 0.5 s, deck A playing, AUTO MIX armed
through the real button, 56 s recorded (112 values). Two imported 150 s drum tracks, SYNTHETIC, the SAME material on both
decks, which is the easy case for a level model (two coherent copies cannot cancel the way two different tracks can).

Result: RMS stayed between -19.09 and -20.62 dB for the whole recording, a 1.5 dB range, so no 3 dB dip at 0.5 s
resolution. The recording is not aligned to the transition: I did not stamp where it begins, so I cannot say which values
are inside it. A repeating 15 s ramp (-19.4 rising to -20.6) appears four times and is not explained.
This does NOT close the row. Needed: different material on each deck, the transition's start marked in the series, and a
real-track pair. The row stays open.

### P4: aligned level run with different material on each deck (12:32): inconclusive

Same harness, deck B now a different synthetic track (sub-bass kick, snare on 2 and 4, short hats) against deck A's
kick and hat, both 124 BPM. The arm moment is marked in the tap (index 12 of 107 values, 0.5 s each).

Result: the RMS series after the mark is identical to the same-material run to 0.01 dB (flat at -20.60 to -20.62 dB
with the same -19.39 ramp repeating every 15 s). Different material on B should change the level once B is mixed in. It
did not. So this run cannot show that B was ever audible at the master, and no dip claim can rest on it. Either the
transition had not started within 24 s of arming, or the tap is not hearing what is mixed, or B is not reaching the master.
Not isolated. Next: per-deck taps and the runner's own snapshot of its lane values during the run, to see whether the
armed transition runs and where B's signal goes. The row stays open and this number must not be quoted as a pass.

### P4: the armed transition does run; the audio taps disagree about it (12:36)

A read-only debug handle `window.__g31lt` (the LiveTransitionRunner, same pattern as `__g31`) was added to App.tsx so a
harness can read the runner's own state. Trace, sampled every 2 s after pressing AUTO MIX (tests/browser/auto-mix-level.py):

| t after arm | phase | progress | deck B playing | crossfader | deck A position |
| --- | --- | --- | --- | --- | --- |
| 0 s | armed, starts in 0.33 s | 0 | no | 0 | 28.70 s |
| 2 s | running | 0.22 | yes | 0 | 30.74 s |
| 4 s | running | 0.49 | yes | 0 | 32.79 s |
| 6 s | running | 0.76 | yes | 0 | 34.95 s |
| 8 s | idle (finished) | - | yes | 1 | 36.84 s, then frozen |

So the shape is Seamless blend (16 beats, 8.1 s), it starts when armed, B starts, the crossfader ends on B and A stops.
That part of the row is now measured, not assumed.

Unresolved: taps placed on each deck's xfade node read deck B at -180 dB (exact silence) for the 15 s after arming while
the runner says B is playing and its gain is 1, and deck A reads a constant -18.7 dB even after A has stopped. Those two
readings contradict the runner state, so either the tap points are not where I think in the graph or B really emits
silence. Not isolated. No level or dip claim is made. If B truly is silent that is a P4 bug and the next run produces the
failing test; if it is the tap point it is a harness error.

### P4: the lane values actually applied to the decks' audio params during the run (12:38)

Read from the real AudioParams (`gain.value`) every 1.5 s after arming, Seamless blend (16 beats), dB for EQ bands:

| progress | A fader | A low / mid / high | B fader | B low / mid / high |
| --- | --- | --- | --- | --- |
| armed | 1 | 0 / 0 / 0 | 0 | 0 / 0 / 0 |
| 0.19 | 1 | 0 / -0.2 / -0.2 | 1 | -40 / -12.6 / -12.6 |
| 0.39 | 1 | 0 / -1.5 / -1.5 | 1 | -40 / -5.4 / -5.4 |
| 0.60 | 1 | -40 / -5.2 / -5.2 | 1 | 0 / -1.6 / -1.6 |
| 0.80 | 1 | -40 / -12.3 / -12.3 | 1 | 0 / -0.2 / -0.2 |
| 1.00 | 0 | -40 / -40 / -40 | 1 | 0 / 0 / 0 |

This is the specified shape: B's bass is held at -40 dB until the bass swap at beat 8 (progress 0.5) while A's bass
leaves at the same moment, mids and highs cross at equal power, A ends fully cut. So the parameter chain is correct and B
is not muted by a gain left at 0. What is still not shown is the audio itself: my per-deck taps read B as silent, which
disagrees with these gains, so the taps are suspect and I do not use them. Master-level dip through the blend, with B's
presence verified in the output, remains unmeasured. No dip claim made.

### P4: master output through an armed blend, B marked by a tone (12:43). Replaces the inconclusive level runs above.

Harness: tests/browser/auto-mix-tone.py. Deck A: kick and hat at 124 BPM. Deck B: a different drum pattern plus a steady
1760 Hz tone at 0.12 amplitude that deck A does not contain, so B's presence shows as energy at 1760 Hz in the master.
Chain: master output (eng.post) -> tap, 0.5 s blocks of RMS and a 1760 Hz Goertzel magnitude, each stamped with the audio
clock; runner phase and progress sampled every 0.25 s on the same clock. SYNTHETIC, 150 s tracks, 44100 Hz.

| audio time | runner | master RMS | 1760 Hz |
| --- | --- | --- | --- |
| 17 to 42 s | armed (from 41.2) | -19.4 to -20.6 dB | -72 to -100 dB (noise floor) |
| 42.5 s | running, B starts | -20.6 dB | -61 dB |
| 43 to 46 s | running | -20.7 to -20.1 dB | -41 to -27 dB |
| 46.5 s | running, lowest point | -21.22 dB | -24.8 dB |
| 47 to 49.5 s | running to progress 1.0 | -19.4 to -17.8 dB | -24 to -22 dB |
| 50 s onward | idle, B alone | -18.9 to -19.1 dB | -22.6 dB steady |

Result: B is audible at the master. The 1760 Hz energy rises about 58 dB above its floor as the blend runs and stays
steady at -22.6 dB after A has left. Worst level during the blend is -21.22 dB against -20.6 dB just before: a dip of
0.6 dB at 0.5 s resolution, inside the 3 dB limit. After the blend the output sits 1.5 dB above where it started
(-19.1 against -20.6 dB). That is a level step between the two tracks, not a dip; whether it is B's added tone or a
missing loudness match is not separated here.
Earlier per-deck taps that read B as silent were wrong and are not used. Still unexplained: a 15 s repeating level
ramp (-19.4 decaying to -20.6) that appears with A alone and with B alone. Caveats: synthetic, one run, one shape
(Seamless blend), 0.5 s resolution, no real tracks.

### P4: cancel an automatic transition (12:48), "reversible before execution"

Before: no control in the app called LiveTransitionRunner.cancel(). Failing-first run on the old UI (tests/browser/auto-mix-cancel.py):
no Cancel button while armed or running, and the transition ran to its end (A stopped, crossfader on B).
Change: a Cancel button beside AUTO MIX Start while a transition is armed or running; cancel() now also stops the incoming
deck if the runner had started it (before, an abort mid-blend would have left both tracks playing).
After, same harness, real button, real graph:
- cancelled while armed: phase idle, A playing, B stopped, A fader 1, B fader 0, EQ 0 dB on both, crossfader unchanged.
- cancelled mid-blend (B playing, B bass at -40 dB, mids at -2.1 / -4.2 dB): phase idle 2.5 s later, A playing, B stopped, A fader 1, B fader 0, all EQ back to 0 dB, crossfader back at A.
Not checked: that the B-stop line alone is what the mid-blend case needs (the old runner code was not re-run against the new
button); one run each; no screenshot yet of the button's placement.

### P4: the Live AUTO MIX start comes from the Position Engine (13:05), "(ii)"

Before: startAutoMix armed `builtinShapes()[0]` with a next-bar start (`{ kind: 'bars', bars: 0 }`), so the blend began at whatever
bar line came next, not at a phrase boundary of A and not at a window the Position Engine had scored.
Change: `pickLiveCandidate(a, b, posSec, leadSec, cuesA)` in src/engine/livegate.ts takes `candidatesFor(a, b, cuesA)` (already sorted
best first) and returns the first candidate whose `aSec` is at least 1.5 s ahead of A's playhead, with the reason string the status
line shows; when none is ahead it refuses in a sentence ("Every phrase-aligned mixing window found for this pair starts before deck
A's playhead ... Seek deck A earlier"), and when no grid exists it refuses with "trusted bar grid". No next-bar fallback.
App.tsx arms with `arm(shape, startChoice, 0, { aSrc, bSrc, bars, kind })`, which is the candidate path the runner already had.

Failing-first: tests/p3/live-candidate.test.ts asserts the chosen `aBar % 8 === 0`, that it is a phrase of A's map, that it is
>= pos + 1.5 s, and that it is NOT the next bar line (`not.toBeCloseTo(ceil(pos/barS)*barS)`); the old next-bar start fails that last
assertion. SYNTHETIC tracks, 124 bpm, hand-written bar energies (same construction as tests/position.test.ts). Not real music.

Through the real app (tests/browser/auto-mix-cancel.py, two dropped 150 s drum tracks, deck A playing): the status line read
"Automatic transition armed: the planner accepted this pair. Classic outro mix, 16 bars from 110 s on deck A (bar 57, a phrase start):
A outro over B intro, ... tempo gap 0.0%, key 5 steps apart, ...". Bar 57 is a phrase start (56 % 8 == 0), and the announced start
(110.32 s) is where the runner armed.
Two things this run does not prove: (1) the next bar line in that run happened to be bar 57 as well, so the browser run alone does not
separate "phrase boundary" from "next bar" - the unit test does that; (2) the top-scored window is 110 s into a 150 s track, so pressing
Start early arms a blend that begins ~106 s later. That is the rule as specified (top-scored, not earliest), and it is a product question.

### P4: the Cancel control reads as disabled when nothing is armed (13:05)

Cancel is now always in the AUTO MIX row and carries `disabled` plus 0.45 opacity while the runner is idle; it is enabled while a
transition is armed or running. Two screenshots from the real app, same row, 1440 wide: /downloads/automix-cancel-idle.png (Cancel grey,
Start normal) and /downloads/automix-cancel-running.png (both normal). Harness reads the attribute and the computed opacity in both
states: idle {disabled: true, opacity: 0.45}, armed {disabled: false, opacity: 1}.

### P4 correction: the Live start is the EARLIEST window ahead (13:09), decided by the lead

The first version took the best-scored candidate ahead of the playhead; on the 150 s test tracks that window sat 110 s into A,
so pressing Start armed a blend about 106 s away. The lead's decision (recorded in docs/KNOWN_ISSUES.md, "Decisions taken on his
behalf by the lead"): the earliest phrase-aligned window ahead that the planner gate already accepts, same refusals, no new score
floor invented (the planner has no per-candidate score floor today; its acceptance is the pair gate plus the candidate's own honesty
notes, which are shown in the status line). Ties on start time go to the higher score.
Failing first: with the old `ahead[0]` (top score) line restored, the new test fails - it picked 201.29 s where the earliest window
is 15.48 s. After the change: 6 tests in tests/p3/live-candidate.test.ts pass, and the reason string says "the earliest window ahead
of the playhead" plus the start of the best-scored window when that one is later.
Not re-run through the browser after this change; the harness run that produced bar 57 was the top-scored version.
Through the real app after the change (tests/browser/auto-mix-cancel.py, two dropped 150 s drum tracks, A playing): status line read
"Main to main swap, 16 bars from 64 s on deck A (bar 33, a phrase start), the earliest window ahead of the playhead, score 35 (the
best-scored window ahead starts at 110 s, too far off for a live start): A near its end, B near its start, ... bar line uncertain ...
key 5 steps apart ...". The blend armed at source 63.87 s, which is bar 33 (32 % 8 == 0, a phrase start) while the next bar line would
have been bar 34 - so this run does separate "phrase boundary" from "next bar". Cancel was disabled at idle and enabled when armed, and
cancelling while armed and mid-run left A playing and B stopped, as before.
Worth knowing: the earliest window on this pair scores 35/100, and the reason list says why (both tracks busy in the mid-range, bar line
uncertain). The rule the lead set takes it anyway, because the pair gate has already accepted the pair; there is still no per-candidate
score floor. If a floor is wanted, that is the next decision, not a silent change.

### P4: what is armed, visible in the row (13:15)

The status line already said which window was armed, but a DJ looking at the control could not tell. The AUTO MIX row now shows
"<type>, <bars> bars, from <n> s on A" while a transition is armed or running, and clears on Cancel and on finish.
Real app, tests/browser/auto-mix-cancel-shot.py: idle row text "AUTO MIXStartCancel" with Cancel disabled at 0.45 opacity; armed row
text "AUTO MIXStartCancelMain to main swap, 16 bars, from 64 s on A" with Cancel enabled at opacity 1. Row grew 368 -> 432 px wide,
height unchanged at 26 px, no clipping at 1440 (screenshots /downloads/automix-armed-idle.png and automix-armed-running.png).
Unit tests unchanged by this (UI only); full suite re-run below.

## P4 echo-out, piece 1: the send/return exists and the tail is measured (9 Dec 13:24)

Built: `Engine.echoOn(deck, beatSec, { division, feedback, wet })` / `echoOff(deck)` in src/engine/engine.ts. Deck's post-fader
output -> send gain -> delay (beat/2 by default) -> feedback loop -> wet gain -> master bus, on a path of its own, so pausing the
deck or cancelling its gain automation does not stop the repeats. `echoOff` closes the SEND and leaves the loop ringing; the return
is muted once the tail is 60 dB down, so nothing stays open on the master. `echoParams` (pure) holds the maths: half-beat default,
feedback capped at 0.85 so the tail always decays, 10 ms delay floor.

Unit: tests/p3/echo-params.test.ts, 5 tests, pass (division, feedback cap, delay floor, missing beat, wet clamp).

Measurement, through the real app (tests/browser/auto-mix-echo.py): a 30 s drum track carrying a steady 1760 Hz tone on deck A,
124 bpm, tap on `eng.post` (master -> compressor -> post), 0.25 s buckets of RMS and of the 1760 Hz quadrature amplitude.
- Echo off, dry only: tone column steady at -22.6 dB.
- echoOn at 5.94 s (delay 0.2419 s = half a beat, feedback 0.45, wet 0.7): tone column rises to -19.3 dB (+3.3 dB, the return
  adding an uncorrelated copy).
- A paused at 8.45 s, send closed, nothing else touched: the tone column reads -22.10, -28.67, -35.84, -43.04, -50.27, -57.38,
  -64.49, -71.61, -81.99 dB at 0.25 s steps, i.e. -6.9 dB per 0.242 s repeat against the -6.94 dB that 20*log10(0.45) predicts.
  Silence at 10.93 s, 2.48 s after the deck was paused; the computed tail to -60 dB is 2.09 s.
- Chain measured: master output tap, so it includes the limiter and compressor on the master; one run, one tone, synthetic material.
Still open for echo-out: the dry cut (a `Kind 'echo-out'` whose curves cut A's dry signal while the send opens), reachable from
AUTO MIX, and a tail measurement at more than one feedback value.

## P4 echo-out, piece 2: the transition type itself (9 Dec 13:30)

`Kind 'echo-out'` now exists in seamless.ts, with a candidate window in position.ts (A's last full phrase, the same window the
outro mix uses), and `LiveTransitionRunner.arm` opens the send at the blend start and closes it at the blend end when the kind is
echo-out. Cancel and finish both close the send on both decks, so an aborted echo-out cannot leave a return open.

Curves: A's low, mid and high bands leave at beat L/2 - 2 and B arrives at beat L/2, so two beats of the blend are A's echo alone.
tests/p3/echo-kind.test.ts asserts exactly that from the curve data (first beat where eqLow > 0.5 is before the first beat where
xfade > 0.5, gap >= 2 beats), that the candidate sits on a phrase boundary, and that the bass hand-off stays inside the blend.

Wiring, through the real app (tests/browser/auto-mix-echo-kind.py, two 40 s drum tracks, A playing, blend armed through the runner
with an echo-out candidate):
- armed: phase armed, `echoState(0)` null (the send is created when the blend starts, not before).
- running: phase running, A and B both playing, `echoState(0)` = { delay 0.2419 s, feedback 0.45, wet 0.7, send 1 }; B's low and mid
  are at -40 dB, so the incoming deck is still held back while A's bands are already leaving.
- cancelled: phase idle, A playing, B stopped, `echoState(0).send` 0.
Not measured: the audible tail driven by the armed transition (piece 1 measured the tail from a direct call), and the shape's own
sound by ear. AUTO MIX will pick this window when it is the earliest ahead, which depends on the pair.

### Echo-out tail through the armed transition: INCONCLUSIVE, harness committed (9 Dec 13:35)

tests/browser/auto-mix-echo-tail.py arms an echo-out blend through the real runner (A carries a 1760 Hz tone, B is the same drums
without the tone) and reads the 1760 Hz amplitude on the master tap in 0.25 s buckets. Two runs, both inconclusive, and the reason is
the design, not the engine: B's hats put energy in the 1760 Hz band, so after the blend the tone column cannot be told apart from B.
Series from the second run: -22.6 dB dry, -31.0 dB while A's bands are cut (echo only), around -19 dB once B is in, -22.8 dB after
the blend ends with B playing, then a single bucket at -72 dB when B is paused and -7 dB per bucket to silence. That last decay is
exactly the feedback rate (-6.94 dB per 0.242 s repeat), but it starts from a level far below the plateau, so it cannot be the whole
tail and the plateau cannot be separated from B's material. No number from this harness is used for anything.
Clean design for the next attempt: B must be a track with no energy at the measurement frequency (a 110 Hz sine with a synthetic
grid, or the drums low-passed at 500 Hz), and the tone column must be read from before the blend to well after it in one series.

### Echo-out tail, third run: an unexplained steady tone after the blend (9 Dec 13:37) - OPEN

Harness changed so B cannot contaminate the band: B is now kick only (the hat generator is skipped when kind is 'K'), A carries the
1760 Hz tone. Same armed echo-out blend (16 beats, delay 0.2419 s, feedback 0.45, wet 0.7).
Series (1760 Hz amplitude on the master tap, 0.25 s buckets): -22.6 dB dry, -31.0 dB while A's bands are cut and only the echo is
left, -19.0 to -19.5 dB while B is in, a dip to -41.6 at 18.87, back to -22.4 at 20.12, then from the moment the blend ends
(tDone 21.58, A paused, B playing, send 0) a steady -22.6 dB all the way to 25.1 s, flat to 0.05 dB.
That is A's dry tone level, held for at least 3.5 s after the deck was paused and the send closed. B is kick only, so it is not B.
Either something leaves deck A's signal on the master after a transition ends, which would be a real defect, or the tap is not
measuring what I think it is. Not resolved, not explained, no number from this run is used. Next run: read deck 0's playing flag,
its gains and echoState at each bucket, and repeat the same series with the echo never armed, to see whether the steady tone is
there without any echo at all.

### The steady tone after a blend: the tap is honest, and a plain blend shows it too (9 Dec 13:40)

tests/browser/auto-mix-after-blend.py, one page load, tone deck A, kick-only deck B, master tap, 0.25 s buckets:
- Case A, control, NO transition: A plays (-22.6 dB), then A is paused by hand at 10.6 s. The tone leaves the master completely:
  -65.99 dB at 10.78, -180 dB from 11.03 to 13.53. So the tap does report silence when the deck stops; the instrument is honest.
- Case B, a plain outro-intro blend (no echo armed anywhere): A replays from 0 (-22.6 dB), the blend cuts A's bands (-31.06 dB from
  15.78 to 18.53), B comes in (-23 dB), and after the blend ends the master holds a steady 1760 Hz again: -22.6 dB from 22.28 s all
  the way to 29.78 s, flat to 0.05 dB.
Conclusion so far: the steady tone is NOT the echo path and NOT the tap. It is on the path a transition ends on, and it shows with a
plain outro-intro blend, so it would affect every transition type. What is not yet established is the cause: either deck A keeps
producing audio after finish() pauses it, or something in the finish path leaves A's signal connected to the master. Next run reads,
per bucket: decks[0].playing, decks[0].xfade.gain.value, the three band gains, engine.xf and the runner phase, in the same series.

### CORRECTION (9 Dec 13:42): the steady tone was my harness, not the app

The two entries above say a steady 1760 Hz tone survives a transition and might be deck A's signal left on the master. That reading is
WITHDRAWN. The probe run settled it the other way:
- After the blend ended: decks[0].playing false, decks[0].xfade.gain 0.000, all three band gains 0.0 dB, engine.xf 1, runner idle, and
  the tone still read -22.6 dB. Deck A could not have been the source.
- Then the deck identities: eng.decks.map(d => d.meta.name) returned ['DrumsA', 'DrumsA'] - BOTH DECKS HELD THE TONE FILE. The
  harness clicked the two Load buttons by row index and loaded the same track into both decks, so after the blend the tone on the
  master was deck B, correctly playing its own file.
- Control for the tap: with no transition at all, pausing deck A by hand took the master from -22.6 dB to -180 dB within one bucket.
  The tap reports silence when the deck stops.
So: no defect found, no fix made, and the earlier "could affect every transition" framing is wrong. What did go wrong is the same class
of mistake as the earlier B-silent taps: a harness whose deck assignment was never checked. The check that would have caught it in one
line is eng.decks.map(d => d.meta.name) at the top of every browser harness; it is now in auto-mix-which-deck.py.
Still open from the echo work: the echo-out tail measured through an armed transition. That needs a harness with A = tone, B = a
distinct track with no energy at the measurement frequency, and the deck names asserted before measuring.

### Clean run, correct decks: no steady tone, and the echo tail is below B's kick splatter (9 Dec 13:45)

tests/browser/auto-mix-echo-tail2.py, deck names asserted before anything is measured (`names: ['ToneA','KickB']`, namesOk true),
echo-out blend armed through the runner (16 beats), master tap, 1760 Hz column, 0.25 s buckets:
- -22.6 dB dry, -31.06 dB while A's bands are cut (echo only), -19.0 dB once B is in, then the blend ends at 21.59 s.
- After the end (A paused, send 0, B playing): -51 dB plateau for ~3 s, then a noisy decay to -109 dB by 24.6 s, fluctuating with the
  kick (the kick's sharp attack splatters broadband, so it lands in the 1760 Hz band).
No steady tone at A's dry level anywhere after the blend. The withdrawn finding above is now fully explained by the deck mix-up, and
this run is the clean control for it.
Still not measured: the echo tail through an armed transition, because B's kick splatter sits in the same band at -50 dB and masks it.
The next harness needs B to be a low sine (no broadband attack) or the measurement to move to a band where B has no energy at all.

### Echo tail, low-passed B: still masked at -51 dB (9 Dec 13:47)

Same harness, B is now the kick low-passed at about 210 Hz (one pole, coefficient 0.03) so it has no hats at all. Deck names asserted:
['ToneA','KickB']. After the blend ends the 1760 Hz column sits at -50 to -53 dB for about 3 s and then falls to -110 dB. The kick's
attack still splatters enough at 1760 Hz to sit at that level, so the echo tail cannot be separated from it. A one-pole filter is only
-18 dB per octave; three octaves above the corner is not enough.
Next attempt must not rely on filtering B: either B is a low sine amplitude-modulated at the beat (sidebands at 110 +/- 2 Hz only, no
broadband attack), or the tail is read in a band where B provably has nothing, with B's own spectrum measured first as the control.

### Echo tail through the armed transition, clean harness (9 Dec 13:50)

tests/browser/auto-mix-echo-tail3.py: A = drums carrying a 1760 Hz tone, B = 110 Hz sine amplitude-modulated at the beat (detected
123.98 bpm, grid ok), deck names asserted (['ToneA','SineB'], namesOk true).
- Control, B alone: 1760 Hz column -80.2 dB (it has nothing in that band). The instrument and the material are now clean.
- Blend: -22.6 dB dry, -31.07 dB while A's bands are cut and only the echo is left (13.24-15.74), -19.0 dB with B in (16.24-18.49),
  blend ends at 23.87 s.
- After the end (A paused, send 0, B playing): -70.88, -72.53, -78.22, -82.02 dB at 0.25 s steps, then -80 to -86 dB, which is B's
  own floor. So no echo tail is visible after the blend at anything above -70 dB, about 40 dB below the blend's own level.
That contradicts the direct-call measurement in piece 1 (tail from -19 to -80 dB over 2 s), so one of the two paths is not doing what
I think. Candidate explanation, not yet tested: the shape cuts A's bands two beats before B arrives, so by the time the send closes the
delay line has been fed silence for seconds and has little left to repeat; in piece 1 the send was closed while A was still playing at
full level. If that is the cause, the echo-out shape needs its send closed when the bands cut, not at the blend end.
One run, synthetic material. Next: repeat with the send closed at the band cut (a one-line change in the shape or the runner) and see
whether the tail appears at the level piece 1 measured.

### Echo-out with the send closed at the band cut: same result, no tail after the blend (9 Dec 13:52)

Change: the runner now closes the send at the band cut (L/2 - 2 beats) instead of at the blend end, and finish/cancel only close a
send that is still open (echoState.send), so a closed line is not re-opened.
Series, same harness: -22.6 dB dry, -31.07 dB from the band cut to 15.27 s (flat, not decaying), -19.0 dB with B in, then a decay to
-54 dB at 19.8, a flat -54 to -59 dB until 22.5, then -64, -78 at 23.3 and -80 to -86 dB (B's floor) to the end.
So moving the close did NOT produce a tail after the blend; the post-blend result is the same as before (nothing above -70 dB). The
candidate explanation in the previous entry is therefore not confirmed.
Two things in both series do not fit my model of the path and are now the real question: (1) with A's bands still open (blend start to
the cut) the echo return does not add the ~3 dB an uncorrelated copy would, and (2) with the bands cut the level sits flat at -31 dB
for 2.5 s instead of decaying at the feedback rate. Both suggest the send is not fed from where I think it is, or that the band lanes
do not cut the way the curves say. Next: instrument the send itself (send gain, delay output, wet gain) instead of inferring from the
master tap.

### CORRECTION (9 Dec 14:05): the echo return does add, the send is fed, and the flat level was A before the blend. One real defect found (low band), fixed.

Instrument: the delay-output tap in the previous runs was attached to `eng.echoDelayNode(0)` **before** the echo exists (the runner
creates it at the blend start), so the analyser had no input and read digital silence (-180 dB) for the whole run. That is what made
"the echo return adds nothing" look true. tests/browser/auto-mix-echo-probe3.py attaches lazily on the first bucket where the node
exists and records `attachAt`. Every earlier echo number that depended on the delay tap is withdrawn; the master-tap numbers are not
affected by that bug, only by the misreading below.

Per-bucket table (auto-mix-echo-probe3.py, A = drums carrying 1760 Hz, B = 110 Hz AM sine, deck names asserted ['ToneA','SineB'],
namesOk true; SYNTHETIC material, headless Chrome, ctx rate 44100). Columns: send gain, wet, fb, A low/mid/high, A crossfader,
A-post-fader RMS, send-node RMS, delay-output RMS, master RMS.

| t (s) | phase | send | wet | fb | L/M/H (dB) | xf | A RMS | send RMS | delay RMS | master RMS |
|---|---|---|---|---|---|---|---|---|---|---|
| 12.62 | armed | - | - | - | 0/0/0 | 1.00 | -17.1 | -180 | -180 | -18.6 |
| 15.57 | running | 1.00 | 0.70 | 0.45 | 0/0/0 | 1.00 | -20.5 | -20.5 | -23.8 | -20.5 |
| 16.84 | running | 1.00 | 0.70 | 0.45 | 0/0/0 | 1.00 | -23.7 | -23.7 | -19.7 | -22.1 |
| 17.84 | running | 1.00 | 0.70 | 0.45 | 0/-2.0/-2.0 | 1.00 | -14.8 | -14.8 | -18.7 | -17.8 |
| 18.09 | running | 0.00 | 0.70 | 0.45 | 0/-10.4/-10.4 | 1.00 | -29.1 | -115.8 | -13.3 | -18.5 |
| 18.71 | running | 0.00 | 0.70 | 0.45 | 0/-40/-40 | 1.00 | -55.2 | -180 | -33.0 | -38.4 |
| 19.17 | running | 0.00 | 0.70 | 0.45 | -40/-40/-40 | 1.00 | -55.3 | -180 | -44.4 | -24.9 |
| 19.97 | running | 0.00 | 0.70 | 0.45 | -40/-40/-40 | 1.00 | -55.2 | -180 | -70.4 | -16.3 |
| 20.75 | running | 0.00 | 0.00 | 0.00 | -40/-40/-40 | 1.00 | -49.4 | -180 | -177.5 | -29.6 |

What the numbers say:
1. **The send is fed, at unity.** send-node RMS equals the deck's post-fader RMS to 0.1 dB for every bucket while the send is open
   (-20.5/-20.5, -23.7/-23.7, -14.8/-14.8). It is tapped post-fader and post-EQ, as documented, so the band cut also stops the feed
   (visible at 18.09: send falls to -115.8 dB in the same bucket the bands go past -10 dB).
2. **The return adds.** Master sits 0.2 to 3.6 dB above the dry tap while the send is open, against -2.0 dB for the same pair in the
   armed phase (master = A alone). Small and phase-dependent because the return is a delayed copy of the same signal, not an
   uncorrelated one.
3. **The tail decays at the feedback rate.** After the send closes, delay output: -13.3, -33.0, -44.4, -53.1, -61.8, -70.4, -81.2,
   -114.3, -177.5 dB. From 18.71 to 19.97 s is 1.26 s = 5.2 repeats at 0.242 s, -37.4 dB, i.e. **-7.2 dB per repeat** against
   -6.94 dB predicted for fb 0.45 (within 0.3 dB, resolution 0.1 dB).
4. **The flat -31.07 dB was A before the blend.** In this harness the 1760 Hz column reads -31.07 dB for the whole armed phase (A
   alone, 12.10-14.91 s) and the previous runs' "flat -31.07" window was the same armed state, not a stuck level. The -54 dB plateau
   later in the series is A's 1760 Hz tone leaking through the mid peaking filter set to -40 dB (a peaking cut leaves band-edge
   leakage; it ends when the crossfader closes at 22.4 s).

**The real defect this found:** A's low band did not leave with the other two bands. In `buildLanes` the seamless branch hard-codes
A's low kill at `swapBeat` (half the blend) while mid and high follow the shape's curve, so for an echo-out the low stayed at 0 dB for
two beats after the band cut: the "echo gap" still had A's kick and bass at full level, and the delay was fed those two extra beats.
Measured before the fix: low 0 dB at 18.71 s while mid/high were at -40 dB, low only reaching -40 dB at 19.17 s.

Failing first: `tests/p3/echo-kind.test.ts` now asserts on the built lanes that A's low, mid and high are all below -35 dB at beat 15.5
(inside the gap: bands cut at beat 14, B arrives at beat 16). It failed with `expected 0 to be less than -35`. Fix: `shapeFor('echo-out')`
returns `bassSwapBeat = cut` (L/2 - 2) so the low hands off where the shape says the bands leave. B's low then opens at the same beat,
two beats before B's fader opens, where B is still silent.

After the fix, same harness: A's low reaches -40 dB at 17.68 s and mid/high complete at 18.23 s (the low now leads, which is what a
bass hand-off should do), the send closes in the same bucket as the low cut, and the delay output falls -26.6, -27.1, -40.8, -62.5,
-60.9, -69.3, -82.0, -148, -180 dB: the same decay rate.

Open design question, not changed: the send opens at the blend start (beat 0) and closes at the band cut (beat 14 of 32), so A is
doubled by its own echo for the first 6.8 s of a 15.5 s blend before the gap. If the intent is only the ring-out, the send should open
near the cut. That is a taste call for the user, with the window measured above.

## 9 Dec 22:2x - P4: the AUTO MIX row names the type and the length (SYNTHETIC, 150 s tracks, 124 bpm, 44.1 kHz)

`tests/browser/live-plan-choices.py`, 390x844, real clicks, chain `ToneA` + `SineB`, decks loaded through their own rows.

| What | Reading |
| --- | --- |
| Options in the type select | 7 under "Transition type" (Main to main swap, Classic outro mix, Breakdown into drop, Cut at a cue, Energy swap, Mashup, Echo out) + 6 under "Shape", plus Auto |
| Options in the length select | Auto length, 4, 8, 16, 32 bars |
| Row at 390 px | width 354 px, scrollWidth 354 px, height 99 px: no overflow |
| Label fit inside each select | both selects 174 px wide, 132 px of room for text after padding and the arrow; the widest label ("Breakdown into drop") measures 116.6 px, so it fits with 15.4 px to spare (canvas measureText at the select's computed font) |
| Forced type `kind:cue-cut` | armed line "Cut at a cue, 16 bars, from 64 s on A", phase armed |
| Auto type, 8 bars | armed line "Main to main swap, 8 bars, from 64 s on A" (the engine's own kind, the chosen length) |
| Cancel after arming | armed line cleared, phase idle |
| Audition with a forced type | status "Auditioning Echo out, 16 bars, from 64 s on A", A fader 0.000, phase idle during the audition, fader 0.900 and phase idle after Stop |

The screenshots are cropped from a full-viewport capture using the row's own rect, and the harness asserts the crop is
not blank (contrast > 40) before saving: a clip taken in document coordinates came out empty twice and an empty image
would have been reported as evidence.

Three corrections made in this pass, all caught by measurement rather than by eye:

- First layout put both selects on the label's line with maxWidth 104, which clipped "Auto length" to "Auto lengtl" at
  390 px. Row overflow was zero, so the row-level check passed while the label was cut. The selects now share their own
  full-width line (each 174 px) and the harness measures each select's text against the room it actually has.

- `armShape` named every forced type "Suggested N-bar blend", so the audition and the armed line could not say which
  transition was about to run. It now names the kind ("Echo out, 16 bars"). Failing-first test in
  `tests/p3/arm-shape.test.ts`.
- The audition status printed the name and the beat count ("Suggested 16-bar blend: 64 beats"), which repeats the
  size the name already carries. It now reads "Auditioning <name>, from 64 s on A."

Not measured here: whether the rendered audition audio differs per kind. The path is the same `armShape` ->
`auditionSpec` -> `buildMix` chain the armed runner uses, and the kind's curves are asserted in the unit test, but the
audition's own output has not been compared across kinds.

## 9 Dec 22:48 - P4: Live presets saved to the Studio store (SYNTHETIC, 150 s tracks, 124 bpm, 44.1 kHz, 390x844)

`tests/browser/live-preset-save.py`, real clicks, `window.prompt` stubbed to answer "Echo test".

| What | Reading |
| --- | --- |
| Length select while a named shape is chosen | disabled (`lenDisabledForShape` true): a shape carries its own length, so the control stands down instead of being silently ignored |
| Save... on a forced type | status "\"Echo test\" saved to your transitions on this device, and selected here. Studio lists it in its Preset list too." |
| The store itself | `gate31.studio.presets.v1` holds one entry, name "Echo test", lengthBeats 64 |
| The list after saving | groups Transition type (7) / Saved on this device ("Echo test") / Shape (6 built-ins) |
| Arming the saved preset | armed line "Echo test, from 64 s on A", phase armed |
| After a full page reload | the option is still listed under "Saved on this device" and still in the store: the preset survives a reload |

A saved preset carries its length, its curves and its bass hand-off beat; the unit test
`tests/p3/live-presets-save.test.ts` asserts the round trip through the Studio store, including that saving the same
name twice replaces rather than duplicates.

## 9 Dec 22:53 - P5 first measurement: PLAY THE WHOLE SET on a two-track set (SYNTHETIC, 150 s tracks, 124 bpm)

`tests/browser/studio-play-set.py`, 390x844, real clicks. Two generated tracks dropped in, both added through the
arranger's own LIBRARY drawer, which builds the set and one transition between them.

| What | Reading |
| --- | --- |
| Set built through the UI | two tracks in the timeline ("Drag to re-order SetA/SetB"), 1 transition between them |
| Play-set control | present, labelled "Play the whole set from the start, with transitions and effects" |
| Master before playing | -180 dB |
| Master while playing, 0.5 s steps | -180 at 0.5 s, then -24.7 dB at 1.0 s, rising through -14 / -11.7 / -10.6 dB around 2.0-2.5 s (the blend), decaying to -24.7 dB by 10.5 s and holding there to 12 s |
| Stop | button present while playing, master back to -180 dB, control back to "Play the whole set" |

So the set path does put continuous audio on the master across a join, and Stop ends it cleanly. What this does not
measure: whether the transition at the join is the one the set says it is (the peak near 2 s is consistent with both
tracks overlapping, not proof of the designed curve), the second track's own content after the blend, or the exported
WAV. No screenshot of the timeline this run: the library drawer stayed open over it in the harness, so the capture
shows the library, not the set. Fix the harness before using a picture as evidence for this row.

## 10 Dec 00:42 - P5: the set survives a reload, and the export length matches the set (SYNTHETIC, 2 x 150 s tracks at 124 bpm)

`tests/browser/studio-set-persist.py` and `tests/browser/studio-set-export.py`, 390x844, real clicks, two generated
tracks added through the arranger's own library drawer.

| What | Reading |
| --- | --- |
| Set before reload | tracks ["SetA","SetB"], 1 transition, store `gate31.arranger.set.v1` holds 2 ids and 1 join |
| After a full page reload | tracks ["SetA","SetB"], 1 transition, store unchanged; the status line says "Restored 2 saved track(s) from this device." |
| Timeline total shown | 0:00 / 2:55 |
| EXPORT SET, file parsed from the blob the app creates | 50,816,252 bytes, 24-bit, 2 channels, 48 kHz, 176.45 s of audio |
| App's own report after exporting | "Set exported (2:56, 2 tracks, WAV 24-bit 48 kHz)." |

The 1.45 s gap between 2:55 and 176.45 s is explained by the renderer, not by a defect: `renderSetWav` pads
`padStart 0.05 + padEnd 0.75` seconds of silence for delay and reverb tails (`src/engine/arranger.ts:321`), so the set
itself is 175.65 s and the file is 176.45 s; the timeline rounds 175.65 down to 2:55 and the export report rounds up to
2:56. Worth knowing, not worth changing without his word: a file 0.8 s longer than the set it came from is normal for a
render with tails, but the two numbers should agree in the UI or say why they differ.

Both harnesses read the state from the DOM (track list, transition count, the persisted store) rather than trusting a
status message alone. What is still unmeasured in P5: whether the transition at a join is the one the set shows, and
whether editing a join changes the rendered set by the same amount.

## 10 Dec 00:56 - live production check at 390 px (build 71666cb, https://gate-31-up.vercel.app)

`tests/browser/live-prod-check.py` against the deployed site, 390x844, real clicks, no engine globals: every reading
below comes from the DOM and the app's own status line.

| What | Reading |
| --- | --- |
| Build served | /api/version: {"sha":"71666cb","builtAt":"2026-12-09T22:53:32Z"} |
| Type select | present, groups Transition type (7: Main to main swap, Classic outro mix, Breakdown into drop, Cut at a cue, Energy swap, Mashup, Echo out) / Saved on this device (empty on a fresh profile) / Shape (6 built-ins) |
| Length select | present: Auto length, 4, 8, 16, 32 bars |
| AUTO MIX row at 390 px | width 354 px, scrollWidth 354 px: no overflow |
| Buttons in the row | Start, Preview, Cancel, Save... |
| Preview with no tracks | status "Load a track on both decks first." - the control is wired in the live build |
| Save... with Auto selected | refuses: "Pick a transition type or shape first: Auto depends on the window the planner picks, so there is nothing fixed to save." and no preset is written |

Not verified live: anything that needs real audio in that browser (arming, the audition's sound, Save with a chosen
type, Studio to Live), because the deployed bundle does not expose the engine handle the local harnesses drive. Those
rows are covered on the same commit locally; the live check covers that the controls ship and answer.

Also recorded: the production bundle does not expose `window.__g31` (a local harness hit "Cannot read properties of
undefined (reading 'init')" against it), so any live measurement has to go through the UI, not the engine object.

## 10 Dec 03:47 - P5: the join runs the transition the set shows, and editing it changes the render by the same amount (SYNTHETIC)

`tests/browser/p5-join-curve.py`. Two generated decks of 100 s at 124 bpm, each a kick-only beat grid plus one steady
tone in the HIGH EQ band: 6 kHz on A, 9 kHz on B, nothing else up there. The join spec is written into the saved set
(the same `gate31.arranger.set.v1` the Studio editor writes), the set is exported through the app's own EXPORT SET
button, and the exported WAV is measured with a Goertzel at both tone frequencies per 0.125 s frame. The design being
tested is `studio.ts:219`: gains are constant, the bands carry the move, A's band gets `swapCut(x)` and B's
`swapCut(1-x)` where x is the join's xfade curve. Run twice with two different xfade curves.

Join under test: masterBpm 124, startBeatA 64 (so the blend starts 31.02 s into the file: 0.05 s pad + 64 beats at
0.4839 s), lengthBeats 16 (7.74 s), no FX slots, Vocal Out off, loudness match off. Exported file: 37,949,156 bytes,
24-bit stereo 48 kHz, 131.768 s, for a set of two 100 s tracks.

| What | Linear xfade | S-curve xfade |
| --- | --- | --- |
| Worst |measured - designed| in the blend interior, A's tone | 0.58 dB | 0.58 dB |
| Worst |measured - designed|, B's tone | 1.01 dB | 0.88 dB |
| RMS error, A / B (15 frames at 0.5 s across x 0.03-0.97) | 0.26 / 0.30 dB | 0.23 / 0.28 dB |
| B's tone before the window / at the window start | -74.1 dB (file noise floor, deck B silent) / -40.1 dB against -40.0 designed | -74.1 dB / -41.5 dB against -40.0 designed |
| Designed difference between the two curves, worst point | A 1.49 dB, B 17.53 dB | |
| Measured change between the two renders against that designed change | A 0.19 dB, B 0.86 dB off | |

So a join does run the transition the set shows: the rendered high band follows the spec's curve to within about 1 dB
worst case and 0.3 dB RMS, and the blend opens exactly at the beat the spec names. And editing the curve changes the
render by the amount the edit asks for: the two curves are 17.5 dB apart on B's side at the widest point, and the
rendered difference lands within 0.86 dB of the designed difference.

Scope, stated rather than implied: this measures the HIGH band only (two tones at 6 and 9 kHz). The spec sets the low
and mid bands to the same curve, and the code schedules all three lanes from the same spec, but the low and mid bands
were not independently measured. A tone low enough to sit fully inside the low shelf (corner 250 Hz) would collide with
the kick the beat analysis needs, and a tone at a mid-band frequency would pick up only part of the nominal shelf gain,
which would read as an error that is the filter's shape rather than the engine's. That row stays open. Synthetic
material throughout; nothing here was heard.

## 10 Dec 14:35 - preset management: a saved transition can be deleted, from Live and from Studio (390x844, real clicks)

Before this change no part of the product could remove a saved transition: Studio loaded the preset list on mount and
never rendered it, and the `deletePreset` it imported was called from nowhere. Live could save and pick one, so a wrong
save was permanent.

Now: LIVE's AUTO MIX row shows a Delete button while a saved transition is selected (and hides it on Auto or a built-in
shape), and Studio's transition editor carries a SAVED TRANSITIONS card that lists every saved transition with its
length and a Delete button, plus a name field and Save for the transition on screen. Both write the same store
(`gate31.studio.presets.v1`), so a delete in one is gone in the other.

Unit tests (`tests/p3/live-presets-delete.test.ts`, 4 tests, green): the named one goes and the survivors keep their
curves and length; it drops from the list Live arms from; deleting a name that was never saved changes nothing and does
not throw; deleting the last one leaves an empty store.

Browser run (`tests/browser/live-preset-delete.py`, 390x844, real clicks, no audio needed):

| What | Reading |
| --- | --- |
| Save two from Live | store ["First saved","Second saved"]; both appear in the shape select under Saved on this device |
| Delete while "First saved" is selected | confirm asked ("Delete \"First saved\" from this device? It disappears from the Studio list too."), store ["Second saved"], the option is gone from the select, selection falls back to Auto, the Delete button disappears |
| Decline the confirm | store unchanged, both options still listed |
| Studio, transition editor open | card reads "SAVED TRANSITIONS | Save | Second saved | 16 bars | Delete" |
| Delete from Studio | store [], card reads "Nothing saved on this device yet. Save one here or in LIVE, and it appears in both lists.", status "\"Second saved\" deleted from this device. It is gone from the LIVE list too." |
| AUTO MIX row at 390 px with the Delete button | width 354 px, scrollWidth 354 px, no overflow |

Not yet captured: a screenshot of the Studio card itself. The Live row is captured
(`/downloads/live-preset-delete-row.png`); the Studio card is verified through the DOM assertions above and the store
emptying, and its picture is owed.

## 10 Dec 15:00 - play latency with key lock on, and the handover that removes it (SYNTHETIC, 44.1 kHz, 390x844)

`tests/browser/play-latency.py`. A generated click track on deck A, a ScriptProcessor probe (256 samples, 5.8 ms per
block at 44.1 kHz) on the master, and the time from the play command to the first block above the noise floor.

Before (main at 2c9fb07):

| Case | First sound after the press |
| --- | --- |
| key lock on, rate 1.00 (no stretch) | 12 ms |
| key lock on, rate 1.05 (stretch) | 151 ms |
| key lock off, rate 1.05 (plain player) | 12 ms |
| key lock on, rate 0.95 (stretch) | 160 ms |

That is the defect the audit named: with key lock on and the deck off its native tempo, the press is heard about a
seventh of a second late, because the stretch engine's first output sample arrives that late.

After: `startSrc` starts the plain player on the same buffer at the same position immediately and hands over to the
stretch engine when its output arrives, so the press is heard at once and the key-locked path takes over a sixth of a
second later.

| Case | Before | After |
| --- | --- | --- |
| key lock on, rate 1.00 | 12 ms | 12-15 ms |
| key lock on, rate 1.05 | 151 ms | 9 ms |
| key lock off, rate 1.05 | 12 ms | 9-12 ms |
| key lock on, rate 0.95 | 160 ms | 12-15 ms |

Handover, measured on a steady 440 Hz tone (a click track cannot tell a dropout from the silence between clicks): first
sound 6-17 ms after the press; the playhead advances at 1.050 across the join (pos 6.021 at 20 ms, 6.631 at 601 ms,
mean rate 1.050) with no jump; the plain player is released and the stretch engine is the active path afterwards.

Open, measured and not yet fixed: across the handover the level is not flat. On the steady tone the master holds 0.215,
then for about 80 ms around the join it dips to 0.123 (-4.9 dB) and rises to 0.30 (+2.9 dB) before settling back to
0.215. Two causes, both visible in the series: the plain player and the stretch engine overlap for about 20 ms with
incoherent phase (they beat against each other), and the stretch engine's own output ramps up over its first ~40 ms.
The 8 ms fade-out on the plain player bounds the overlap but does not remove the beating. Smoothing this is the next
change on this path; it is a level wobble of a few dB for under a tenth of a second at every key-locked start, not a
dropout.

## 10 Dec 14:50 - hydration error #418 fixed (production 2c9fb07, console capture)

`tests/browser/hydration-check.py <url>` seeds a saved transition, reloads, and prints every console error and
window.onerror.

| Build | Console errors on a load with a saved transition |
| --- | --- |
| Production, 2c9fb07 | one: "Minified React error #418" (hydration mismatch), and the preset was still listed afterwards |
| Local, with the fix | none, and the preset still appears in the shape select |

Cause: the Live preset list was read from localStorage during the first render (`useState(() => livePresetShapes())`),
so the server HTML and the first client render disagreed whenever a preset existed. It now starts empty and loads the
list in an effect.

## 10 Dec 15:25 - play-path hand-over: the level hole is closed (all rates)

`tests/browser/play-handover.py` presses play at a non-100% tempo with key lock on, records the master output in
256-frame blocks through the moment the plain player hands over to the stretch engine, and reports the lowest block
against the steady level. `RATE=1.05 python3 tests/browser/play-handover.py` (dev server :3000, headless Chrome :9223).

| Build | Rate | First sound | Lowest block / steady | Reading |
| --- | --- | --- | --- | --- |
| 70aed4b (8 ms fade before the join) | 1.05 | 6-17 ms | 0.123 (-4.9 dB), then 0.30 (+2.9 dB) for ~80 ms | open defect: audible dip and bump at every press |
| 60 ms cosine fade across the join | 1.05 | 9 ms | 0.106 (-6.1 dB) | worse: the two paths cancel |
| inverse-ramp fade (plain player tracks the stretch ramp) | 1.05 | 9 ms | 0.077 (-8.9 dB) | worse again: antiphase cancellation |
| shipped: stretch gated during its ramp, 4 ms crossfade at full level | 1.05 | 15 ms | 0.2148 / 0.2152 = **0.998 (-0.02 dB)** | flat |
| same, other tempos | 0.95 | 9 ms | 0.999 | flat |
| same, other tempos | 1.50 | 9 ms | 0.997 | flat |

Cause and fix: the stretch engine's own output is silent for ~45 ms after it is scheduled and only reaches full level
~105 ms after that (measured by muting the plain player: `stretch-env` variant of the same harness). Overlapping the
two paths to cover that ramp cannot work - they carry the same material, so they cancel, which is why every fade tried
inside the ramp measured worse than the one before it. The fix holds the stretch path silent (`stG`) while it ramps,
lets the plain player cover the ramp at full level, and crossfades over 4 ms once the stretch is at full level. The
stretch is also started 90 ms earlier so its ramp happens before the press would have been heard; its content stays
aligned with the plain player, so nothing moves. The plan is a pure function (`src/engine/handover.ts`,
`src/engine/handover.test.ts`, 5 tests) so the timing invariant - the crossfade never starts inside the ramp - fails a
test if it is changed.

Not measured: the ear. The tone is synthetic and nothing here has been listened to. What remains open on the play path
is the pitch of the cover: for the ~190 ms the plain player covers, the track is heard at its played rate without key
lock (up to about 0.8 of a semitone at 5%), then snaps to the key-locked pitch at the hand-over.

## 10 Dec 20:55 - dead-control walk (Live, 390x844, real clicks)

`tests/browser/dead-controls.py` uses one control at a time and compares three things before and after: the page text,
every other control's class/aria/title/disabled/selected value, and what the engine reports (deck playing, playhead,
transition phase, status line). The control's own value is excluded, so a select that changes only itself reads as
NO-CHANGE. `tests/browser/walk-slice.sh <view> <from> <to>` starts the dev server and headless Chrome for one slice.

Two instrument faults were found and fixed before the numbers meant anything: React swallows a plain `el.value = x`
plus `change` (it keeps its own value tracker), so selects and sliders are driven through the prototype value setter;
and the snapshot first ignored `aria-label` and `title`, which made Beat jump size look dead when it only rewrites the
jump buttons' labels.

| View | Controls | Result |
| --- | --- | --- |
| Live, no track loaded | 60 | 27 usable, 6 no-change |
| Live, two tracks loaded (re-run of the suspects) | 61 | VOL, FX amount, both zooms, MASTER, headphone volume all change |
| Studio | 32 | swept to 16, then the session window closed - unfinished |

The six Live no-change rows, each with its reason: LIVE (that tab is already open), Deck A (already the selected deck),
Set key / Transition shape / Transition length / Beat jump size - the first and last were instrument faults (fixed, both
now change); the shape and length selects are consumed when Start is pressed, which the walk does not press.

No dead control found in Live. Studio is not finished.

## 10 Dec 23:05 - Studio control walk, and a set that cannot be built

Studio shell, 390x844, real clicks, two tracks loaded (`dead-controls.py studio`, `TRACKS=1 NOLOAD=1`): controls 0-16
and 17-31 swept. Everything usable changes something except the timeline zoom pair (`Zoom out` / `Zoom in`, aria-labels
of the `.g-tzoom` group), which is inert because no set has been built, so there is no timeline for it to zoom.

Three instrument faults were found on the way and are fixed in the harness: React swallows a plain value assignment plus
a change event (selects and sliders now go through the prototype setter); the snapshot ignored `aria-label` and `title`
(Beat jump size looked dead when it only rewrites the jump buttons' labels); and the snapshot ignored structure and
geometry, so a collapsing panel and a zooming timeline both read as "no change" (now a class-name hash plus node count
and the widest client and scroll widths).

**AUTO SET cannot be reached with these tracks.** `pendingAnalysis` (`src/components/ArrangerView.tsx:499`) counts a
track as still analysing while `keyConf === undefined`, and a gridless tone never gets a key, so the button stays
disabled and reads "ANALYSING n" indefinitely, with no override. Confirmed by probe: two 20 s tones loaded, the button
still `AUTO SET [disabled]` after 25 s. Real music normally returns a key, so this bites only on material whose key
cannot be detected, but when it does there is no way to build a set at all. Not fixed: whether AUTO SET may proceed
without a key is a product call (harmonic protection is what the gate is for).

## 10 Dec 23:15 - AUTO SET no longer waits for a key, and what that actually changes

`analysisGate` (`src/engine/autoset.ts`) now splits the two things the old one-line gate merged: the beat side still
blocks AUTO SET (a grid with the drum check done, or a grid that was tried and failed), while a track with no key
confidence no longer blocks it. When that happens the row says so: "No key detected on N of M tracks: AUTO SET will run,
but harmonic protection is off for any pair that involves them." Five tests in `tests/autoset2.test.ts` pin the gate.

**Correction to the previous entry.** I reported that AUTO SET could be blocked forever by a track whose key was never
detected, "confirmed by probe". That was wrong: in those probes no tracks had been added to the Studio set, so the button
was disabled by `metas.length < 2`, not by the key - the button's own title said so and I read past it. Fresh imports
always carry a key confidence (`src/engine/engine.ts:290`, `:305`), and legacy imports get one backfilled on load
(`src/components/App.tsx:324-328`). So the old key condition could only bite a legacy import before its backfill ran.
The change is therefore defensive, not a fix for a live block, and the "no key detected" note is not exercised by any
track the app can produce today.

Exercised afterwards, two 20 s tones in the set, 390x844 (`tests/browser/studio-set-gate.py`, which needs headless Chrome
started with `--autoplay-policy=no-user-gesture-required` or the play path never starts):

| Control | Measurement |
| --- | --- |
| AUTO SET | enabled with 2 tracks in the set, builds it: 1 join, 6 transition cards on the timeline |
| Play the whole set | playhead 3, 9, 16, 22, 28, 35, 41, 47, 54, 60 px over 10 s (about 6.3 px/s at 278 px for a 28 s set) |
| Export the whole set | starts (`busy` true), returns to its idle label (`busy` false); no file was checked |
| Timeline zoom | canvas 278 px, first Zoom in still 278 (clamped to fit), second 333, Zoom out back to 278 |

A frozen playhead in the first run of this harness was the missing autoplay flag, not a defect.
