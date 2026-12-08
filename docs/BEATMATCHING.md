# BEATMATCHING

Status: Phase Zero baseline, from `engine.ts`, `phasetrack.ts`, `beatgrid.ts`,
`position.ts` at `029a37000`.

## What exists

- **Tempo sync**: `syncTempo` sets the other deck's rate to the tempo ratio, folding
  half and double so a 70 against 140 pairs at 1.0 rather than 2.0.
- **Phase sync**: `syncPhase` seeks the incoming deck so its beat lands on the playing
  deck's beat, subtracting the stretch input latency so the correction is audible where
  it is intended.
- **Running phase tracking**: `phasetrack.ts` keeps a phase error between decks and
  feeds a correction, so a mix does not drift apart over 32 bars.
- **Drift**: `beatgrid.ts` measures drift against the constant grid and detects
  variable tempo, which is what makes an honest confidence possible.
- **Manual override**: the grid editor rewrites BPM and first beat, resyncs the grid and
  saves with the track; Reset returns the analyser's values. There is no undo history.
- **Auto-sync on play**: `Deck.play` calls `autoStart`, which applies tempo and phase
  from the other deck when the switch is on.

## Tests

Transport, seek, set-seek, autochain and phase tests pass. They assert scheduling
behaviour, not audio: no test measures the audible beat alignment on a rendered mix.

## What is missing

- **Phrase alignment as a constraint.** The phrase map exists and the planner scores
  it, but live sync aligns beats, not 8-bar phrases.
- **A documented tempo range** and what happens at the edges (a 40% rate change sounds
  wrong before it sounds broken).
- **Drift riding**: a track with a wandering grid is flagged, not followed.
- **Native parity**: the desktop app has its own sync code and no phase tracker.
- **Measured sync accuracy** on real tracks.

## Next

P3: make phrase alignment a first-class constraint in the planner and in live sync;
add a rendered-audio test that measures beat alignment to the sample; document the
tempo range and warn in the UI when a pair exceeds it.
