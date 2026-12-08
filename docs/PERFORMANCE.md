# PERFORMANCE

Status: Phase Zero baseline. All numbers measured on 9 December 2026 in this tree, on
one machine, in a worker where noted.

## Measured

| Measure | Value | How |
| --- | --- | --- |
| Full analysis of a 5-minute track | 1.11 s | `analyseChannels(300 s, 44.1 kHz)` |
| Beat grid of the same track | 1.89 s | `beatgrid` on the same channels |
| Perceived import time | about 3 s a track | sum of the two, in a worker |
| Production build | 229 kB first load, 43 s | `npx next build` |
| Test suite | 99.9 s for 549 tests | `npx vitest run` |
| Decoded audio in memory | about 105 MB per 5-minute stereo track | computed from the buffer size |

The two analysis timings came from a temporary test that was deleted after measuring;
re-running it is the first task of the performance harness in `TEST_STRATEGY.md`.

## What is not measured

Underruns, CPU per deck during a transition, memory across a long set, time to first
sound after import, latency from press to audible change (the code assumes 175 ms on
the stretch path), and the cost of the key-lock stretch worklet under load.

## Structural limits

- Channel copies are made before the worker handoff, so a long set is a memory problem
  before it is a CPU problem.
- The library keeps a full copy of every audio file in IndexedDB, which is what makes
  it survive a reload and also what will hit the quota on a large library.
- Analysis is per track and sequential in practice; there is no batching policy.

## Budgets to adopt

| Path | Budget |
| --- | --- |
| Import, 5-minute track | under 4 s on the reference machine, no main-thread block over 50 ms |
| Live transition | zero underruns over a 30-minute session with two decks and one effect send |
| Press to audible change, key lock on | under 200 ms, and shown in the UI |
| Memory, 100-track library loaded | under 1.5 GB |

## Next

P7: add the harness, publish these numbers in the app's own diagnostics panel, and
make the twelve-track analysis run a nightly job.
