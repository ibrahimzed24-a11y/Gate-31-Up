# PRODUCT_SPEC

Status: Phase Zero baseline, written 9 December 2026 from the code at `029a37000`.
This document describes the product the code is trying to be. Where the code does not
yet support a claim, the claim is marked **not implemented**.

## What Gate 31 is

A local-first DJ application that analyses the user's own music, keeps the musical
quality of a mix intact, and can prepare and perform automatic transitions that a
trained DJ would accept.

Two ways to use it:

- **LIVE**: two decks, import from disk, play, sync, cue, loop, transition by hand or
  with one button.
- **STUDIO**: build a set, order tracks, define a transition per pair, preview it, and
  export the result as audio.

Everything runs on the user's machine. No upload, no account, no telemetry: the rule is
pinned by `tests/no-external/` and a licence guard test.

## Users and the job to be done

A working DJ who owns the music and wants the software to remove the two things that
cost the most: finding the right point in a track, and holding a transition together
while also reading the room. The product is not for streaming-catalogue DJs.

## Scope in the SOP

Sections 6 to 10 of the master SOP define the required features. Their state is
tracked here and in `KNOWN_ISSUES.md`.

| Area | Required by SOP | State in code |
| --- | --- | --- |
| Music analysis | 6.1 | Partial: tempo, beat, downbeat, key, mode, loudness, drum regions, phrase map; structure exports intro and outro only |
| Beat-grid correction | 6.2 | Mostly met: generation, drift, variable tempo, manual edit |
| Automatic hot cues | 6.3 | Partial: section boundaries or 16-beat grid, editable, named |
| Beatmatching | 6.4 | Partial: tempo and phase; phrase alignment is a score, not a constraint |
| Harmonic engine | 6.5 | Partial: detection, Camelot, set key, advice; no enforcement on any playing path |
| Transition engine | 6.6 | Partial: planner enforces the golden rule but is reachable only from the native app; the web path is unguarded |
| Real-time engine | 7 | Partial: sample-accurate scheduling, workers, limiter; no device recovery, no configurable latency |
| LIVE mode | 8 | Split: web app has cue, key lock, recording; the native app does not |
| STUDIO mode | 9 | Partial: build, edit, preview, export; no set project file |
| Formats and export | 10 | Partial: browser-decodable import, 16/24-bit WAV export |

## Non-negotiable product rules

From SOP section 3, as implemented:

1. A mix that breaks the golden rule must be refused, not rendered. Implemented in
   `src/engine/mix/plan.ts`; not reachable from the web app.
2. Uncertainty is shown, not guessed. Implemented: the analysis object stores `null`
   plus a reason for any unmeasured value.
3. Local only. Implemented and tested.
4. No customer-facing claim without evidence. Partly broken: the sales page advertises
   key lock and mobile platforms the shipped desktop build does not have.

## Non-goals for this phase

Streaming services, cloud sync, accounts, mobile-native builds, a plugin marketplace.
None of these exist in the code and none should be started before P0 and P1 are closed.
