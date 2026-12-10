# Gate 31 - daily development report, 10 December 2026

Shape: SOP section 21. Every number below was produced by a test or a measurement named next to it; where a row has no
number, it says why.

## 1. Work completed

Commits this session (oldest first, all on `feat/p5-set-length-readout`):

| Commit | What it changed |
| --- | --- |
| `f7ad2e2` | P5: measured a set join against the transition the set shows, and an edit against its designed change |
| `2c9fb07` | Preset management: list, save and delete a saved transition from Live and from Studio |
| `70aed4b` | Play latency: hear the press at once on the key-locked path; load Live presets after mount (hydration #418) |
| `e028e99` | Play path: close the level hole at the hand-over to the stretch engine |

Files changed: `src/engine/engine.ts`, `src/engine/studio.ts`, `src/engine/livetrans.ts`, `src/components/App.tsx`,
`src/components/StudioView.tsx`, new `src/engine/handover.ts` + `src/engine/handover.test.ts`,
`tests/p3/live-presets-delete.test.ts`, `tests/browser/{p5-join-curve,live-preset-delete,hydration-check,play-latency,play-handover,dead-controls}.py`,
`tests/browser/walk-slice.sh`, `docs/TEST_STRATEGY.md`.

Features implemented: a saved transition can be listed, saved and deleted in Live and in Studio from one store;
the play path hands over from the plain player to the stretch engine without a level hole.

Bugs fixed:
- React #418 hydration mismatch on every load once a preset existed (list read during first render; now read in an effect).
- Press play with key lock on started the sound 151-160 ms late (now 7-15 ms).
- The hand-over to the stretch engine dipped -4.9 dB and then rose +2.9 dB for ~80 ms at every press (now flat).

## 2. Verification

Full suite on `e028e99`: **107 files, 666 passed, 2 skipped, 13 todo, 0 failed**; `npx tsc --noEmit` clean.
The 666 is 661 (on `70aed4b`) plus the 5 new hand-over tests.

Measured, each with the harness that produced it:

| What | Number | Harness |
| --- | --- | --- |
| Press-to-sound, key lock on, warm | 7-15 ms | `tests/browser/play-latency.py`, `play-handover.py` |
| Press-to-sound, cold first press | ~51 ms (creates and resumes the AudioContext, decodes) | `play-latency.py` |
| Hand-over level, lowest block / steady | 0.998 at 1.05, 0.999 at 0.95, 0.997 at 1.50 (about 0.02 dB) | `play-handover.py` |
| Hand-over before the fix | 0.123 (-4.9 dB) then 0.30 (+2.9 dB) | same harness on `70aed4b` |
| Console errors on a load with a saved transition | 1 (React #418) before, 0 after | `hydration-check.py` |
| Preset save/delete round trip | store empties, both views agree | `tests/p3/live-presets-delete.test.ts`, `live-preset-delete.py` |
| Set join vs the transition the set shows | within the designed change | `tests/browser/p5-join-curve.py` |

Dead-control walk, Live, 390x844, real clicks (`tests/browser/dead-controls.py`): 60 visible controls, 27 usable
without a track, 30 more with two tracks loaded. **No dead control found in Live.** Every control that showed no
change on its own had a stated reason: the LIVE tab is the tab already open, Deck A is the deck already selected, the
transition shape and length selects are consumed when Start is pressed, and the faders and waveform zoom are inert with
no track loaded (re-run with two tracks loaded, VOL, FX amount, both zooms, master and headphone volume all change).

Studio: swept to control 16 of 32 before the session window closed. **Not finished.**

## 3. Outstanding issues

Known bugs and risks:
- Play path: for about 190 ms the plain player covers the stretch ramp, so the track is heard without key lock (up to
  about 0.8 of a semitone at 5% tempo) and snaps to the locked pitch at the hand-over. Not fixed.
- `syncMode` (plain to stretch in the middle of playback) hands over the same way; the extra plain-player cover added
  today is about 15 ms there. Not measured.
- Faders with no numeric readout (deck VOL, FX amount, MASTER): the control moves but nothing on screen states the
  value. Not a dead control, a missing readout.
- `native/src/ui/ui.js` imports `../lib/mix`, which is absent (`native/lib/`). Retire or restore, not decided.
- `src/knowledge/rules.ts:50` (rule R2) is stale about sections and loudness. Not mine to edit.

Missing functionality, by priority: see section 5.

Not measurable here: **every accuracy and "does it sound right" figure in this report is synthetic.** The twelve real
tracks are not reachable from this environment, and **nothing has been heard by ear** - not the transitions, not the
hand-over, not the presets.

## 4. Git status

- Branch: `feat/p5-set-length-readout`
- Commit: `e028e99` (pushed to origin; `main` is untouched at the deploy agent's discretion)
- Working tree: clean apart from the two control-walk harnesses committed with this report.

## 5. Product progress

| Priority | State | Evidence |
| --- | --- | --- |
| P0 Audio engine stability | Real | 666 tests green; press latency and hand-over measured; loop wrap, brake and key-lock paths covered by tests |
| P1 BPM, beat grid, key | Real, synthetic accuracy only | `docs/TEST_STRATEGY.md` accuracy tables; no real-track confirmation |
| P2 Hot cues and structure | Real | auto-cue placement tests; manual cues never overwritten |
| P3 Beatmatch, phase, harmonic | Real | sync tempo/phase tests, phase-error measurements |
| P4 Automatic transitions | Real, partially verified | planner and blend tests, join-vs-designed measurement; the echo-out taste call is open |
| P5 Studio and set preparation | Partial | set order, joins, set length, persistence and export length measured; Studio control walk unfinished |
| P6 Recording, export, project | Partial | export length measured against the set; recording exists but is not measured end to end |
| P7 Performance, cross-platform | Partial | single-core box, no cross-device runs |
| P8 Licensing, packaging | Unimplemented | licence decision is the user's |
| P9 Marketing | Not started | - |

## 6. Next actions

1. Finish the Studio control sweep (controls 17-32) and fix whatever it finds.
2. Stale-copy pass over Live and Studio: text that describes behaviour the build does not have.
3. Decide, with the user: model licence (GPL-3.0-or-later vs `docs/desktop-plan.md` no-GPL), HQ bass figures, the
   echo-out taste call, the per-candidate score floor, and whether the twelve real tracks can be supplied. Every
   accuracy claim stays synthetic until then.
4. Re-measure the play path with real music once tracks are available; the synthetic tone cannot settle the pitch blip.
