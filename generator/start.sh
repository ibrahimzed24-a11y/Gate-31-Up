#!/usr/bin/env bash
# Gate 31 Generate Engine - one-command setup + launch (macOS/Linux)
set -e
cd "$(dirname "$0")"

if [ ! -d .venv ]; then
  echo "[gate31] creating python environment..."
  python3 -m venv .venv
fi
./.venv/bin/pip install --quiet --upgrade pip
if [ ! -f .venv/.deps-ok ]; then
  echo "[gate31] installing dependencies (first run only)..."
  ./.venv/bin/pip install --quiet -r requirements.txt
  touch .venv/.deps-ok
fi
if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "[gate31] note: ffmpeg not found - mastering falls back to the built-in chain (brew install ffmpeg for the full master)."
fi
echo "[gate31] engine starting on http://127.0.0.1:8787 - open Gate 31 -> Studio -> GENERATE"
exec ./.venv/bin/python server.py
