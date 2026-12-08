# SECURITY

Status: Phase Zero baseline, from `tests/no-external/`, `docs/licence/`,
`package.json` and the workflows at `029a37000`.

## Strengths

- **Local only, by test.** `tests/no-external/` fails the suite if the app loads
  third-party resources. No telemetry, no analytics, no remote fonts at runtime.
- **No secrets in the tree.** Checked across branches; the only credential path is a
  PAT held outside the repository.
- **Licence provenance is a registry with a guard.** `docs/licence/provenance.json`
  records the origin of every asset and model, and `tests/licence/guard.test.ts` pins
  the unresolved non-commercial risk so it cannot be quietly dropped.

## Open risks

| Risk | Severity | Detail |
| --- | --- | --- |
| Model provenance | Blocks selling | Key and genre weights derive from GiantSteps material; one catalogue lists it CC BY-NC-SA. The Mac app already ships those weights to anyone who downloaded it. |
| Project licence vs plan | Blocks selling | The repo is GPL-3.0-or-later and the Mac app ships that notice. `docs/desktop-plan.md` states a no-GPL rule, so the shipped artifact and the plan disagree. |
| Dependency advisories | Low | `npm audit --omit=dev`: one high (postcss via Next 15.5.29), one moderate (Next). The fix is Next 16, a breaking change. |
| Unsigned desktop build | Medium | No signing, no notarisation, no auto-update signature, so nothing verifies what a user runs. |
| Committed vendor bundle | Medium | `native/vendor/analyzer.js` is an esbuild output with no build script; it cannot be reproduced from source, so its contents cannot be audited by reading it. |
| Public copy of an older app | Medium | `ibrahimzed24-a11y/gate31` is public: a different Vite app with Supabase sync, readable while the real repo is private. |

## Not applicable here

There is no server, no account system, no user data store and no payment path in the
product, so the usual web surface does not exist yet. When a sales or licence server is
added, it needs its own review.

## Next

P8: settle the model licence (retrain on the clean set or licence the data), decide the
project licence before taking money, sign and notarise the desktop build, add an update
signature, and rebuild the vendor bundle from source in CI.
