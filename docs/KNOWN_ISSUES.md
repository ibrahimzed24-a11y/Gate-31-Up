# KNOWN_ISSUES

Open issues as of 9 December 2026, with where each one lives. Severity is engineering
severity, not marketing.

| # | Issue | Where | Severity |
| --- | --- | --- | --- |
| 1 | Two audio engines: the desktop app re-implements playback and mixing in JS, the web app uses Web Audio. Analysis is shared; nothing else is. | `native/src/engine/`, `src/engine/` | High |
| 2 | The 64-bar planner that enforces the golden rule is unreachable from the web app. | `src/engine/mix/` imported only by `native/src/ui/ui.js:3` | High |
| 3 | Key and genre weights derive from material with an unclear, possibly non-commercial licence. | `docs/licence/provenance.json`, `tests/licence/guard.test.ts` | Blocks selling |
| 4 | No test renders audio and inspects it, so audio regressions pass every gate. | `tests/` | High |
| 5 | Dead guard: the unchanged-rate early return sits inside a comment, so every rate set re-anchors the playhead. | `src/engine/engine.ts:475` | Medium |
| 6 | 175 ms press-to-sound on the key-lock path, with nothing in the UI saying so. | `STRETCH_INPUT_LATENCY`, `src/engine/engine.ts:11` | Medium |
| 7 | No device recovery: unplugging the cue device leaves the cue bus silent. | no `devicechange` listener in `src` | Medium |
| 8 | A failed shifter worklet silently removes recording and drops key lock to the fallback. | `setupRecorder()` gating | Low |
| 9 | Structure labels are computed but not exported; `energy.perBar` is an empty array. | `src/engine/core/analysisobject.ts`, `sections.ts` | Medium |
| 10 | The planner's refusal panel has no caller. | `src/components/panels/Panels.tsx:32` | Medium |
| 11 | Desktop app has no key lock, limiter, headphone cue, recording or cue routing. | `native/` | High |
| 12 | Shipped analyser is a committed bundle with no build script. | `native/vendor/analyzer.js` | Medium |
| 13 | Tempo octave errors: 70 read as 140.01, 80 as 160, 90 as 180. | `tests/accuracy/bpmgrid.accuracy.test.ts` | Medium |
| 14 | Offbeat bass defeats the beat tracker at 128 and 140. | same harness | Medium |
| 15 | Set ordering weights were tuned without listening. | `src/engine/autoset.ts` header | Medium |
| 16 | Vocal detection is unvalidated on vocal-free real music. | `src/engine/vocalout.ts` header | Low |
| 17 | 13 desktop prereleases, several without a dmg; no Windows build; nothing signed. | releases page | Medium |
| 18 | Sales copy advertises key lock and mobile support the desktop build does not have. | sales site repository | Medium |
| 19 | Two dependency advisories; the fix is a breaking Next upgrade. | `npm audit --omit=dev` | Low |
| 20 | Public copy of an older app while the real repository is private. | `ibrahimzed24-a11y/gate31` | Medium |

## Not a bug, but reads like one

Auto cues and phrase cues simply do not appear when the grid is not trusted. That is
deliberate and honest, but the screen does not say why, so it reads as broken.

## Decisions taken on his behalf by the lead (open to his change)

These are calls the lead made so the work could keep moving. Each is one line to reverse, and each is
recorded here rather than in code comments alone so it can be raised with him as a question.

| Decision | What it settles | Where it lives |
| --- | --- | --- |
| Harmonic veto at 3 steps | The live path refuses a pair whose keys are 3 or more Camelot steps apart instead of warning about it. | `KEY_VETO_DISTANCE`, `src/engine/livegate.ts` |
| No cap on the key-shift range | The HQ key-shift range stays as it is while the low-frequency offset is unmeasured; the row stays open instead of shipping a limit nobody has a number for. | `docs/TEST_STRATEGY.md`, "Measuring the HQ (Signalsmith) stretch path" |
| Earliest window, not best-scored | Pressing AUTO MIX Start in a live set uses the earliest phrase-aligned window ahead of the playhead that the planner gate accepts, not the highest-scored one, which can be minutes away. The window and its reasons are still shown, and a refusal sentence still appears when none qualifies. | `pickLiveCandidate`, `src/engine/livegate.ts` |
