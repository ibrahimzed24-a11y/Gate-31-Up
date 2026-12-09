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

## One vocabulary: what the three types actually share (audit, 9 Dec 13:13)

The table above says shape / spec / plan describe the same thing. Read side by side, they share four
fields and differ in everything else, and the shared fields are not even the same types:

| Concept | Live (`LiveShape`, `livetrans.ts`) | Studio (`TransitionSpec`, `studio.ts`) | Planner (`MixPlan`, `mix/types.ts`) |
| --- | --- | --- | --- |
| Length | `lengthBeats` | `lengthBeats` | 64-bar window, `sync` |
| Where A starts | none: the runner is armed with a source second | `startBeatA` (beat index on A) | `sync` |
| Where B enters | none: `bSrc` seconds | `bInBeat` + `slideBeats` | `sync` |
| Curves | `curves: TransitionCurves` | `curves: TransitionCurves` | `curves: MixCurves` (a different shape) |
| Bass hand-off | `seamless.swapBeat` | `bassSwapBeat` | `bassSwap { beat, bar, sampleA }` |
| FX | `fxIgnored: boolean` only | `fx: FxSlot[]`, `plugins` | `order`, `cutStartBeats`, `cutEndBeats` |
| Identity / placement | `name`, `builtin` | `id`, track ids, `locked` | none (it is a verdict) |
| Verdict | none | none | `ok`, `predictedWorstDipDb`, `warnings`, `compat`, `confidence` |

So the real problem is not the three words: it is that `TransitionCurves` (studio) and `MixCurves` (planner)
are two descriptions of the same curves, and that the bass hand-off has three shapes. A rename would make the
code read as if that were solved while both copies stayed, so this audit did not rename anything.

Concrete plan, in order, each step compiling on its own:
1. One curve type: make `MixCurves` either an alias of `TransitionCurves` or the only one, converting at the
   planner boundary. Verified by a test that the planner's curves and the Studio's curves produce the same
   gain values at the same beats for the same kind and length.
2. One shape type: `TransitionShape` = `{ lengthBeats, slideBeats, curves, bassSwapBeat }`, position-free,
   built by the existing `shapeFor` (seamless.ts). `LiveShape` becomes a shape plus the live-only flags.
3. `TransitionSpec` = `TransitionShape` plus placement (`id`, track ids, `startBeatA`, `bInBeat`, `locked`, fx).
4. `MixPlan` = a verdict that carries a `TransitionShape`, not a parallel copy of curves.
Step 1 is the one with real risk (the planner renders offline and its curves are used by export), so it needs
its own run with the render tests green before and after.

## Echo-out: what it actually needs (planned, not built)

SOP 6.6 lists an echo-out transition. Nothing in the live path can make one today: `LiveShape.curves` carries
crossfader, EQ and filter only, `fxIgnored` is a flag rather than a path, and the runner schedules gain events on
the deck nodes and nothing else. So this is an audio-graph job, not a shape.

The pieces, in the order they can be verified:
1. A send on the outgoing deck's post-fader tap into a delay (one beat or one eighth, feedback under 0.5), and a
   return into the master bus. Unit-testable only as "the nodes are connected with these values"; the audible
   behaviour needs the measurement below.
2. A `Kind 'echo-out'` whose curves cut A's dry signal while the send opens, so the tail is the only thing left
   of A after the blend. `shapeFor` gives it its own curves; `candidatesFor` gives it a window like the others.
3. A measurement on the master with a tone, the way B's level was measured for the tone run: play a 1 kHz tone on
   A, run the echo-out blend, and read the master per 0.25 s - the dry tone must fall by the blend's end and the
   tail must decay at the delay's feedback rate, with the beat-locked echo interval visible in the envelope.
   Until that number exists the row stays open, and no figure is quoted for it.
4. The tail must not be cut by `finish()`, which currently cancels scheduled gain values on both decks and pauses
   A. Either the return lives outside the decks' gain nodes or the tail is allowed to ring for its decay time.
