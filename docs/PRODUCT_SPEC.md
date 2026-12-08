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

## Competitive position

The benchmark against Algoriddim djay Pro 6 is in `COMPETITIVE_BENCHMARK.md`. It was
built from Algoriddim's own user manual and press material only: no licence was used,
nothing was reverse engineered, and no competitor behaviour was measured. Each row there
carries the evidence tier it stands on, and a feature documented in their manual is
still not a claim that it works well.

Result of the matrix, on 13 capabilities: none absent in djay, 10 partial in Gate 31, 3
absent in Gate 31 (pre-triggering, track slicing, stem separation), and 0 at parity.
The parity count is not modesty. Gate 31 cannot claim parity with a feature it has not
tested against the other product.

Where Gate 31 is deliberately different, from the benchmark SOP:

1. Transparent, controllable automation rather than a black box.
2. Explainable transition recommendations, with the reason attached.
3. Confidence carried on every analysis value.
4. Harmonic and phrase safeguards that refuse rather than warn.
5. Editable automatic transitions.
6. Beat-grid correction the DJ can trust and fix.
7. Local-first processing, no account and no cloud dependency.
8. Clear control over when automation acts.
9. Accuracy tuned for progressive, melodic, techno, trance and psytrance.
10. Professional workflows without a subscription for core features.

The competitive claim Gate 31 can defend today is narrow and real: local-first
processing, honest confidence, and a planner that refuses an unsafe mix. The first two
are tested; the third is not reachable from the web app yet, which is why it is P0.
