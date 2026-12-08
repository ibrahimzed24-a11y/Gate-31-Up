# AUDIO_ENGINE

Status: Phase Zero baseline, from `src/engine/engine.ts` (710 lines) at `029a37000`.

## What exists

Per deck, one Web Audio graph built in `engine.ts`:

```
source -> stretch (key lock) or shifter fallback
       -> 3-band EQ -> filter -> FX send -> plugin insert -> fader
       -> master bus -> limiter -> destination
                                    cue bus -> second output device
```

- **Scheduling** is on the audio clock through an AudioWorklet scheduler; a source is
  started with an exact `start(when)` rather than a timer, so a transition's lanes are
  sample-accurate.
- **Rate** changes use `playbackRate`; **key lock** moves the ratio into the stretch
  worklet instead, so tempo changes without pitch.
- **Latency compensation**: `STRETCH_INPUT_LATENCY = 0.175` (`engine.ts:11`) is
  subtracted so the first stretched sample lands on the beat. That is 175 ms from
  press to sound on the stretch path, and it is not shown anywhere in the UI.
- **Limiter** sits on the master bus; the planner also measures rendered level before
  accepting a mix.
- **Cue** is a separate bus routed to a chosen output device (`setSinkId`), so the DJ
  can pre-listen. Web only.
- **Recording** taps the master through a worklet, and `setupRecorder()` returns early
  if the shifter worklet failed to load, so a failed module load removes recording with
  no message.

## Tests

`engine` behaviour is covered indirectly: transport, seek, set-seek, autochain and
worklet-scheduling tests pass. **No test renders audio and inspects the samples**, so a
gain, filter or limiter regression would pass every gate.

## Known defects

1. `engine.ts:475`: the early return for an unchanged rate sits inside a comment, so
   every rate set re-anchors the playhead and reschedules the stretch pipeline.
2. No `devicechange` listener in `src`: unplugging the cue device leaves the cue bus
   silent until the picker is used again.
3. One worklet load decides two features (recording and the key-lock quality).

## What is missing against SOP section 7

Configurable buffer and latency; a documented latency budget per device; device
recovery; underrun detection and reporting; a latency and CPU measurement harness;
parity with the desktop engine, which has no key lock, limiter, cue or recorder at all.

## Next

P0: fix the dead guard, add device recovery, split the worklet health check from the
recorder, and show measured input latency per deck. P1: a rendered-audio regression
test (sine and click fixtures through the graph, compared to expected gain and timing).
