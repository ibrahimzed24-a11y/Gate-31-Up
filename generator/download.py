#!/usr/bin/env python3
"""
Gate 31 engine weights — first-run downloader.

Fetches the model weights from Gate 31's OWN release (not Hugging Face):
  https://github.com/ibrahimzed24-a11y/gate31-engine-weights/releases/tag/engine-weights-v1
The weights are ACE-Step 1.5 (MIT license, (c) 2026 ACEStep — license ships
inside the archive), mirrored unmodified so Gate 31 never depends on a third
party to install or run.

Design: resume-safe, verify-everything, atomic.
  1. fetch manifest.json (part list + SHA-256 of every part and of the tar)
  2. download each part with HTTP Range resume; verify its SHA-256
  3. concatenate parts -> engine-weights.tar; verify the tar SHA-256
  4. extract to the weights dir; write a .done marker
  Any interruption just resumes where it stopped.

Progress is shared through the module-level STATUS dict (read by server.py).
"""

import hashlib
import json
import os
import tarfile
import threading
import urllib.request

RELEASE = "https://github.com/ibrahimzed24-a11y/gate31-engine-weights/releases/download/engine-weights-v1"
MANIFEST_URL = f"{RELEASE}/manifest.json"

DEFAULT_DIR = os.path.expanduser("~/.gate31/engine-weights")

STATUS = {
    "state": "missing",   # missing | downloading | verifying | extracting | ready | error
    "progress": 0.0,      # 0..1 across the whole job
    "detail": "",
    "error": "",
}
_lock = threading.Lock()
_thread = None


def weights_dir() -> str:
    return os.environ.get("GATE31_WEIGHTS", DEFAULT_DIR)


def model_dir() -> str:
    return os.path.join(weights_dir(), "draft")


def is_ready() -> bool:
    return os.path.exists(os.path.join(model_dir(), ".done"))


def _sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _fetch(url: str, dest: str, expected_sha: str, expected_size: int) -> None:
    """Download one file with resume; verify hash. Retries forever with backoff."""
    import time
    while True:
        try:
            have = os.path.getsize(dest) if os.path.exists(dest) else 0
            if have > expected_size:
                os.unlink(dest)
                have = 0
            req = urllib.request.Request(url)
            if have:
                req.add_header("Range", f"bytes={have}-")
            with urllib.request.urlopen(req, timeout=60) as r, open(dest, "ab") as f:
                while True:
                    chunk = r.read(1 << 20)
                    if not chunk:
                        break
                    f.write(chunk)
            if os.path.getsize(dest) == expected_size and _sha256(dest) == expected_sha:
                return
            os.unlink(dest)  # corrupt or truncated past repair: start this file over
        except Exception as e:  # noqa: BLE001 - network blips are expected on laptops
            STATUS["detail"] = f"connection hiccup ({type(e).__name__}), retrying"
            time.sleep(3)


def _run() -> None:
    try:
        root = weights_dir()
        os.makedirs(root, exist_ok=True)
        STATUS.update(state="downloading", detail="reading manifest")
        with urllib.request.urlopen(MANIFEST_URL, timeout=30) as r:
            manifest = json.load(r)
        parts = manifest["parts"]
        total = sum(p["size"] for p in parts)

        def progress():
            done = 0
            for p in parts:
                path = os.path.join(root, p["name"])
                done += min(os.path.getsize(path), p["size"]) if os.path.exists(path) else 0
            STATUS["progress"] = done / total if total else 0.0

        paths = []
        for i, p in enumerate(parts, 1):
            dest = os.path.join(root, p["name"])
            paths.append(dest)
            STATUS["detail"] = f"downloading part {i} of {len(parts)}"
            _fetch(f"{RELEASE}/{p['name']}", dest, p["sha256"], p["size"])
            progress()

        STATUS.update(state="verifying", detail="checking the download")
        tar_path = os.path.join(root, manifest["archive"]["name"])
        with open(tar_path, "wb") as out:
            for p in paths:
                with open(p, "rb") as f:
                    for chunk in iter(lambda: f.read(1 << 20), b""):
                        out.write(chunk)
        if _sha256(tar_path) != manifest["archive"]["sha256"]:
            for p in paths:
                os.unlink(p)
            os.unlink(tar_path)
            raise RuntimeError("checksum mismatch after assembly - parts deleted, safe to retry")

        STATUS.update(state="extracting", detail="unpacking the model", progress=0.97)
        with tarfile.open(tar_path) as tar:
            tar.extractall(root, filter="data")
        os.unlink(tar_path)
        for p in paths:
            os.unlink(p)
        with open(os.path.join(root, manifest["archive"]["top_dir"], ".done"), "w") as f:
            f.write(manifest["model"] + "\n")
        STATUS.update(state="ready", progress=1.0, detail="")
    except Exception as e:  # noqa: BLE001 - shown verbatim in the UI
        STATUS.update(state="error", error=f"{type(e).__name__}: {e}")


def ensure_started() -> dict:
    """Start the download if needed (idempotent). Returns the live STATUS."""
    global _thread
    with _lock:
        if is_ready():
            STATUS.update(state="ready", progress=1.0)
        elif STATUS["state"] == "error":
            pass  # caller may call retry() to clear and start over
        elif _thread is None or not _thread.is_alive():
            STATUS.update(state="downloading", detail="starting", error="")
            _thread = threading.Thread(target=_run, daemon=True)
            _thread.start()
    return STATUS


def retry() -> dict:
    with _lock:
        STATUS.update(state="missing", error="")
    global _thread
    _thread = None
    return ensure_started()
