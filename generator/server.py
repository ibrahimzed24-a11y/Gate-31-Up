#!/usr/bin/env python3
"""
Gate 31 Generate Engine — local instrumental music generation for Gate 31.

Runs ACE-Step 1.5 (MIT license, commercial use allowed — see LICENSE-NOTES.md)
fully on this device. No cloud, no account, no subscription.

The model weights come from Gate 31's OWN release (see download.py), never
from a third party at install or generation time. On first run this service
downloads them in the background and reports progress through /health, so the
GENERATE tab in Gate 31 can show one honest flow: starting -> downloading ->
ready -> generating.

API (localhost only):
  GET  /health    -> {"ok", "device", "model_loaded", "busy",
                      "weights": {"state", "progress", "detail", "error"}}
  POST /weights/retry   -> restart a failed weights download
  POST /generate  -> WAV bytes
     body: {"prompt": str, "bpm": int, "key_scale": str,
            "audio_duration": seconds, "quality": "draft"|"hifi"}
     headers out: X-Track-Name, X-QC

Quality tiers run on the same ACE-Step xl-turbo pipeline (its model card
rates turbo "Very High", above the older sft checkpoint):
  draft = 4 steps (fast preview)   hifi = 8 steps (full quality)

Quality pipeline: ACE-Step render -> QC (clip/silence check) -> club mastering
(ffmpeg if present, else built-in numpy fallback) -> 48 kHz stereo WAV.

Bench mode (measures real speed on this device):
  python3 server.py --bench [seconds]   # default 30s draft render
"""

import io
import os
import re
import subprocess
import tempfile
import threading
import time

import numpy as np
import soundfile as sf
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

import download  # local module: weights fetch + STATUS

# ---------------------------------------------------------------- config

STEPS = {"draft": 4, "hifi": 8}
SAMPLE_RATE = 48000
TARGET_LUFS = -9.0   # club loudness, matching DJ masters
TRUE_PEAK = -1.0     # dBTP ceiling
MODEL_NAME = "ACE-Step 1.5 xl-turbo"

# ---------------------------------------------------------------- model

_pipe = None
_lock = threading.Lock()
_busy = False



def _free_ram_gb() -> float:
    """Physical RAM in GB (macOS/Linux, no dependencies)."""
    try:
        return os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") / 1e9
    except (ValueError, OSError, AttributeError):
        return 0.0


def _device():
    import torch
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    if getattr(torch, "xpu", None) and torch.xpu.is_available():
        return "xpu"
    return "cpu"


def _load():
    """Load (and cache) the pipeline from the LOCAL weights dir."""
    global _pipe
    import torch
    from diffusers import AceStepPipeline

    if _pipe is not None:
        return _pipe
    if not download.is_ready():
        raise RuntimeError("model weights are not on this device yet")
    dev = _device()
    # xl-turbo is ~8 GB fp32: on a CPU-only laptop with little RAM, bfloat16
    # halves that and is the difference between fitting and swapping to death.
    dtype = torch.bfloat16 if dev in ("cuda", "xpu") or (dev == "cpu" and _free_ram_gb() < 20) else torch.float32
    pipe = AceStepPipeline.from_pretrained(download.model_dir(), torch_dtype=dtype)
    _pipe = pipe.to(dev)
    return _pipe


# ---------------------------------------------------------------- audio qc + mastering

def _qc(audio: np.ndarray, sr: int) -> list[str]:
    """Basic quality checks; returns human-readable notes."""
    notes = []
    peak = float(np.max(np.abs(audio))) if audio.size else 0.0
    clipped = float(np.mean(np.abs(audio) > 0.999)) if audio.size else 0.0
    rms = float(np.sqrt(np.mean(audio**2))) if audio.size else 0.0
    if clipped > 0.0001:
        notes.append(f"clipping in {clipped * 100:.2f}% of samples (fixed in mastering)")
    if rms < 1e-4:
        notes.append("output is near-silent - try another seed or a clearer description")
    dc = float(np.mean(audio)) if audio.size else 0.0
    if abs(dc) > 0.01:
        notes.append("DC offset removed")
    if not notes:
        notes.append(f"clean render, peak {20 * np.log10(max(peak, 1e-9)):.1f} dBFS")
    return notes


def _master(audio: np.ndarray, sr: int) -> np.ndarray:
    """Club mastering: high-pass, loudness normalize, true-peak limiter.
    Uses ffmpeg when available; falls back to a numpy chain."""
    audio = audio - np.mean(audio, axis=0, keepdims=True)  # DC removal
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as fi, \
         tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as fo:
        in_wav, out_wav = fi.name, fo.name
    try:
        sf.write(in_wav, audio, sr)
        cmd = [
            "ffmpeg", "-y", "-v", "error", "-i", in_wav,
            "-af", f"highpass=f=30,loudnorm=I={TARGET_LUFS}:TP={TRUE_PEAK}:LRA=11,alimiter=limit=0.89:level=false",
            "-ar", str(sr), "-c:a", "pcm_s16le", out_wav,
        ]
        subprocess.run(cmd, check=True, timeout=120)
        mastered, _ = sf.read(out_wav, dtype="float32")
        return mastered
    except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
        # fallback: RMS normalize + soft clip
        rms = float(np.sqrt(np.mean(audio**2))) or 1e-9
        target_rms = 10 ** (TARGET_LUFS / 20) * 0.5
        out = audio * (target_rms / rms)
        ceiling = 10 ** (TRUE_PEAK / 20)
        return np.tanh(out / ceiling) * ceiling
    finally:
        for p in (in_wav, out_wav):
            try:
                os.unlink(p)
            except OSError:
                pass


# ---------------------------------------------------------------- api

app = FastAPI(title="Gate 31 Generate Engine")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def private_network(request, call_next):
    # lets the Gate 31 web app call this loopback engine (Chrome Private Network Access)
    resp = await call_next(request)
    resp.headers["Access-Control-Allow-Private-Network"] = "true"
    return resp


class GenRequest(BaseModel):
    prompt: str
    bpm: int = 124
    key_scale: str = "A minor"
    audio_duration: float = 120
    quality: str = "draft"


@app.get("/health")
def health():
    return {
        "ok": True,
        "device": _device(),
        "model": MODEL_NAME,
        "model_loaded": _pipe is not None,
        "busy": _busy,
        "weights": dict(download.STATUS),
    }


@app.post("/weights/retry")
def weights_retry():
    return download.retry()


def _render(prompt: str, bpm: int, key_scale: str, duration: float, quality: str) -> tuple[np.ndarray, float]:
    """One render pass. Returns (audio, seconds_taken)."""
    import torch
    pipe = _load()
    steps = STEPS[quality]
    t0 = time.time()
    with torch.no_grad():
        audio = pipe(
            prompt=f"{prompt}, {bpm} bpm, {key_scale}",
            lyrics="",
            audio_duration=duration,
            num_inference_steps=steps,
        ).audios[0]
    arr = audio.T.cpu().float().numpy() if hasattr(audio, "T") else np.asarray(audio)
    return arr, time.time() - t0


@app.post("/generate")
def generate(req: GenRequest):
    global _busy
    if req.quality not in STEPS:
        return JSONResponse({"error": "quality must be draft or hifi"}, status_code=400)
    if not download.is_ready():
        st = download.ensure_started()
        return JSONResponse(
            {"error": "model is still downloading", "weights": dict(st)}, status_code=425)
    duration = max(10.0, min(600.0, float(req.audio_duration)))
    bpm = max(60, min(200, int(req.bpm)))
    prompt = (req.prompt or "").strip() or "instrumental club track"
    if "instrumental" not in prompt.lower():
        prompt = "instrumental, " + prompt

    if not _lock.acquire(blocking=False):
        return JSONResponse({"error": "engine is busy with another track"}, status_code=409)
    _busy = True
    try:
        arr, took = _render(prompt, bpm, req.key_scale, duration, req.quality)
        notes = _qc(arr, SAMPLE_RATE)
        mastered = _master(arr, SAMPLE_RATE)
        notes.append(f"rendered in {took:.0f}s on {_device()}")

        slug = re.sub(r"[^a-z0-9]+", "-", prompt.lower())[:40].strip("-") or "track"
        name = f"{slug}-{bpm}bpm"
        buf = io.BytesIO()
        sf.write(buf, mastered, SAMPLE_RATE, format="WAV", subtype="PCM_16")
        return Response(
            buf.getvalue(),
            media_type="audio/wav",
            headers={
                "X-Track-Name": name,
                "X-QC": "; ".join(notes),
                "Access-Control-Expose-Headers": "X-Track-Name, X-QC",
            },
        )
    except Exception as e:  # noqa: BLE001 - surface the real error to the DJ
        return JSONResponse({"error": f"{type(e).__name__}: {e}"}, status_code=500)
    finally:
        _busy = False
        _lock.release()


# ---------------------------------------------------------------- bench

def _bench(seconds: float) -> None:
    """Measure real render speed on this device and print it as JSON."""
    import json as j
    print(j.dumps({"event": "weights", "state": download.STATUS["state"]}))
    if not download.is_ready():
        print("weights not downloaded yet - run the engine once first", flush=True)
        download.ensure_started()
        while download.STATUS["state"] not in ("ready", "error"):
            time.sleep(5)
            print(j.dumps({"event": "downloading", "progress": round(download.STATUS["progress"], 3),
                           "detail": download.STATUS["detail"]}), flush=True)
        if download.STATUS["state"] == "error":
            print(j.dumps({"event": "error", "error": download.STATUS["error"]}))
            raise SystemExit(1)
    t0 = time.time()
    _load()
    load_s = time.time() - t0
    arr, render_s = _render("instrumental deep house club track, punchy kick, warm bassline",
                            124, "A minor", seconds, "draft")
    print(j.dumps({
        "event": "bench", "device": _device(), "model_load_s": round(load_s, 1),
        "render_s": round(render_s, 1), "audio_s": seconds, "steps": STEPS["draft"],
        "seconds_per_audio_second": round(render_s / seconds, 2),
    }))


if __name__ == "__main__":
    import sys
    if "--bench" in sys.argv:
        i = sys.argv.index("--bench")
        secs = float(sys.argv[i + 1]) if len(sys.argv) > i + 1 else 30.0
        _bench(secs)
    else:
        download.ensure_started()  # first run: weights download starts immediately
        import uvicorn
        uvicorn.run(app, host="127.0.0.1", port=8787, log_level="info")
