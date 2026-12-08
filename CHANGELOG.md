# Changelog

All notable changes to Gate 31. Format follows Keep a Changelog; dates are EET.

## [Unreleased]

### Added
- `docs/` engineering baseline written from the code at `029a37000`: product spec,
  architecture, engineering audit, audio engine, music analysis, beatmatching, harmonic
  engine, transition engine, test strategy, performance, security, release process,
  roadmap and known issues.
- `docs/GATE31_SOP.md`: the governing master SOP, stored verbatim so every future
  contributor works from the same document.

### Changed
- Nothing in `src/` or `native/` was modified. This branch is documentation only.

## [0.1.0] - 2026-12-01

### Added
- Desktop packaging line with the first four-asset release.
- Native x64 prereleases for macOS.

### Known at this release
- Desktop build has no key lock, limiter, headphone cue or recording.
- Desktop analyser ships as a prebuilt bundle.
- Builds are unsigned and unnotarised.
- Key and genre weights carry an unresolved licence question.

## [0.0.x] - 2026-11

### Added
- Web engine: deck graph with EQ, filter, FX send, plugin insert, limiter, cue bus,
  key lock and recording.
- Analysis: tempo, beat, downbeat, key, mode, loudness, drum regions, phrase map.
- Beat-grid correction, hot cues, sync with phase tracking, harmonic advice and set key.
- 64-bar transition planner with refusal logic; Studio render through the same lanes.
- IndexedDB library with backup, Web MIDI mapping, local-only rule and licence guard.
