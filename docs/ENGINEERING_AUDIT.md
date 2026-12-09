# ENGINEERING_AUDIT

Phase Zero of the master SOP. Evidence: the repository at `029a37000` (plus
`feat/key-genre-wire` at `a1145e457` and `feat/mix-v5-schedule` at `0f89f3f`), gates
run on that tree on 9 December 2026, and the deployed web build. Nothing in the
repository, the deployment or the release was changed to produce this.

The full narrative report is the File delivered on 9 December 2026. This file is the
durable engineering record.

## 1. Current architecture

See `SYSTEM_ARCHITECTURE.md`. Short version: a real Web Audio engine plus analysis in
TypeScript, a second hand-written JS engine inside Electron, shared analysis only,
IndexedDB storage, no state library.

## 2. Existing features

Inventory: 158 files and 13,259 lines under `src`, 5,712 lines of JS under `native`,
82 test files and 3,485 lines of tests, 18 branches, 344 commits.

## 3. Verified working (code, tests, and in two cases a measurement)

- Sample-accurate deck graph with limiter, FX send, plugin insert, worklet scheduling.
- Beat grid with drum spans, drift measurement, pulse repair, manual editor.
- Tempo and phase sync including half and double tempo, with a running phase tracker.
- Key detection with Camelot distance, set key, chroma fit, and an honest confidence.
- Hot cues from sections or a 16-beat grid, editable and persisted.
- 64-bar planner that refuses an unsafe mix, with a rendered level test.
- Studio render through the same lanes as realtime, so preview equals export.
- Local-only rule, licence provenance registry, no secrets in the tree.

## 4. Broken

- `src/engine/engine.ts:475`: the "rate unchanged" early return sits inside a comment,
  so every rate set re-anchors the playhead and reschedules the stretch pipeline.
- No `devicechange` listener anywhere in `src`: an unplugged cue device stays silent
  until the picker is used again.
- `setupRecorder()` returns early when the shifter worklet fails to load, which
  silently removes recording and drops key lock to the fallback shifter.
- The MixPlan panel (`src/components/panels/Panels.tsx:32`) has no caller, so the
  planner's refusals never appear in the web UI.

## 5. Missing

Key lock, limiter, headphone cue, recording and cue routing in the desktop app;
Windows build; signing and notarisation; auto-update; set project files; device
recovery; any real-audio regression suite; a benchmark suite.

## 6. Technical debt

- `native/vendor/analyzer.js` is a committed esbuild bundle with no build script, so
  the shipped analyser cannot be reproduced from source.
- `src/engine/core/analysisobject.ts` exports `energy.perBar: []` and
  `structure.labelled: false` while `sections.ts` computes labels that never reach the
  object.
- Three vocabularies for one transition (shape, spec, plan) across Live, Studio and
  Arranger.
- Grid edits are step-wise with a reset and no undo history.

## 7. Security issues

None in the local-only sense: no secrets, no third-party loads, and a test pins that
rule. Two advisories in the dependency tree (`npm audit --omit=dev`: one high in
postcss through Next 15.5.29, one moderate in Next; the fix is Next 16, a breaking
change). No update signing on the desktop app.

## 8. Performance bottlenecks

Analysis is about 3 s for a 5-minute track in a worker: `analyseChannels(300 s at
44.1 kHz)` measured 1.11 s and the beat grid 1.89 s in one thread. Decoded audio is
about 105 MB per five-minute stereo track and channel copies are made before the
worker handoff, so memory, not CPU, is the limit on a long set. Nothing measures
underruns.

## 9. Architectural weaknesses

Ranked: two audio engines; the safety layer off the reachable path; model provenance;
no real-audio regression; an unverifiable desktop build.

## 10. Recommended implementation sequence

See `ROADMAP.md`. Order: one engine, then safety on the path, then real-track
regression, then analysis accuracy, then everything else.

## 11. Competitive benchmark summary

Full matrix in `COMPETITIVE_BENCHMARK.md`, built only from Algoriddim's published
documentation and press material. Across the 13 capabilities named in the benchmark SOP:
3 absent in Gate 31, 10 partial, 0 verified at parity.

Three structural gaps explain almost all of it:

1. **Structure is computed and discarded.** `sections.ts` labels the track, the analysis
   object exports only intro and outro, and `energy.perBar` is empty. Rows 1, 2, 3, 4,
   7, 8 and 13 of the matrix depend on exporting what already exists.
2. **Planning and playing are separate paths.** The refusing planner is native-only and
   the web runner has no level or key model, so no single path both plans and plays.
3. **Variable tempo is detected, not followed.** The grid is constant; drift is measured
   and the planner refuses such tracks. Honest, but it is the deepest engineering gap.

Nothing in the benchmark changes the P0 ordering. It adds one cheap P1 item (export
structure and energy) that unblocks more of the matrix than any new algorithm.

## P4 against SOP 6.6 (9 Dec 13:14)

SOP 6.6 asks for eight transition types and says every transition must be previewable, editable,
reversible before execution, configurable, savable and reusable. Where each one stands today:

| SOP requirement | State | Evidence |
| --- | --- | --- |
| Smooth blend | Real | `builtinShapes()` "Smooth blend (16 beats)" and "Quick blend (8 beats)"; the live runner executes them |
| Bass swap | Real | `Kind 'main-main'` -> `shapeFor` bass swap; executed and measured (B bass held at -40 dB until the swap) |
| Phrase-aligned transition | Real | Every candidate is phrase-aligned; the Live start now comes from `pickLiveCandidate` (earliest window ahead) |
| Drop transition | Real | `Kind 'breakdown-drop'` (A breakdown builds, B's drop lands as the window ends) |
| Echo-out transition | Real (synthetic material only) | `Kind 'echo-out'` + `shapeFor` curves + `Engine.echoOn/echoOff` + a candidate window; measured through the armed runner: send fed at unity, return adds 0.2-3.6 dB, tail -7.2 dB per repeat against -6.94 predicted (docs/TEST_STRATEGY.md, 9 Dec 14:05). Never heard: the sandbox has no sound device |
| Vocal-safe transition | Partial | Vocal Out plugin exists and arms automatically when both tracks are estimated to have vocals (`vocalOutActive`); it is a layer on any shape, not a selectable type, and the vocal estimate is unmeasured on real music |
| Energy-build transition | Partial | `Kind 'energy-swap'` matches levels rather than building energy; there is no rising-energy shape |
| Manual transition | Real as a named choice | AUTO MIX's shape list offers "Hard cut on the beat" and every other built-in by name (`tests/browser/live-plan-choices.py` reads the option list at 390 px); the faders still work by hand for a truly manual mix |
| Previewable | Real (synthetic material only) | Live Preview renders the same blend offline through `buildMix` and plays it on the master with both decks muted: measured master -19.6/-24.7/-23.8/-13.7/-24.7 dB, A's fader driven to 0.000, phase still idle, xf still 0.50, restored to 0.900 on Stop (docs/TEST_STRATEGY.md, 9 Dec 21:52) |
| Editable | Partial | Live now chooses the transition type and the length in the AUTO MIX row before arming (`livePlan`); the curves themselves are still editable only in Studio |
| Reversible before execution | Real | Cancel control, verified armed and mid-blend, A keeps playing, B stopped |
| Configurable | Partial | Live exposes type (7 kinds + 6 shapes) and length (Auto/4/8/16/32 bars); per-curve editing is Studio-only |
| Savable / reusable | Real (both sides, one store) | Studio's `savePreset` / `loadPresets` and now Live's Save... (`saveLiveShape` -> the same `gate31.studio.presets.v1` store), listed in Live under "Saved on this device" and picked up after a reload (`tests/browser/live-preset-save.py`); deleting is still Studio-only |

All four items of the original P4 list are done: echo-out as a `Kind`, the type and length as choices in the
AUTO MIX row, the Live audition, and Live presets reusing the Studio store. What is left in P4: (a) per-curve
editing in Live, which the "Editable" row still marks Partial; (b) deleting a saved preset from Live (Studio can);
(c) an energy-build shape, which is a new `Kind`, not a control.

## Live presets: verified, and unreachable (9 Dec 14:10)

Queue item 3 of the P4 list above. Verified two ways, because the code says one thing and the screen another.

- **Engine:** `builtinShapes()` in `src/engine/livetrans.ts` returns six shapes: "Seamless blend (16 beats)",
  "Smooth blend (16 beats)", "Quick blend (8 beats)", "Bass swap (16 beats)", "Filter sweep (16 beats)",
  "Hard cut on the beat (1 beat)". Each is a complete `LiveShape` with curves the runner can execute.
- **UI (measured, not inspected):** `tests/browser/live-presets-reach.py` loads the app in headless Chrome, calls
  `eng.init()`, and scans every button, select, option, label and heading for those six names. Result: **0 controls
  name any of them**, and none of the six strings appears anywhere in the DOM. The LIVE view has four selects
  (Set key, Auto-sync mode, Beat jump size x2) and none of them is about transition shapes.
- **Why:** the only call to `arm()` in the UI is `startAutoMix` (src/components/App.tsx:426), and it passes
  `builtinShapes()[0]` purely as a placeholder: when the `at` argument is present, `arm()` replaces the shape with
  `shapeFor(at.kind, bars * 4)`. So the shape argument is discarded on every UI path.
- **Studio does not fill the gap:** "OPEN IN LIVE" (src/components/StudioView.tsx:520) calls `onLoadDecks(itemA, itemB)`,
  which in App.tsx:588 only finds the two tracks, calls `setMode('live')`, loads them and sets the status text
  "Studio pair loaded on the decks." The designed `TransitionSpec` (curves, length, position, bass swap) is not carried
  into Live at all, so a transition designed and previewed in Studio has to be rebuilt by hand or left to AUTO MIX.

So "Savable / reusable" and "Configurable" in the table above are weaker than "Studio only": on the Live side they are
not partial, they are absent. The six built-in shapes are engine code with no entry point.

Minimal fix, next run: (1) give `arm()` an optional `shape` that wins over `shapeFor(at.kind, ...)` while keeping the
candidate's `aSrc/bSrc/bars`; (2) add a shape select to the AUTO MIX row (default "Auto: from the position engine",
then the six built-in shapes), disabled while a transition is armed; (3) carry the Studio spec through OPEN IN LIVE into
that select as a seventh entry ("Studio: <name>"), which is what makes Studio's design reusable. Each needs a test that
fails without it and a rendered screenshot of both states before it counts.

**Status (9 Dec 14:18):** steps 1 and 2 are done and verified end to end at mobile width (390x844).
- `armShape(at)` in `src/engine/livetrans.ts` returns the caller's own `LiveShape` when `at.shape` is given and the kind
  default otherwise; `arm()` now goes through it. Tests: `tests/p3/arm-shape.test.ts` (3: a preset keeps its curves,
  length and bass swap; the fallback still builds from the kind).
- The AUTO MIX row has a "Transition shape (live)" select: "Auto" (the engine's pick, default, unchanged) plus the six
  built-in shapes, disabled while a transition is armed. Measured with `tests/browser/live-shape-select.py` (real clicks,
  real import, 180 s tracks so the 64-bar planner accepts the pair): choosing "Filter sweep" arms shape
  "Filter sweep (16 beats)" while the window still comes from the position engine ("Mashup, 16 bars from 78 s on deck A,
  bar 41"), the select is disabled while armed (`disabledArmed: true`), and the armed line reads
  "Filter sweep (16 beats), 16 bars, from 78 s on A". Screenshots: /downloads/live-shape-idle-row.png and
  /downloads/live-shape-armed-row.png (row clip, both states), plus the full-page pair live-shape-idle.png /
  live-shape-armed.png.
- One visual caveat, not caused by the select: the floating round badge at the bottom-left of the viewport sits over the
  left edge of whatever is at that spot, so at this scroll position it covers the "AUTO MIX" label's first letter in the
  idle shot and the first characters of the armed info line. The select, Start and Cancel are clear of it in both states.
- Step 3 (carry the Studio spec through OPEN IN LIVE into that select) is NOT done: Studio's spec state is internal to
  StudioView, so it needs the spec lifted into App first.
