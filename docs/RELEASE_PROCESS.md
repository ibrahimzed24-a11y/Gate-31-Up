# RELEASE_PROCESS

Status: Phase Zero baseline. Current process as it actually exists on 9 December 2026.

## What exists

- **Branches**: 18, with `main` as the deploy line and `native-picker-3` as the newest
  work (22 commits ahead of `main`). Several branches are stale by months.
- **Web deploy**: Vercel builds `main`. The live build reports
  `{"sha":"b1bdd3a","builtAt":"2026-12-01T19:54:26.723Z"}` at `/api/version`.
- **Desktop builds**: produced locally with `electron-builder.yml`, unsigned,
  unnotarised, x64 only, no Windows artifact, no auto-update.
- **Releases**: 14 on the releases page: v0.1.0 with four assets from the web packaging
  line, plus 13 native x64 prereleases dated 1 December, several without a dmg.
- **Sales site**: separate repository, deployed at its own commit (`ca427f0`).
  `gate-31.app` is not registered, so the product has no owned domain.

## What this means

The desktop app a buyer downloads is not built from `main`, is not signed, and is not
the same engine as the web app. Nothing ties a release to a commit or a test run, so
"what is shipped" is answered by memory rather than by a record.

## Process to adopt

1. **One source of truth for the version**: a single version in `package.json`, stamped
   into `/api/version` and into the desktop artifact, with the commit SHA.
2. **A release is a commit**: tag `vX.Y.Z` on a green build of the release branch, with
   the test run and the twelve-track analysis attached to the release notes.
3. **Gates before tagging**: types, tests, build, rendered-audio regression, analysis
   regression, and a manual Live smoke test on the target machine.
4. **Signed artifacts**: signing and notarisation for macOS, and a documented minimum
   OS version.
5. **Release notes that match the code**: no claim in a release note or on the sales
   page that the artifact does not implement. Today the sales page advertises key lock
   and mobile platforms the desktop build does not have.
6. **Rollback**: keep the previous artifact attached to its tag so a bad release can be
   withdrawn without a rebuild.

## Approvals

Production deploy, public release, pricing and payment configuration, and any
customer-facing claim require the owner's explicit approval. Preparing a build,
writing notes and staging an artifact do not.
