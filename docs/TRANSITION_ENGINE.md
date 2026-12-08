# TRANSITION_ENGINE

Status: Phase Zero baseline, from `src/engine/mix/`, `livetrans.ts`, `autoset.ts`,
`studio.ts` at `029a37000`, plus `feat/mix-v5-schedule` (`0f89f3f`).

## Three paths, one vocabulary problem

| Path | Code | Safety | Used by |
| --- | --- | --- | --- |
| Planner | `src/engine/mix/plan.ts` | Enforces the golden rule, refuses unsafe pairs | Native app only |
| Live runner | `src/engine/livetrans.ts` | None: shape-driven EQ, filter and gain lanes | Web app |
| Studio render | `src/engine/studio.ts` | Same lanes as the planner's render, offline | Studio and Arranger |

A transition is called a **shape** in Live, a **spec** in Studio and a **plan** in the
planner. They describe the same thing and are not interchangeable. Unifying them is
part of P0.

## The planner (the part that makes the product defensible)

`planMix64FromAudio` requires both grids to be trusted, steady, 4/4 and drum-backed. It
searches window pairs inside the drum regions, tries six exit orderings, renders each
candidate, and **refuses** when the rendered level dips more than 3 dB or the grids
disagree. On the v5 branch it renders several drum-backed window pairs and keeps the
best, which made the search 12 times faster.

That refusal is the golden rule made real. It is also unreachable from the app most
users run, and the panel that would show its refusals (`Panels.tsx:32`, `MixPlanPanel`)
has no caller.

## Styles and candidates

Seven named transition styles exist as shapes, and six candidate kinds are scored on
energy fit, tempo gap, key distance, grid drift, vocal overlap and the phrase map.
`src/engine/autoset.ts` orders a set and writes one spec per pair; its own header says
the weights were tuned without listening.

## Live runner behaviour

`LiveTransitionRunner` arms an 8 or 16 beat shape, schedules EQ, filter and gain lanes,
starts the incoming deck, corrects its phase, and can be cancelled. There is no level
model and no key check, so it can produce exactly the dip the planner refuses.

## What is missing

Planner reachability from the web app; key veto on the live path; phrase alignment as a
constraint; user editing of a generated plan in the UI; any validation on real tracks;
a saved set project.

## Next

P0: wire the planner into the web Live path, with its refusal sentence shown where the
button is. P4: one vocabulary, editable plans, and a real-track test that asserts a
rendered transition for each of the twelve pairs.
