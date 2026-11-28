# Gate 31 Generate Engine

Gate 31's own instrumental music engine. It runs **ACE-Step 1.5** (MIT license,
commercial use allowed, your tracks are yours) fully on your device. No cloud,
no account, no subscription. After the first download it works offline forever.

## What it does

The GENERATE tab in Gate 31 Studio talks to this small local service on
`http://127.0.0.1:8787`. You describe a track (or pick a style), set BPM, key
and length, and the engine renders a mastered 48 kHz WAV that drops straight
into your Gate 31 library.

- **DRAFT**: turbo model, 8 steps - seconds on a GPU, minutes on a CPU. For trying ideas.
- **HI-FI**: full SFT model, 40 steps - the highest quality render. Slower; use it for the take you keep.

Every render is quality-checked (clipping, silence, DC offset) and club-mastered
(high-pass, loudness to -9 LUFS, true-peak limiter) before it reaches you.

## Setup (once)

You need Python 3.10+ and, for the best mastering, ffmpeg (optional but recommended).

**macOS:**
```bash
cd generator
./start.sh
```

**Windows (PowerShell):**
```powershell
cd generator
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python server.py
```

The first run downloads the model (a few GB) from Hugging Face. That's the only
time the engine ever needs the internet.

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
