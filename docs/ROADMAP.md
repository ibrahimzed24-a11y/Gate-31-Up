# ROADMAP

Order follows SOP section 22. Nothing cosmetic jumps this queue. Each milestone has an
exit criterion that a test or a measurement can settle, so "done" is not an opinion.

## P0 - Audio engine stability and architectural integrity

| Work | Exit criterion |
| --- | --- |
| Pick one audio engine and delete the other | One engine ships in both the web and desktop builds; a parity test passes while two still exist |
| Put the 64-bar planner on the web Live path | A refused pair shows the planner's reason where the button is; a test covers the refusal |
| Fix the dead guard at `engine.ts:475` | A rate set that changes nothing does not re-anchor the playhead; test asserts it |
| Device change recovery | Unplugging and replugging the cue device restores cue without touching the picker |
| Split worklet health from the recorder | A failed shifter load no longer removes recording silently |
| Rendered-audio regression test | Gain, timing, limiter ceiling and key-lock pitch asserted on fixtures |

## P1 - Analysis accuracy

| Work | Exit criterion |
| --- | --- |
| Twelve-track regression set | Expected BPM, key, grid confidence and drum spans stored; test passes with tolerances |
| Octave-error class | 70/80/90 cases from the harness resolve correctly, or the UI states the ambiguity |
| Offbeat bass beats | 128 and 140 offbeat cases reach 95% beats within 10 ms |
| Model licence | Shipped weights are licence-clean, or the data is licensed; guard test passes without `it.fails` |
| Publish computed structure | `energy.perBar` and structure labels reach the analysis object and the UI |

## P2 - Hot cues and structure

Cue types beyond section and 16-beat grid, colours, keyboard map, and structure-aware
cues that survive a re-analysis.

## P3 - Beatmatching, phase and harmonic protection

Phrase alignment as a constraint; documented tempo range with a UI warning; drift
riding; key veto on the live path.

## P4 - Intelligent transitions

One vocabulary for shape, spec and plan; user-editable generated plans; seven styles
validated on the twelve tracks; a rendered transition test per pair.

## P5 - Studio and set preparation

Set project files that save and restore; set-level preview; export of a full set with a
cue sheet.

## P6 - Recording, export and project management

Recording reliability in Live, export formats and bit depths, project files.

## P7 - Performance and cross-platform

Benchmark harness in CI, diagnostics panel with measured latency, memory policy for
large libraries, Windows build, minimum OS documented.

## P8 - Licensing, packaging, documentation

Project licence decision, signing and notarisation, auto-update with a signature,
sales copy matched to verified features, an EULA and a support route.

## P9 - Marketing and post-release

Only after P8. No claim on a page that a test does not back.
