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
