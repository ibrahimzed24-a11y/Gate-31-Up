# SYSTEM_ARCHITECTURE

Status: Phase Zero baseline, from the code at `029a37000`.

## Three runtimes, one repository

| Runtime | Where | Language | What it does |
| --- | --- | --- | --- |
| Web app | `src/`, Next.js 15 App Router, React 19 | TypeScript | The product most users see: analysis in workers, Web Audio graph with AudioWorklet, IndexedDB library, Live/Studio/Arranger screens |
| Desktop app | `native/` shell plus `native/src/engine` | Plain JS, Electron | The shipped Mac build: its own decks, loops and mixer, its own UI, analysis through a committed bundle |
| Demo app | public repo `ibrahimzed24-a11y/gate31` | Vite + Supabase | Older, unrelated implementation; public while the real repo is private |

The web app and the desktop app **share the analysis code and nothing else**. The
desktop app re-implements playback and mixing in JavaScript
(`native/src/engine/`), and imports only the planner from the TypeScript engine
(`native/src/ui/ui.js:3` imports `src/engine/mix`). No test renders the same input
through both engines and compares the result.

## Web app module map

```
src/engine/                 audio and analysis, no React
  engine.ts                 deck graph: 3-band EQ, filter, FX send, plugin insert,
                            fader, limiter; worklet scheduling; rate/seek/stretch
  beatgrid.ts               constant grid, drum spans, pulse repair, drift
  analysis.ts               decode -> channels -> analysis object
  analysisobject.ts         versioned contract: value, confidence, reason
  phasetrack.ts             running phase error between decks
  harmony.ts, setkey.ts     key distance, Camelot, set key, chroma fit
  keyrules.ts               rule and model key estimation
  vocalout.ts               centre cancel / mid dip over an overlap
  livetrans.ts              web transition runner (shape-driven, unguarded)
  autocue.ts, cue.ts        generated and manual hot cues
  sections.ts               section labels over the beat grid
  autoset.ts                set ordering and transition specs
  studio.ts                 studio render path (realtime == offline)
  importpipe.ts             decode, analyse, store
  store.ts                  IndexedDB library and backup
  midi.ts                   Web MIDI mapping
  mix/                      the 64-bar planner and refusal logic
src/components/             panels and controls (Live, Studio, Arranger)
src/app/                    routes and the version endpoint
native/                     Electron shell, its own engine, its own UI
tests/                      unit, analysis, accuracy harnesses, browser scripts
```

## Data flow, web app

1. Import: `importpipe` decodes the file, keeps the decoded buffer for the session,
   copies channels for the worker, runs analysis, writes the analysis object and the
   audio blob to IndexedDB.
2. Playback: `engine.ts` builds one graph per deck, schedules sources on the audio
   clock, and shifts rate or stretch through worklets.
3. Transition: the UI either calls `livetrans` (web) or asks `mix/` for a plan and
   renders it (native, and Studio/Arranger offline).
4. Studio: `studio.ts` renders a set through the same lane model the realtime path
   uses, so preview and export are the same code.

## State and storage

- State: React state in components, a small `store.ts` library layer, no state library.
- Storage: IndexedDB for the library, the analysis objects and the audio blobs.
- Backup: JSON export/import of the library; there is no set-project file.

## Build and CI

- `npx tsc --noEmit`, `npx vitest run`, `npx next build` are the three gates; all
  green at `029a37000`.
- Two GitHub workflows in `.github/workflows/`; neither runs on real audio and neither
  produces a signed desktop artifact.
- Deployment: Vercel from `main`. The live build answers `{"sha":"b1bdd3a"}` at
  `/api/version`, which is 22 commits behind `native-picker-3`.

## The seam that matters

The audio engine is duplicated. Every fix to playback, transitions or safety has to be
made twice, in two languages, and only the TypeScript side has tests. See
`ENGINEERING_AUDIT.md` for the recommended single-engine target.
