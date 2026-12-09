# COMPETITIVE_BENCHMARK

Gate 31 against Algoriddim djay Pro 6. Phase Zero companion to
`ENGINEERING_AUDIT.md`, produced 9 December 2026 under the second governing document
(`GATE31_BENCHMARK_SOP.md`).

## How this was established, and what it is not

No djay Pro 6 licence was used, nothing was reverse engineered, and no competitor
binary, asset or algorithm was inspected. Everything below comes from Algoriddim's own
published material, and each row says which kind:

| Tier | Meaning |
| --- | --- |
| **A** | Described in Algoriddim's own user manual (`help.algoriddim.com`), in enough detail to state the behaviour. Strongest evidence available without running the product. |
| **B** | Stated in a release note or press release with specifics (version, date, named behaviour). |
| **C** | Claimed on a marketing or sales page only. Treated as a claim, not as behaviour. |
| **D** | Not established. Left as unknown on purpose. |

What this document cannot tell you: whether a documented feature works well, how it
sounds, how much CPU it uses on a given machine, or how it behaves on a difficult
track. Those need a licence and a measurement session. Where a row would need that, it
says so rather than guessing.

Nothing here is a target for imitation. The point is to know what the bar is, and where
Gate 31 should be different.

## Summary matrix

Gate 31 status is from the code at `029a37000`: what exists, is reachable, and is
covered by a test or a measurement.

| # | djay Pro 6 capability | Evidence | Gate 31 | Gap |
| --- | --- | --- | --- | --- |
| 1 | TrackSense song structure | A | Partial: labels computed, only intro and outro exported | Medium |
| 2 | Magic Cue Points | A | Partial: cues from sections or a 16-beat grid, no rules engine | Medium |
| 3 | Colour-coded sections and waveform intelligence | A | Partial: labels in the track map, no coloured section layer | Medium |
| 4 | Phrase Sync and Phrase Meter | A | Partial: phrase map exists, sync aligns beats not phrases, no meter | Large |
| 5 | Fluid Beatgrid and variable tempo | A | Partial: drift measured and flagged, grid is constant, no dynamic grid | Large |
| 6 | Automix and phrase-aligned transitions | A | Partial: offline set ordering and rendered transitions; the live runner has no UI trigger and no guard | Large |
| 7 | Pre-triggering | A | None | Medium |
| 8 | Phrase looping | A | Partial: manual loops in 8 slots, not section-length phrase loops | Small |
| 9 | Track Slicer and live edits | A | None | Medium |
| 10 | Neural Mix stem separation | A | None | XL |
| 11 | Effects and creative transition controls | A | Partial: EQ, filter, FX send, plugin insert | Small |
| 12 | MIDI and hardware integration | A | Partial: Web MIDI, three built-in profiles, no mapping editor | Medium |
| 13 | Library and set preparation | A | Partial: import, analyse, library, backup | Medium |

## Feature by feature

### 1. TrackSense: song structure analysis

- **Evidence: A.** User manual, "What's new in djay Pro 6": TrackSense analyses each
  track for song structure, beats, key and loudness, showing intro, verses, choruses,
  buildups and drops as coloured sections you can click to jump to. It also names
  per-track key changes and true loudness analysis.
  <https://help.algoriddim.com/topic/using-djay/whats-new-djay-pro-6>
- **Problem it solves:** a DJ cannot prepare a library by ear at scale, and needs to know
  where a track's usable parts are before loading it.
- **Expected behaviour:** every track gets labelled sections with start and end, stable
  enough to drive cues, transitions and automix.
- **Technical requirement:** beat and downbeat grid first, then a segmentation pass over
  energy, spectral and novelty features, then label assignment; must be deterministic
  and cheap enough to run on import.
- **Gate 31:** Partial. `src/engine/sections.ts` labels intro, build, main, drop,
  breakdown and outro over the beat grid, and the track map shows them, but
  `src/engine/core/analysisobject.ts` exports only the intro end and outro start, with
  `structure.labelled: false`. Downstream code cannot use what the engine already knows.
- **Missing:** exporting the full label set and per-bar energy (`energy.perBar` is an
  empty array today); a confidence per boundary; agreement between what the UI shows and
  what the analysis object carries.
- **Difficulty:** Medium. The hard part already exists.
- **CPU and memory:** offline pass over the analysis buffer; target under 0.3 s added to
  a 5-minute track, no extra retained memory beyond the existing analysis object.
- **Open-source options:** segmentation from onset and novelty curves is standard
  (librosa-style spectral novelty, ISC licence). A pretrained structure model is a
  separate licensing question. Licences not verified in this pass; verify before use.
- **Test plan:** on the twelve real tracks, hand-marked section boundaries as reference;
  accept a boundary within one bar on at least 10 of 12 tracks, and assert that every
  exported label is one the UI can render.

### 2. Magic Cue Points: automatic cue generation

- **Evidence: A.** User manual, "Magic Cue Points": cues are set on load at moments such
  as the start of a buildup, chorus or drop, named and coloured after the section; djay
  decides by default, you can write your own rules or let it learn from cue points in
  playlists you have already prepared; cues you set yourself are never deleted; a whole
  playlist can be prepared at once. The page also states an active PRO subscription is
  required. <https://help.algoriddim.com/user-manual/djay-pro-mac/mixing/cue-points/magic-cue-points>
- **Problem it solves:** cue points are the preparation work DJs most want removed, and
  they are the input to every later transition decision.
- **Expected behaviour:** named cues per track, consistent enough to be relied on, never
  destructive, and batchable.
- **Technical requirement:** structure labels plus a rule layer, a per-track cue store
  that distinguishes generated from manual cues, and a batch job over a playlist.
- **Gate 31:** Partial. `src/engine/autocue.ts` generates cues from section boundaries
  when the grid is trusted, otherwise every 16 beats, otherwise nothing, and says so.
  `src/engine/cue.ts` stores them with names; auto cues never overwrite a slot the DJ
  touched. There is no rule editor, no learning from existing cues, and no batch
  preparation of a playlist.
- **Missing:** rule presets, learning from a DJ's own cues, batch preparation, and cue
  colours that match section colours.
- **Difficulty:** Medium for rules and batch; Large for learning from playlists.
- **CPU and memory:** negligible: it reuses the analysis result.
- **Open-source options:** none needed beyond the structure pass; the rule layer is
  product logic.
- **Test plan:** for each of the twelve tracks, assert a cue at the first drop within one
  bar, assert manual cues survive re-analysis, and assert a playlist batch leaves every
  track with at least two cues or an explicit reason.

### 3. Colour-coded sections and waveform intelligence

- **Evidence: A.** User manual: sections appear as coloured, labelled blocks on the
  waveform, with a click to jump; the same page describes "fluid waveforms" with
  continuous zooming and an adjustable playhead position.
  <https://help.algoriddim.com/topic/using-djay/whats-new-djay-pro-6>
- **Problem it solves:** the waveform is the DJ's map; structure drawn on it turns a
  timing guess into a visual fact.
- **Expected behaviour:** one colour per section type, consistent between overview and
  detail waveform, legible at phone and desktop sizes.
- **Technical requirement:** section ranges in the analysis object, a renderer that
  draws them under the beat markers, and a zoom model.
- **Gate 31:** Partial. Sections are labelled in the track map. A colour-coded section
  layer on the overview waveform was not found in the code read for this audit.
- **Missing:** the section layer itself, the colour legend, click-to-jump, and a zoom
  model with an adjustable playhead position.
- **Difficulty:** Medium, mostly rendering.
- **CPU and memory:** drawing only; keep section geometry precomputed, not recomputed
  per frame.
- **Open-source options:** none needed.
- **Test plan:** a visual test at 390 and 1280 asserting the section blocks line up with
  the beat grid within 2 px at three zoom levels; a click on a section moves the playhead
  to its first downbeat within 5 ms.

### 4. Phrase Sync and Phrase Meter

- **Evidence: A.** Two manual pages. Phrase Sync matches tempo, beats and bars and lines
  up where sections start or end so both tracks reach the next section together, with a
  worked example of bar 9 of a 16-bar outro against bar 9 of a 16-bar intro, and arrows
  to shift the alignment one bar earlier or later; it also works with both decks paused.
  The Phrase Meter shows which section is playing on each deck, bars elapsed or bars
  remaining, and a strip with both tracks' sections side by side.
  <https://help.algoriddim.com/user-manual/djay-pro-mac/mixing/song-sections/phrase-sync>
  <https://help.algoriddim.com/user-manual/djay-pro-mac/mixing/song-sections/phrase-meter>
- **Problem it solves:** beat sync alone produces mixes where a 32-bar outro meets an
  8-bar intro and the transition has to be abandoned.
- **Expected behaviour:** pressing one control lines up sections, and the DJ can see how
  the two sections sit against each other before committing.
- **Technical requirement:** reliable section lengths in bars, a phase target expressed
  in bars rather than beats, a seek that respects stretch latency, and a UI that renders
  two timelines against each other.
- **Gate 31:** Partial. `src/engine/phasetrack.ts` tracks beat phase, `syncPhase` seeks
  with the stretch latency anticipated, and a phrase map with 8-bar phrases and a
  novelty check exists in the analysis. Sync aligns beats, not phrases; the planner
  scores phrase alignment as a candidate feature; no Phrase Meter equivalent exists.
- **Missing:** phrase-level sync, a nudge control, a two-track section strip, and the
  guarantee that both decks reach the next section together.
- **Difficulty:** Large: the analysis exists, the mixing behaviour does not.
- **CPU and memory:** negligible at runtime; the cost is in the analysis it depends on.
- **Open-source options:** none needed; this is product logic on existing analysis.
- **Test plan:** with the twelve tracks, assert that after phrase sync both decks reach
  the next section boundary within one bar, that a nudge moves the alignment by exactly
  one bar, and that a rejected pair explains why.

### 5. Fluid Beatgrid and variable tempo

- **Evidence: A.** User manual, "Beatgrids": djay builds the grid from tempo and first
  downbeat; for tracks whose tempo changes it uses a dynamic beatgrid that follows
  slowdowns in breakdowns, chosen automatically per track, with tempo change detection
  configurable in settings.
  <https://help.algoriddim.com/user-manual/djay-pro-mac/preparing-your-music/track-analysis/beatgrids>
- **Problem it solves:** older recordings, live drums and breakdowns break a constant
  grid, and a broken grid breaks sync, loops and every downstream feature.
- **Expected behaviour:** the grid follows the music, and the DJ can see and correct it.
- **Technical requirement:** per-beat tempo estimates, a smoothing model, storage for a
  variable grid, and a correction UI that edits it.
- **Gate 31:** Partial. `src/engine/beatgrid.ts` measures drift against a constant grid,
  detects variable tempo, flags it with drift in milliseconds, and the 64-bar planner
  refuses such tracks rather than guessing. That honesty is a strength. What is missing
  is the dynamic grid itself: Gate 31 detects a wandering tempo and steps aside.
- **Missing:** a variable grid stored per track, sync and loops that follow it, and an
  editor for it.
- **Difficulty:** Large, and it touches the deck scheduling path.
- **CPU and memory:** per-beat tempo estimation on import; keep it in the same pass.
- **Open-source options:** dynamic-programming beat tracking is well published; librosa
  and madmom both ship implementations (ISC and BSD code respectively, with separate
  model terms; not verified in this pass).
- **Test plan:** a track with a known tempo ramp, asserting the grid error stays under
  10 ms per beat; sync against a dynamic grid holds within 10 ms over 64 bars; a
  straight-grid track is unaffected.

### 6. Automix and phrase-aligned transitions

- **Evidence: A.** User manual, "Using Automix": Automix mixes track to track using song
  sections to choose where to mix; sources can be the current playlist, matching songs,
  the queue or a manual list; shuffle accounts for key and tempo; brackets on the lanes
  mark where the playing track mixes out and the next comes in, and can be dragged to
  another section.
  <https://help.algoriddim.com/user-manual/djay-pro-mac/mixing/automix/using-automix>
- **Problem it solves:** unattended mixing for warm-up, background sets and preparation
  previews, without the result sounding like a crossfade.
- **Expected behaviour:** a continuous set where each transition starts and ends on
  section boundaries and never dips or clashes.
- **Technical requirement:** everything in rows 1 to 5, plus a scheduler that renders and
  verifies each transition before it plays, and a live path that can refuse.
- **Gate 31:** Partial. `src/engine/autoset.ts` orders a set and writes one transition
  spec per pair; Studio and the Arranger render those through the same lane model as
  realtime; the 64-bar planner refuses unsafe pairs. But the planner is reachable only
  from the native app, the web transition runner has no level or key model **and no caller at
  all** (`arm()` is never invoked from `src`), and the ordering weights were tuned without
  listening.
- **Missing:** one reachable path that both plans and plays, a live refusal that the DJ
  sees, and validated ordering weights.
- **Difficulty:** Large.
- **CPU and memory:** rendering a candidate transition costs real CPU; the v5 search
  already renders several candidates, so budget for it and keep it off the audio thread.
- **Open-source options:** none needed; this is Gate 31's own differentiator.
- **Test plan:** a 60-minute unattended set on the twelve tracks with zero underruns, no
  transition dipping more than 3 dB, no key clash above the documented threshold, and
  every transition starting within one bar of a section boundary.

### 7. Pre-triggering

- **Evidence: A.** User manual, "Pre-triggering": Play, cue points, loops and stem
  actions can be scheduled to happen at the end of the current section.
  <https://help.algoriddim.com/user-manual/djay-pro-mac/performance-tools/pre-triggering>
- **Problem it solves:** a DJ cannot always press a control exactly on the bar, and a
  jump to the drop half a beat late is worse than not jumping.
- **Expected behaviour:** the action happens on the next section boundary, and the
  pending action is visible and cancellable until then.
- **Technical requirement:** section boundaries as scheduling targets, a queue of pending
  actions, and cancellation before the boundary.
- **Gate 31:** None. There is no scheduling of pending actions against a section boundary.
- **Missing:** the whole feature.
- **Difficulty:** Medium, once sections and boundaries are exported.
- **CPU and memory:** negligible.
- **Open-source options:** none needed.
- **Test plan:** schedule a jump to the drop, assert it fires on the next boundary within
  10 ms, assert cancel before the boundary prevents it, and assert a pending action
  survives a tempo change.

### 8. Phrase looping

- **Evidence: A.** User manual, "What's new in djay Pro 6": phrase looping described as
  loops that follow the music so a loop covers a whole section.
  <https://help.algoriddim.com/topic/using-djay/whats-new-djay-pro-6>
- **Problem it solves:** a fixed 4-beat loop cuts a phrase in half; a loop that matches
  the section keeps the music whole while the DJ works.
- **Expected behaviour:** loop lengths that snap to section and phrase boundaries.
- **Technical requirement:** section and phrase lengths in bars, loop slots that accept
  them, and a scheduling path that keeps the loop in time.
- **Gate 31:** Partial. The loop machine has eight slots, bar-synced starts and follows
  the master tempo; loop lengths are chosen by the DJ, not derived from phrases.
- **Missing:** phrase-length loop options and a one-press phrase loop.
- **Difficulty:** Small.
- **CPU and memory:** none beyond the existing loop slots.
- **Open-source options:** none needed.
- **Test plan:** press phrase loop on a 32-bar section and assert the loop length equals
  the section in bars, that it starts on a bar line within 5 ms, and that it exits in
  time with the grid.

### 9. Track Slicer and live edits

- **Evidence: A.** Two manual pages. Slice divides part of the track into eight equal
  slices, one per pad, with repeat length, quantised jumps and a 4 or 8 beat range, and
  can loop the sliced range; live edits rearrange a track's sections in real time.
  <https://help.algoriddim.com/user-manual/djay-pro-mac/performance-tools/tools-bar/slice>
- **Problem it solves:** creative reworking of a track during a set without a second
  deck or a sampler.
- **Expected behaviour:** pad presses replay a slice in time and release cleanly back
  into the track.
- **Technical requirement:** slice boundaries quantised to the grid, a per-slice
  scheduling path with the same latency compensation as a loop, and a release that
  rejoins the track at the right position.
- **Gate 31:** None. There is no slice pad and no section rearrangement.
- **Missing:** the whole feature.
- **Difficulty:** Medium.
- **CPU and memory:** comparable to the existing loop slots; slices are scheduling, not
  new DSP.
- **Open-source options:** none needed.
- **Test plan:** hold a slice pad for 2 bars and assert the output repeats that slice
  with no gap at the join, and that release rejoins within 5 ms of the underlying
  position.

### 10. Neural Mix: stem separation

- **Evidence: A.** User manual, "Neural Mix bar": two, three or four stems with mute,
  solo and level per stem, with documented groupings (instrumental/acapella,
  percussive/tonal, drums/harmonic/vocals, drums/bass/melodic, drums/bass/harmonic/
  vocals). <https://help.algoriddim.com/user-manual/djay-pro-mac/performance-tools/stems/neural-mix-bar>
- **Problem it solves:** mashups, acapella drops and clean bass swaps without owning
  stems.
- **Expected behaviour:** stems separated in real time or near real time, with bleed low
  enough to perform.
- **Technical requirement:** a separation model, chunked inference, and a mixing path
  that treats each stem as its own source with its own gain.
- **Gate 31:** None. There is no separation and no stem routing.
- **Missing:** the whole feature.
- **Difficulty:** XL, and the only row here with a serious cost profile.
- **CPU and memory:** this is the expensive one. Real-time separation on four stems needs
  a GPU or a very efficient model; on CPU expect offline-only or a large buffer, plus
  several hundred MB of memory per loaded track. This should be measured on the target
  machine before any commitment.
- **Open-source options:** Demucs, Open-Unmix, Spleeter and MDX-family models are the
  usual candidates. Code licences and model weight licences differ from each other and
  from the code; several weight sets carry non-commercial or research-only terms. Not
  verified in this pass. This is the highest licence risk in the list and must be
  settled before any code is written, exactly as the key and genre weights should have
  been.
- **Test plan:** on ten known tracks, measure separation quality against reference stems
  (SDR), measure real-time factor on the reference machine, and assert that a stem swap
  during playback produces no click and no drift over 32 bars.

### 11. Effects and creative transition controls

- **Evidence: A.** User manual: Filter FX puts a filter and an effect such as echo or
  reverb on one knob; creative effects include pitch, Shepard tone, elastic delay and
  loop effects; the Tools panel groups them.
  <https://help.algoriddim.com/topic/using-djay/whats-new-djay-pro-6>
- **Problem it solves:** transitions that sound intentional rather than like a fader
  move.
- **Expected behaviour:** one control that sweeps a musically sensible combination, with
  no zipper noise and no level jump.
- **Technical requirement:** a per-deck effect chain with smoothed parameters, and a
  macro layer that drives several parameters from one control.
- **Gate 31:** Partial. Three-band EQ with kills, one filter per deck, echo, reverb and
  flanger on an FX send, plus a plugin insert. No macro controls and no pitch or Shepard
  effects.
- **Missing:** macro controls, a documented effect set, and level compensation on the
  send.
- **Difficulty:** Small to Medium.
- **CPU and memory:** small, but each added effect is a real-time risk; measure before
  adding.
- **Open-source options:** none needed; the Web Audio graph already exists.
- **Test plan:** sweep each macro over 4 bars and assert no sample discontinuity above a
  click threshold and no level change over 1.5 dB.

### 12. MIDI and professional hardware

- **Evidence: A.** User manual and support topics: a mapping editor with customisable
  actions, controller-specific behaviour, and documented per-controller support
  including Neural Mix on supported hardware.
  <https://help.algoriddim.com/topic/hardware/how-to-map-a-controller>
- **Problem it solves:** nobody performs on a trackpad.
- **Expected behaviour:** plug a controller in, map it once, and have it work in every
  mode.
- **Technical requirement:** a mapping model with conditions, profiles that survive an
  update, and audio device selection that supports an interface plus a cue output.
- **Gate 31:** Partial. `src/engine/midi.ts` has Web MIDI with three built-in profiles
  (DDJ-200, DDJ-FLX4, DDJ-REV1), a learn mode, and profile import and export. Not
  available in iOS Safari. Hardware behaviour is unverified in this audit: no controller
  was connected.
- **Missing:** a mapping editor, mappings for anything beyond three controllers, and
  verified hardware behaviour.
- **Difficulty:** Medium.
- **CPU and memory:** negligible.
- **Open-source options:** none needed.
- **Test plan:** map one control on a real controller and assert the mapped action fires
  once per press with no double-trigger, and that the profile round-trips through export
  and import.

### 13. Library and set preparation

- **Evidence: A.** User manual, "What's new in djay Pro 6": waveform previews of every
  track with headphone preview and similarity sorting, playlist bookmarks, TrackSense
  powered recommendations, playlist search and advanced filtering.
  <https://help.algoriddim.com/topic/using-djay/whats-new-djay-pro-6>
- **Problem it solves:** finding the next track is most of the job in a long set.
- **Expected behaviour:** a library that answers "what next" quickly, from the DJ's own
  music.
- **Technical requirement:** stored analysis per track, fast search, and a similarity
  measure over analysis features.
- **Gate 31:** Partial. Import, analysis, an IndexedDB library with backup, and a
  track map. No library waveform previews, no similarity sorting, no bookmarks, no
  recommendations.
- **Missing:** preview scrubbing in the library, similarity sorting, bookmarks, and a
  batch prepare action.
- **Difficulty:** Medium.
- **CPU and memory:** similarity is cheap if it reads the analysis object; previews need
  peak data stored per track.
- **Open-source options:** none needed.
- **Test plan:** on a 200-track library, assert search returns in under 100 ms, that
  similarity sorting is stable for the same input, and that a preview plays through the
  cue bus only.

## Technical gap analysis

The gap is not a list of features. It is three things, in this order.

1. **Structure is computed and then thrown away.** Rows 1, 2, 3, 4, 7, 8 and 13 all
   depend on the same missing step: exporting the section and phrase data the engine
   already computes. `energy.perBar` is an empty array and `structure.labelled` is
   false. This single change unblocks more of the matrix than any new algorithm.
2. **Nothing that plans is allowed to play, and nothing that plays is allowed to
   refuse.** Rows 4, 6 and 7 all require the planner and the live path to be one path.
   Gate 31's best asset, the refusing planner, cannot be reached by the app most users
   run.
3. **Variable tempo is detected but not followed.** Row 5 is the deepest engineering
   gap, because it touches the grid, sync, loops and the planner at once. It is also the
   one where Gate 31 currently behaves honestly (refuse rather than guess), so it can be
   scheduled after the cheap wins without shipping a lie.

Rows 9, 10 and 11 are creative features. They are worth building only after 1 to 6,
because they all consume structure and none of them fixes a mix that is already broken.

## Implementation roadmap

Aligned with the benchmark SOP's priority table, which matches the master SOP.

| Priority | Work | Depends on | Exit criterion |
| --- | --- | --- | --- |
| P0 | One audio engine; planner on the live path; rendered-audio regression test | nothing | Refused pairs cannot be played in either app; audio regression test green |
| P1 | Export structure and energy; dynamic beat grid; octave-error fix | P0 | Twelve-track regression green; boundaries within one bar on 10 of 12 |
| P2 | Full section labels and colours; cue rules and batch prepare | P1 | Section layer on the waveform; playlist batch leaves every track cued |
| P3 | Phrase sync, nudge and Phrase Meter | P1, P2 | Both decks reach the next section within one bar; nudge moves exactly one bar |
| P4 | Key veto and transition planning on the live path | P0, P1 | No key clash above threshold in a 60-minute set |
| P5 | Automix with editable transition points | P3, P4 | 60 unattended minutes, zero underruns, no dip over 3 dB |
| P6 | Phrase looping, pre-triggering, slices, effects macros; stems only if the licence clears | P3 | Each feature has a rendered-audio test |
| P7 | Mapping editor, hardware verification, library previews and similarity | P2 | One real controller verified; previews through the cue bus only |

## Measurable acceptance criteria

These are the numbers to hold Gate 31 to. They are deliberately blunt.

1. A refused transition is impossible to play from either app, and the refusal names
   the reason in one sentence.
2. On the twelve real tracks, exported section boundaries are within one bar of the
   hand-marked reference on at least 10 tracks.
3. Phrase sync leaves both decks within one bar of the next section boundary, and a
   nudge moves exactly one bar.
4. A 60-minute unattended set runs with zero underruns, no transition dipping more than
   3 dB, and no key clash above the documented threshold.
5. Every audio feature has a rendered-audio test that fails on a plausible regression.
6. Analysis exports every value it computes, or states why it does not.
7. A pre-triggered action fires on the next section boundary within 10 ms and can be
   cancelled before it fires.
8. Library search returns in under 100 ms on a 200-track library.
9. Stem separation, if built, has a cleared licence before the first line of code, and a
   measured real-time factor on the reference machine.
10. No customer-facing claim appears before the test that backs it exists.

## Where Gate 31 should deliberately differ

The benchmark SOP's differentiation list, mapped to code decisions rather than slogans:

- **Transparency:** show the plan, not just the result. The planner's refusal sentence is
  the model for every automated decision.
- **Explainability:** every recommendation carries the reason it was made, from the same
  candidate features that already score transitions.
- **Confidence-based analysis:** already the strongest part of the code. Publish it
  wherever a number is shown, including key, tempo and grid.
- **Harmonic and phrase safeguards:** refuse, do not warn. djay lets you do a clashing
  mix; Gate 31 should make one hard to do by accident.
- **Editable automation:** a generated plan is a draft, and every bracket is draggable.
- **Local-first:** already true and tested. It is a real differentiator against
  subscription and cloud features, and it should stay true.
- **Electronic music focus:** progressive, melodic, techno, trance and psytrance have
  steady grids and long sections, which is exactly where structure analysis pays off and
  where Gate 31 can be measurably better than a generalist.

## What would change this document

A licensed djay Pro 6 session on the reference machine: hands-on timing of Automix,
measured CPU during stem separation, and a blind listen to Phrase Sync on the twelve
tracks. Until that exists, every row above stays at the evidence tier printed next to
it.
