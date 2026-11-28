#!/usr/bin/env python3
"""
Gate 31 Generate Engine — local instrumental music generation for Gate 31.

Runs ACE-Step 1.5 (MIT license, commercial use allowed — see LICENSE-NOTES.md)
fully on this device. No cloud, no account, no subscription. After the first
model download it works offline forever.

API (localhost only):
  GET  /health    -> {"ok": true, "device": "cuda|mps|cpu", "model": "...", "busy": false}
  POST /generate  -> WAV bytes
     body: {"prompt": str, "bpm": int, "key_scale": str,
            "audio_duration": seconds, "quality": "draft"|"hifi"}
     headers out: X-Track-Name, X-QC

Quality pipeline: ACE-Step render -> QC (clip/silence check) -> club mastering
(ffmpeg if present, else built-in numpy fallback) -> 48 kHz stereo WAV.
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
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

# ---------------------------------------------------------------- config

VARIANTS = {
    # quality tier -> (HF repo, inference steps, guidance)
    "draft": ("ACE-Step/acestep-v15-xl-turbo-diffusers", 8, 1.0),
    "hifi": ("ACE-Step/acestep-v15-sft", 40, 7.0),
}
SAMPLE_RATE = 48000
TARGET_LUFS = -9.0   # club loudness, matching DJ masters
TRUE_PEAK = -1.0     # dBTP ceiling

# ---------------------------------------------------------------- model

_pipe = None
_pipe_variant = None
_lock = threading.Lock()
_busy = False


def _device():
    import torch
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    if getattr(torch, "xpu", None) and torch.xpu.is_available():
        return "xpu"
    return "cpu"


def _load(variant_key: str):
    """Load (and cache) the pipeline for the requested quality tier."""
    global _pipe, _pipe_variant
    import torch
    from diffusers import AceStepPipeline

    if _pipe is not None and _pipe_variant == variant_key:
        return _pipe
    repo, _, _ = VARIANTS[variant_key]
    dev = _device()
    dtype = torch.bfloat16 if dev in ("cuda", "xpu") else torch.float32
    pipe = AceStepPipeline.from_pretrained(repo, torch_dtype=dtype)
    pipe = pipe.to(dev)
    if _pipe is not None:
        del _pipe
        if dev == "cuda":
            torch.cuda.empty_cache()
    _pipe, _pipe_variant = pipe, variant_key
    return pipe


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


class GenRequest(BaseModel):
    prompt: str
    bpm: int = 124
    key_scale: str = "A minor"
    audio_duration: float = 120
    quality: str = "draft"


@app.get("/health")
def health():
    return {"ok": True, "device": _device(), "model": _pipe_variant, "busy": _busy}


@app.post("/generate")
def generate(req: GenRequest):
    global _busy
    if req.quality not in VARIANTS:
        return JSONResponse({"error": "quality must be draft or hifi"}, status_code=400)
    duration = max(10.0, min(600.0, float(req.audio_duration)))
    bpm = max(60, min(200, int(req.bpm)))
    prompt = (req.prompt or "").strip() or "instrumental club track"
    if "instrumental" not in prompt.lower():
        prompt = "instrumental, " + prompt

    if not _lock.acquire(blocking=False):
        return JSONResponse({"error": "engine is busy with another track"}, status_code=409)
    _busy = True
    try:
        import torch
        repo, steps, guidance = VARIANTS[req.quality]
        pipe = _load(req.quality)
        kwargs = dict(
            prompt=prompt,
            lyrics="",
            audio_duration=duration,
            num_inference_steps=steps,
        )
        # bpm / key conditioning: ACE-Step honours them inside the caption
        pipe_kwargs = dict(kwargs)
        meta = f"{bpm} bpm, {req.key_scale}"
        pipe_kwargs["prompt"] = f"{prompt}, {meta}"
        if _pipe_variant != "draft" and guidance and guidance > 1.0:
            pipe_kwargs["guidance_scale"] = guidance
        with torch.no_grad():
            audio = pipe(**pipe_kwargs).audios[0]
        arr = audio.T.cpu().float().numpy() if hasattr(audio, "T") else np.asarray(audio)
        notes = _qc(arr, SAMPLE_RATE)
        mastered = _master(arr, SAMPLE_RATE)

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


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8787, log_level="info")
