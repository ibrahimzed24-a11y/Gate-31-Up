# Launcher spec - how the Gate 31 desktop shell runs the engine

Goal: the DJ never touches a terminal. The GENERATE tab is the whole experience.

## Lifecycle the shell implements

1. **App start (or first GENERATE open):** spawn the engine as a child process:
   - dev/repo layout: `generator/.venv/bin/python generator/server.py`
   - packaged layout: run the frozen engine binary (PyInstaller bundle of
     `server.py` + `download.py`; CPU-only torch keeps it lean)
   - IMPORTANT for Intel Macs: freeze on the GitHub Actions `macos-13` runner
     from a miniforge env (`generator/environment.mac-intel.yml`) - PyPI has no
     torch for macOS x86_64 since 2.2.2, conda-forge ships pytorch 2.14.1 for
     osx-64. Freeze with Python 3.12, deployment target macOS 12+.
   - env: `GATE31_WEIGHTS=<app data dir>/engine-weights` so weights live with
     the app's data, not the repo
   - stdout/stderr -> the app's log file
2. **Health:** poll `GET http://127.0.0.1:8787/health` until `ok: true`
   (cold start with torch import can take 10-30 s; that is normal).
3. **First run:** the engine downloads the weights itself in the background.
   The tab reads `weights.state` / `weights.progress` from /health and shows
   the progress bar. Nothing for the shell to do.
4. **Crash:** if the child exits unexpectedly, show the engine's last log line
   in the tab and offer RESTART (respawn the same command).
5. **Quit:** terminate the child on app quit (SIGTERM is enough; it holds no
   state besides the model in memory).

## Ports and security

- Loopback only (`127.0.0.1:8787`), no auth needed on a single-user machine.
- The engine answers cross-origin and Private-Network-Access headers so the
  web build can reach it too.

## States the tab already renders (from /health)

- engine unreachable -> "Engine not running on this device" (web fallback text)
- `weights.state = downloading/verifying/extracting` -> progress bar + detail
- `weights.state = error` -> the real error + RETRY (POST /weights/retry)
- `weights.state = ready` -> GENERATE TRACK enabled
