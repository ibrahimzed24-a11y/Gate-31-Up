# Gate 31 desktop apps: packaging plan (macOS + Windows)

Goal: ship Gate 31 as a macOS app and a Windows app, free tooling only, without breaking what already works in the browser.

## Recommendation: Electron + electron-builder

Why Electron and not Tauri:

- Gate 31's controller support depends on the Web MIDI API. Electron embeds Chromium, where Web MIDI works the same as in Chrome.
- Tauri uses the system webview. On macOS that is WKWebView, which has no Web MIDI support, so a DDJ-REV1 could not connect in the macOS app. On Windows Tauri uses WebView2 (Chromium), which does have MIDI, but needing two different MIDI stories defeats the point.
- Capacitor/Cordova wrap mobile webviews, not desktop.

Electron and electron-builder are both MIT licensed, matching our licence rule (no GPL/AGPL). All tooling below is free.

## What the desktop app is

- The same Next.js app, exported/bundled so it runs fully offline inside Electron (no dependency on Vercel being up).
- Electron main process opens one window, loads the local build, and grants Web MIDI + audio permissions (Electron requires a permission handler for `midi`/`midiSysex`; ~20 lines).
- IndexedDB persistence, service worker, analysis workers and Signalsmith Stretch all work unchanged inside Chromium.

## Build pipeline (free)

- electron-builder produces a signed-or-unsigned `.dmg`/`.zip` (macOS) and `.nsis` installer / portable `.exe` (Windows).
- GitHub Actions on `macos-latest` and `windows-latest` runners build both. Private repos get 2,000 free minutes/month; two builds use roughly 20, well inside the free tier.
- electron-updater with GitHub Releases gives free auto-updates.

## Code signing reality (the only real cost)

- macOS: unsigned apps show "unidentified developer"; users right-click, then Open. Works, but rough. Proper signing + notarization needs an Apple Developer membership ($99/year). Plan: ship unsigned first, buy the membership when money allows.
- Windows: unsigned installers trigger a SmartScreen warning ("Windows protected your PC", click through). SignPath.io offers free code signing for open-source projects but requires a public repo; our repo is private. Plan: unsigned first, revisit if the repo goes public or a certificate is bought.
- Neither warning blocks installs; both are cosmetic trust friction, fine for early users.

## Steps when we start

1. Add `electron` + `electron-builder` dev dependencies and a `main.cjs` (window, permission handler for MIDI, menu).
2. Produce a static/offline bundle of the app (Electron loads `index.html` locally; keep the Vercel PWA as the always-fresh web version).
3. GitHub Actions workflow: build on both OS runners, attach installers to a release.
4. Smoke-test MIDI on the real DDJ-REV1 in the desktop build (same permission path as Chrome).
5. Add download buttons on the sales site (macOS `.dmg`, Windows installer), each labeled with the unsigned-install steps.

## What stays as is

- The PWA at gate-31-up.vercel.app remains the zero-install path and the version that updates itself.
- iOS/Android stay PWA-only for now (Electron is desktop-only).
