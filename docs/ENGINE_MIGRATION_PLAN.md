# ENGINE_MIGRATION_PLAN

One audio engine, two shells. Written 9 December 2026 at `029a37000` + `docs/engineering-audit`
(`06d28ee`), before any code is moved. Decision made by the owner: the TypeScript web engine
is the base, and the desktop app becomes a shell around the same core.

This document plans the move. It changes nothing on its own.

## What exists today

| Piece | Where | State |
| --- | --- | --- |
| Web engine: decks, EQ, filter, FX send, plugin insert, limiter, cue bus, key lock, recorder, worklet scheduling | `src/engine/engine.ts` (`Engine`, `Deck`, `LoopSlot`) | The real engine. Tested. |
| Analysis, beat grid, key, genre, sections, cues, phrase map | `src/engine/*.ts` | Shared by both apps already |
| Planner and transition render | `src/engine/mix/`, `studio.ts`, `livetrans.ts` | Planner reachable only from the native UI |
| Desktop shell A | `electron/main.cjs` at the repo root, `app://` scheme over the static Next export in `out/`, permissions for midi and audio capture | Already exists, and already loads the web app |
| Desktop shell B | `native/`: own `package.json` (Electron 45), own `main.js` with a disk library store, own engine (`src/engine/deck.js`, `mixer.js`, two worklets, `latency.js`, `cues.js`), own UI (`src/ui/ui.js` plus a committed `bundle.js`) | The shipped Mac build. This is the duplicate. |
| Native bridge to the core | `native/src/ui/ui.js` imports `../lib/mix`, `../lib/loops`, `../lib/mix/drift` | `native/lib/` **is not in the repository**, so the committed `ui/bundle.js` cannot be rebuilt from this tree |

That last row is the reason this plan exists in this shape: the shipped desktop UI is a
committed artifact whose sources are partly missing, exactly like `native/vendor/analyzer.js`.
Nothing can be verified about it by reading the repo.

## Target

```
                 src/engine  (one implementation: audio, analysis, planner, render)
                      |
        +-------------+-------------+
        |                           |
  Next web app               Electron shell (root electron/main.cjs)
  (browser, Vercel)          loads the same static export over app://
                             adds what a browser cannot do
```

- **One deck, one mixer, one transition runner, one analysis path.** No second DSP.
- **Two shells, one core.** The web app stays the accessible edition. The desktop app stays
  the professional build, and its professional value comes from shell capabilities rather
  than from a forked engine.
- The SOP's section 5 split survives: same core, different delivery.

## What the desktop shell keeps

1. The window, menus and app lifecycle.
2. File access the browser makes awkward: opening a folder of tracks, revealing a file,
   writing exports next to the source.
3. Audio output selection, including routing cue to a second device and remembering it.
4. A library file on disk, so the collection is portable and survives a profile reset.
   IndexedDB stays the working store; the file is export and import.
5. Packaging, signing, notarisation and updates.
6. Diagnostics: a log file, the analysis timings, the audio device in use.
7. Permissions handling for Web MIDI and audio capture (already configured in
   `electron/main.cjs`).

## What it drops

| Dropped | Why |
| --- | --- |
| `native/src/engine/deck.js`, `mixer.js`, `deck-worklet.js`, `mixer-worklet.js`, `latency.js`, `cues.js` | Duplicate DSP, untested against the core, no key lock or limiter |
| `native/src/ui/*` including the committed `bundle.js` | A second UI with its own vocabulary, unrebuildable from this tree |
| `native/vendor/analyzer.js` | Committed analysis bundle with no build script; the core's worker replaces it |
| `native/src/main.js` library store | Replaced by the core's store plus a shell-side export file |

Nothing is deleted until Phase 1 and Phase 2 pass. The directory is then retired in one
commit, and the branches and releases that reference it are left alone.

## The shared interface

Two boundaries, both small.

**Host, provided by the shell** (preload, `contextIsolation` on, no Node in the renderer):

```ts
interface Host {
  version(): Promise<{ sha: string; builtAt: string; shell: 'web' | 'desktop' }>;
  chooseFiles(): Promise<File[]>;          // browser: <input type=file>
  chooseFolder(): Promise<File[]>;         // desktop only, null on web
  revealFile(path: string): Promise<void>; // desktop only
  audioOutputs(): Promise<MediaDeviceInfo[]>;
  setCueOutput(deviceId: string): Promise<boolean>;
  readLibraryFile(): Promise<string | null>;   // desktop only
  writeLibraryFile(json: string): Promise<void>;
  log(line: string): void;
}
```

**Core, provided by `src/engine`** (already most of the way there): `Engine`, `Deck`,
`LoopSlot`, `analyseChannels` and the analysis worker, `planMix64FromAudio` and
`toSchedule`, `renderSet`, `Library`. The rule for the whole migration: the core never
imports from `native/` or from React, and the shell never implements audio.

## Order of work

Each phase is a branch, a green gate, and a merge candidate. No phase starts before the
one before it has an exit that was actually observed.

### Phase 1: prove the shell path (no deletions)

Build `ELECTRON=1 next build`, package with the root `electron-builder.yml`, and run the
result. Check, in this order: AudioWorklet under `app://`, IndexedDB persistence across a
restart, two decks playing with sync, one transition, recording, cue to a second device,
Web MIDI with a controller if one is available.
**Exit:** a packaged desktop app plays two decks and runs a transition from the shared
core, with `native/src/engine` not loaded. Written checklist with the device and OS.
**Effort:** one session, plus a hardware check.

### Phase 2: move the shell affordances

Implement `Host` in `electron/main.cjs` and `preload`, wire the five desktop-only calls,
keep IndexedDB as the working store and add library export and import to a file.
**Exit:** a checklist that the current desktop build's features all still work, item by
item, plus the new ones. Nothing regressed.

### Phase 3: retire `native/`

One commit, deletions only, after Phases 1 and 2 pass: the duplicate engine, the worklets,
the UI bundle, the vendor analyzer, the native `package.json` scripts that build them.
**Exit:** `grep -r "new AudioContext" src/ native/` returns one implementation; the
repository has one scheduler, one limiter, one transition runner. Tests and build green.

### Phase 4: parity and regression

A rendered-audio test on fixtures, run against the core once and asserted for both shells;
CI builds the desktop artifact from the same commit as the web build, so a release cannot
drift from `main` again.
**Exit:** one commit produces both artifacts; the regression suite fails if the shells
diverge.

### Phase 5: professional shell features

Only after the above: exclusive-mode or low-latency audio backend if the platform needs
it, more than two output devices, hardware sysex, a signed and notarised build, an update
channel. Each of these is a decision with a licence and support cost, not a checkbox.

## Risks

| Risk | Effect | Handling |
| --- | --- | --- |
| A browser API the custom UI used is missing or different in the exported app | Phase 1 fails | Phase 1 is exactly this test; it is the cheapest place to find out |
| The exported Next app performs worse than the hand-written UI | The desktop build feels slower | Measure time to first sound and CPU during a transition in Phase 1, not later |
| The native build has behaviour the web app lacks that nobody documented | Users lose something | Phase 2's checklist is built from the native UI source before it is deleted, not from memory |
| IndexedDB in Electron is lost on an update | Users lose their library | Library file export in Phase 2; verify across an app update |
| Signing and notarisation were never done | A professional build cannot ship | Already a P8 item; unchanged by this plan |

## What would invalidate this plan

- Phase 1 shows the exported app cannot do something the custom UI does, and the gap is
  not closable through the shell. Then the choice becomes: fix it in the core, or keep a
  thin native renderer that consumes the compiled core. Either is still one engine.
- The owner decides the desktop build must keep its current look exactly. Then the shell
  hosts the same core behind the existing UI, and only the DSP is deleted.

## Explicitly out of scope

Deleting branches, tags or releases. Changing the project licence (GPL-3.0-or-later stays
untouched; the choice belongs to the owner). Deploying, merging to main, or touching the
live app. Changing what the sales page says.
