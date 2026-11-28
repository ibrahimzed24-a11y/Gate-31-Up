#!/usr/bin/env bash
# Gate 31 Generate Engine - one-command setup + launch (macOS/Linux)
set -e
cd "$(dirname "$0")"

OS="$(uname -s)"; ARCH="$(uname -m)"

if [ "$OS" = "Darwin" ] && [ "$ARCH" = "x86_64" ]; then
  # --- macOS Intel: torch only exists via conda-forge (PyPI dropped x86_64
  # mac wheels after torch 2.2.2, and AceStepPipeline needs torch >= 2.4).
  if ! command -v conda >/dev/null 2>&1; then
    if [ ! -x "$HOME/miniforge3/bin/conda" ]; then
      echo "[gate31] installing miniforge (once, for the Intel Mac build of torch)..."
      curl -fsSL -o /tmp/miniforge.sh "https://github.com/conda-forge/miniforge/releases/latest/download/Miniforge3-MacOSX-x86_64.sh"
      bash /tmp/miniforge.sh -b -p "$HOME/miniforge3"
      rm -f /tmp/miniforge.sh
    fi
    export PATH="$HOME/miniforge3/bin:$PATH"
  fi
  if [ ! -d "$HOME/miniforge3/envs/gate31-engine" ] && ! conda env list | grep -q "gate31-engine"; then
    echo "[gate31] creating the engine environment (first run only)..."
    conda env create -f environment.mac-intel.yml
  fi
  if ! command -v ffmpeg >/dev/null 2>&1; then
    echo "[gate31] note: ffmpeg not found - mastering falls back to the built-in chain (brew install ffmpeg for the full master)."
  fi
  echo "[gate31] engine starting on http://127.0.0.1:8787 - open Gate 31 -> Studio -> GENERATE"
  exec conda run --no-capture-output -n gate31-engine python server.py
fi

# --- Linux / Apple Silicon / anything else: plain pip venv.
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
