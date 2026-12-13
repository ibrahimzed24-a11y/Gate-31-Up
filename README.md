# Gate 31

Browser-based DJ software. Two decks, waveform with beat grid, BPM and key detection, auto-sync (on by default, can be turned off), EQ and filter, echo/reverb/flanger, loops, hot cues, a synthesized sampler, playlists and file import. Light and dark themes.

Your audio files stay on your device: they are decoded and analysed in the browser. Tracks downloaded from Suno (MP3/WAV) import like any other file.

## Working in this repo
Any agent working in this repo must read `AGENTS.md` first: it sets the six stages every change goes through and the design bar this product is judged against.
The engineering discipline we adopt from open-source skill repositories is vendored under `skills/`; start at `skills/INDEX.md`.

## Stack
- Next.js (App Router, TypeScript) on Vercel
- Web Audio API for the engine (runs in the browser)
- Vitest for the analysis tests
- Local-first: no database yet. Plan: Neon Postgres for accounts and synced playlists later.

## Layout
```
src/analysis   BPM, first-beat and key detection (pure functions, tested)
src/engine     Web Audio engine: decks, EQ, FX, sync, sampler
src/components UI (client component)
src/app        Next.js pages, global styles, API routes (/api/health)
tests          Vitest tests
```

## Run
```
npm install
npm run dev        # http://localhost:3000
npm test
npm run build
```

## Known limits (v0.1)
- No key-lock: changing tempo also shifts pitch.
- BPM detection assumes a steady tempo.
- No stems, recording or saved library yet (the library clears on reload).
- Tested in desktop Chrome; real phones and iOS audio not tested yet.
- No Suno or MCP connection: only import of files you downloaded.
