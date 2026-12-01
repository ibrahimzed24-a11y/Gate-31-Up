# Licence intake checklist (one entry per piece taken from a reference repo)

Project licence: GPL-3.0-or-later. Owner rule: Mixxx notices only in LICENSE and NOTICE, nothing in code comments.

## Before the code is merged
1. Record upstream repo, commit SHA, file path, and the licence text that file is under (per-file header first, repo LICENSE second). Add an entry to `provenance.json` (kind `copied` or `derived`).
2. Read the actual file header. Three outcomes:
   - header says "GPL-2.0-or-later" / "version 2 or (at your option) any later version": usable, relicensed as v3-or-later through the "or later" grant.
   - header says "GPL-2.0-only" / "version 2 only": **blocked**. It cannot be combined into a GPL-3.0 work. Rewrite from the idea instead (clean-room, someone who has not read the code writes from a description).
   - header says "GPL-3.0-only": combined work is distributed under v3 only. Our own files stay "or later", but that file cannot be relicensed; acceptable, record it.
   - no header (many Mixxx files): the repo LICENSE applies. Record "no per-file header, repo LICENSE v2-or-later" and the commit SHA the LICENSE was read at.
3. Check the folder, not just the file: Mixxx `lib/` holds vendored libraries with their own licences (check each: LGPL ok, GPL-2.0-or-later ok, GPL-2.0-only blocked, non-commercial blocked).
4. Models, weights and datasets are separate from code: check their licence on its own (madmom models are non-commercial; Essentia is AGPL-3.0).
5. Translating C++ to TypeScript is a derived work: keep it a `derived` entry, not an `idea`.

## In the repo
- A copied or derived file keeps the upstream copyright and licence header text unchanged (removing it breaks the licence). Owner rule says Mixxx notices live only in LICENSE/NOTICE: if the upstream header names Mixxx, that is an owner decision (the licence needs the header kept; QA recommends keeping it and not adding any other Mixxx mention in code).
- NOTICE entry: id, what was taken, where, upstream project and copyright holders, licence and version, commit SHA.
- Packaging: LICENSE and NOTICE must ship inside the installer (electron-builder `files` currently lists only out/**, electron/**, package.json: add them or `extraResources`).

## Gates (tests/licence/guard.test.ts)
- every `copied`/`derived` entry has a NOTICE entry
- no `GPL-2.0-only`, AGPL, or non-commercial licence string in any entry or source header
- no new "Mixxx" token in src/ outside the allowlisted comments
