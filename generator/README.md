# Gate 31 Generate Engine

Gate 31's own instrumental music engine. It runs **ACE-Step 1.5** (MIT license,
commercial use allowed, your tracks are yours) fully on your device. No cloud,
no account, no subscription. After the first download it works offline forever.

## What it does

The GENERATE tab in Gate 31 Studio talks to this small local service on
`http://127.0.0.1:8787`. You describe a track (or pick a style), set BPM, key
and length, and the engine renders a mastered 48 kHz WAV that drops straight
into your Gate 31 library.

- **DRAFT**: 4 steps - fastest preview. For trying ideas.
- **HI-FI**: 8 steps - the full-quality render. Use it for the take you keep.

Both tiers run on the same ACE-Step 1.5 xl-turbo pipeline, which its model card
rates "Very High" - above the older sft checkpoint - so one model (about 11 GB)
covers both.

Every render is quality-checked (clipping, silence, DC offset) and club-mastered
(high-pass, loudness to -9 LUFS, true-peak limiter) before it reaches you.

## Setup (once)

**macOS (Intel and Apple Silicon):**
```bash
cd generator
./start.sh
```
On Intel Macs `start.sh` sets up miniforge automatically (PyPI stopped shipping
torch for Intel Macs after torch 2.2.2 and the engine needs torch >= 2.4;
conda-forge still builds it for osx-64). On Apple Silicon and Linux a plain
pip venv is used. ffmpeg is optional but recommended for the best mastering.

**Windows (PowerShell, Python 3.10+):**
```powershell
cd generator
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python server.py
```

The first run downloads the model (about 11 GB) from **Gate 31's own release**
(https://github.com/ibrahimzed24-a11y/gate31-engine-weights/releases/tag/engine-weights-v1),
not from any third party. The GENERATE tab shows live progress; the download
resumes by itself if the connection drops and every part is verified (SHA-256).
That's the only time the engine ever needs the internet.

## Measure real speed on your device

```bash
./.venv/bin/python server.py --bench 30
```
Prints model load time and render time for a 30-second draft as JSON.

## Hardware expectations (honest)

| Device | DRAFT | HI-FI |
|---|---|---|
| GPU with 4+ GB VRAM (RTX class) | seconds per track | under a minute |
| Apple Silicon Mac (MPS) | fast | minutes |
| Intel Mac / CPU only | minutes | tens of minutes - queue it and let it cook |

The engine auto-detects CUDA, Apple MPS, Intel XPU or CPU.

## Files

- `server.py` - the engine service (FastAPI)
- `requirements.txt` - Python dependencies
- `start.sh` - one-command setup + launch for macOS/Linux
- `LICENSE-NOTES.md` - why this is free forever and yours to sell
