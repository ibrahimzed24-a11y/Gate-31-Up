#!/usr/bin/env python3
"""
Gate 31 On-Device Genre Model Trainer & TypeScript Exporter

Trains a calibrated L2-regularized multinomial logistic regression classifier
over Gate 31's 85-dimensional feature vector (13 rhythm/band features + 72
Mel-24 / spectral / flux-periodicity timbre features) and exports a zero-dependency
TypeScript module (`genre_model.ts`) ready for `src/engine/genre_model.ts`.

Usage:
  1) Retrain from Gate 31's bundled FMA feature dump:
     python3 train_genre_model.py \
       --features docs/ml/fma-sample-features.json \
       --out src/engine/genre_model.ts

  2) Train on your own DJ library (subfolders named by genre, e.g. house/, techno/):
     python3 train_genre_model.py \
       --audio-dir /path/to/your/genres \
       --out src/engine/genre_model.ts

Dependencies:
  - Always required: numpy, scipy
  - Only for --audio-dir mode: librosa (pip install librosa)
"""

from __future__ import annotations

import argparse
import collections
import json
from pathlib import Path
from typing import Any

import numpy as np
from scipy.optimize import minimize

RHYTHM_KEYS = [
    "bpm",
    "fourFloor",
    "backbeat",
    "kickPerBeat",
    "hatsPerBeat",
    "onsetsPerBeat",
    "low",
    "mid",
    "high",
    "sustainLow",
]

DEFAULT_FAMILIES = [
    "drum and bass",
    "dubstep",
    "hip-hop",
    "house",
    "pop",
    "techno",
]


def rhythm_vector(entry: dict[str, Any]) -> list[float]:
    f = entry["f"]
    bpm = float(f["bpm"])
    return [float(f[k]) for k in RHYTHM_KEYS] + [
        float(np.log2(max(bpm, 1.0) / 100.0)),
        float(abs(np.log2(max(bpm, 1.0) / 128.0))),
        float(entry.get("conf", 0.5)),
    ]


def mel_filterbank(sr: int = 44100, n_fft: int = 2048, n_mels: int = 24, fmin: float = 30.0, fmax: float = 16000.0) -> np.ndarray:
    m = lambda f: 2595.0 * np.log10(1.0 + f / 700.0)
    im = lambda m_: 700.0 * (10.0 ** (m_ / 2595.0) - 1.0)
    pts = im(np.linspace(m(fmin), m(fmax), n_mels + 2))
    bins = np.floor((n_fft + 1) * pts / sr).astype(int)
    fb = np.zeros((n_mels, n_fft // 2 + 1), dtype=np.float64)
    for i in range(n_mels):
        a, b, c = bins[i], bins[i + 1], bins[i + 2]
        if b > a:
            fb[i, a:b] = (np.arange(a, b) - a) / (b - a)
        if c > b:
            fb[i, b:c] = (c - np.arange(b, c)) / (c - b)
    return fb


def extract_timbre_72(x: np.ndarray, sr: int = 44100) -> list[float] | None:
    """Match Gate 31's docs/ml/rich.py 72-dim timbre + flux-periodicity extractor."""
    if len(x) < sr * 20:
        return None
    if len(x) > sr * 24:
        mid = len(x) // 2
        x = x[mid - sr * 12 : mid + sr * 12]
    n_fft, hop = 2048, 1024
    fb = mel_filterbank(sr, n_fft, 24, 30.0, min(16000.0, sr * 0.48))
    win = np.hanning(n_fft)
    frames = np.lib.stride_tricks.sliding_window_view(x, n_fft)[::hop] * win
    S = np.abs(np.fft.rfft(frames, axis=1)) ** 2
    M = np.log10(S @ fb.T + 1e-10)
    freqs = np.fft.rfftfreq(n_fft, 1.0 / sr)
    tot = S.sum(axis=1) + 1e-12
    cen = (S * freqs).sum(axis=1) / tot
    cs = np.cumsum(S, axis=1)
    roll = freqs[(cs >= 0.85 * tot[:, None]).argmax(axis=1)]
    flat = np.exp(np.log(S + 1e-12).mean(axis=1)) / (S.mean(axis=1) + 1e-12)
    flux = np.maximum(0.0, np.diff(M, axis=0)).sum(axis=1)
    flux_c = flux - flux.mean()
    ac = np.correlate(flux_c, flux_c, mode="full")[len(flux_c) - 1 :]
    ac = ac / (ac[0] + 1e-12)
    lags = ac[8:80:4]
    feat = (
        list(M.mean(axis=0))
        + list(M.std(axis=0))
        + [
            float(cen.mean() / 1000.0),
            float(cen.std() / 1000.0),
            float(roll.mean() / 1000.0),
            float(flat.mean()),
            float(flux.mean()),
            float(flux.std()),
        ]
        + [float(v) for v in lags]
    )
    return [float(v) for v in feat]


def extract_rhythm_13_from_audio(x: np.ndarray, sr: int = 44100) -> list[float] | None:
    """Approximate Gate 31's 13-dim rhythm feature vector from raw audio via librosa."""
    import librosa

    if len(x) < sr * 20:
        return None
    length = min(len(x), sr * 90)
    s0 = max(0, (len(x) - length) // 2)
    seg = x[s0 : s0 + length].astype(np.float64)

    onset_env = librosa.onset.onset_strength(y=seg, sr=sr)
    tempo, beat_frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr)
    bpm = float(np.asarray(tempo).reshape(-1)[0])
    if not (40.0 < bpm < 240.0) or len(beat_frames) < 16:
        return None
    beat_times = librosa.frames_to_time(beat_frames, sr=sr)
    first_beat = float(beat_times[0])
    conf = 0.75

    hop = 256
    n = len(seg) // hop
    fps = sr / hop
    a_l = np.exp(-2.0 * np.pi * 150.0 / sr)
    a_m = np.exp(-2.0 * np.pi * 2500.0 / sr)
    e_l = np.zeros(n)
    e_m = np.zeros(n)
    e_h = np.zeros(n)
    l1 = 0.0
    l2 = 0.0
    for f in range(n):
        o = f * hop
        sl = sm = sh = 0.0
        for i in range(hop):
            v = seg[o + i]
            l1 += (1.0 - a_l) * (v - l1)
            l2 += (1.0 - a_m) * (v - l2)
            lo = l1
            mi = l2 - l1
            hi = v - l2
            sl += lo * lo
            sm += mi * mi
            sh += hi * hi
        e_l[f] = np.sqrt(sl / hop)
        e_m[f] = np.sqrt(sm / hop)
        e_h[f] = np.sqrt(sh / hop)

    def flux(arr: np.ndarray) -> np.ndarray:
        out = np.zeros_like(arr)
        prev = np.maximum(arr[1:-1], arr[:-2])
        out[2:] = np.maximum(0.0, arr[2:] - prev)
        return out

    f_l, f_m, f_h = flux(e_l), flux(e_m), flux(e_h)
    t_l, t_m, t_h = float(e_l.mean()), float(e_m.mean()), float(e_h.mean())
    tot = t_l + t_m + t_h or 1.0
    beat = 60.0 / bpm
    fb = first_beat % beat
    nb = int((len(seg) / sr - fb) / beat) - 1
    if nb < 16:
        return None

    def at(arr: np.ndarray, t: float) -> float:
        c = int(round(t * fps))
        lo_i = max(0, c - 2)
        hi_i = min(len(arr), c + 4)
        return float(arr[lo_i:hi_i].max()) if hi_i > lo_i else 0.0

    def pos(arr: np.ndarray, phase: int) -> float:
        vals = [at(arr, fb + b * beat) for b in range(nb) if b % 4 == phase]
        return float(np.mean(vals)) if vals else 0.0

    k4 = [pos(f_l, p) for p in range(4)]
    k_max, k_min = max(max(k4), 1e-9), min(k4)
    four_floor = (k_min / k_max) * min(1.0, k_min / (float(f_l.mean()) * 6.0 + 1e-9))

    m4 = sorted([pos(f_m, p) for p in range(4)], reverse=True)
    backbeat = (
        max(0.0, (m4[1] - m4[2]) / m4[1]) * min(1.0, m4[1] / (float(f_m.mean()) * 4.0 + 1e-9))
        if m4[0] > 0 and m4[1] > 0
        else 0.0
    )

    def peaks(arr: np.ndarray, mult: float) -> int:
        th = float(arr.mean()) * mult
        gap = max(2, int(round(fps * 0.06)))
        cnt, last = 0, -99
        for i in range(2, len(arr) - 1):
            if arr[i] > th and arr[i] >= arr[i - 1] and arr[i] >= arr[i + 1] and i - last >= gap:
                cnt += 1
                last = i
        return cnt

    beats = (n / fps) / beat
    kick_pb = peaks(f_l, 3.0) / beats
    hats_pb = peaks(f_h, 3.0) / beats
    onsets_pb = (peaks(f_l, 3.0) + peaks(f_m, 3.0) + peaks(f_h, 3.0)) / beats
    sustain_low = float(np.percentile(e_l, 30) / t_l) if t_l > 0 else 0.0

    return [
        bpm,
        four_floor,
        backbeat,
        kick_pb,
        hats_pb,
        onsets_pb,
        t_l / tot,
        t_m / tot,
        t_h / tot,
        sustain_low,
        float(np.log2(bpm / 100.0)),
        float(abs(np.log2(bpm / 128.0))),
        conf,
    ]


def stratified_kfold(y: np.ndarray, k: int = 5, seed: int = 0) -> list[np.ndarray]:
    rng = np.random.RandomState(seed)
    folds: list[list[int]] = [[] for _ in range(k)]
    for cls in np.unique(y):
        idx = np.where(y == cls)[0].copy()
        rng.shuffle(idx)
        for i, j in enumerate(idx):
            folds[i % k].append(int(j))
    return [np.array(f, dtype=int) for f in folds]


def fit_logreg(
    X: np.ndarray,
    y_idx: np.ndarray,
    n_cls: int,
    C: float = 0.25,
    balanced: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    mu = X.mean(axis=0)
    sd = X.std(axis=0) + 1e-8
    Xs = np.clip((X - mu) / sd, -5.0, 5.0)
    N, D = Xs.shape
    counts = np.bincount(y_idx, minlength=n_cls)
    w_cls = (N / (n_cls * np.maximum(counts, 1))) if balanced else np.ones(n_cls)
    sw = w_cls[y_idx]
    sw_sum = float(sw.sum())

    def loss_grad(params: np.ndarray) -> tuple[float, np.ndarray]:
        W = params[: D * n_cls].reshape(D, n_cls)
        b = params[D * n_cls :]
        logits = Xs @ W + b
        logits -= logits.max(axis=1, keepdims=True)
        exp_l = np.exp(logits)
        probs = exp_l / exp_l.sum(axis=1, keepdims=True)
        log_p = np.log(probs[np.arange(N), y_idx] + 1e-12)
        loss = -float(np.sum(sw * log_p)) / sw_sum + (0.5 / (C * N)) * float(np.sum(W * W))
        diff = probs.copy()
        diff[np.arange(N), y_idx] -= 1.0
        diff *= sw[:, None] / sw_sum
        gW = Xs.T @ diff + (1.0 / (C * N)) * W
        gb = diff.sum(axis=0)
        return loss, np.concatenate([gW.ravel(), gb])

    res = minimize(
        loss_grad,
        np.zeros((D + 1) * n_cls, dtype=np.float64),
        jac=True,
        method="L-BFGS-B",
        options={"maxiter": 800},
    )
    W = res.x[: D * n_cls].reshape(D, n_cls)
    b = res.x[D * n_cls :]
    return mu, sd, W, b


def predict_proba(model: tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray], X: np.ndarray) -> np.ndarray:
    mu, sd, W, b = model
    Xs = np.clip((X - mu) / sd, -5.0, 5.0)
    logits = Xs @ W + b
    logits -= logits.max(axis=1, keepdims=True)
    probs = np.exp(logits)
    return probs / probs.sum(axis=1, keepdims=True)


def evaluate_cv(
    X: np.ndarray,
    y: np.ndarray,
    classes: list[str],
    C: float = 0.25,
    balanced: bool = False,
) -> dict[str, Any]:
    folds = stratified_kfold(y, k=5, seed=0)
    preds = np.zeros(len(y), dtype=int)
    probs = np.zeros((len(y), len(classes)), dtype=np.float64)
    for fi in range(5):
        val = folds[fi]
        tr = np.concatenate([folds[j] for j in range(5) if j != fi])
        model = fit_logreg(X[tr], y[tr], len(classes), C=C, balanced=balanced)
        p = predict_proba(model, X[val])
        probs[val] = p
        preds[val] = p.argmax(axis=1)

    acc = float((preds == y).mean())
    bal_acc = float(np.mean([(preds[y == c] == c).mean() for c in range(len(classes))]))
    per_class = {
        c: {
            "correct": int((preds[y == i] == i).sum()),
            "total": int((y == i).sum()),
            "recall": round(float((preds[y == i] == i).mean()), 3),
        }
        for i, c in enumerate(classes)
    }
    hi = probs.max(axis=1) >= 0.65
    hi_acc = float((preds[hi] == y[hi]).mean()) if hi.sum() else 0.0
    return {
        "accuracy": round(acc, 4),
        "balanced_accuracy": round(bal_acc, 4),
        "sure_threshold_accuracy": round(hi_acc, 4),
        "sure_threshold_coverage": round(float(hi.mean()), 4),
        "per_class": per_class,
    }


def load_from_fma_json(path: Path, families: list[str] | None) -> tuple[np.ndarray, np.ndarray, list[str]]:
    raw = json.load(open(path, "r", encoding="utf-8"))
    rhythm = [x for x in raw["rhythm"] if x.get("f") and str(x["id"]) in raw["timbre"]]
    if families:
        fam_set = set(families)
        rhythm = [x for x in rhythm if x["genre"] in fam_set]
    classes = sorted(set(x["genre"] for x in rhythm))
    c2i = {c: i for i, c in enumerate(classes)}
    X = np.array([rhythm_vector(x) + raw["timbre"][str(x["id"])] for x in rhythm], dtype=np.float64)
    y = np.array([c2i[x["genre"]] for x in rhythm], dtype=int)
    return X, y, classes


def load_from_audio_dir(audio_dir: Path) -> tuple[np.ndarray, np.ndarray, list[str]]:
    import librosa

    exts = {".mp3", ".wav", ".flac", ".ogg", ".m4a"}
    rows_x: list[list[float]] = []
    rows_y: list[str] = []
    for genre_dir in sorted(p for p in audio_dir.iterdir() if p.is_dir()):
        label = genre_dir.name.strip().lower().replace("_", " ")
        for fpath in sorted(genre_dir.rglob("*")):
            if fpath.suffix.lower() not in exts:
                continue
            try:
                y_audio, sr = librosa.load(str(fpath), sr=44100, mono=True)
                r13 = extract_rhythm_13_from_audio(y_audio, sr)
                t72 = extract_timbre_72(y_audio, sr)
                if r13 is not None and t72 is not None:
                    rows_x.append(r13 + t72)
                    rows_y.append(label)
            except Exception as exc:
                print(f"[skip] {fpath.name}: {exc}")
    classes = sorted(set(rows_y))
    c2i = {c: i for i, c in enumerate(classes)}
    return np.array(rows_x, dtype=np.float64), np.array([c2i[g] for g in rows_y], dtype=int), classes


def fmt_arr(arr: np.ndarray, decimals: int = 5) -> str:
    return json.dumps([round(float(v), decimals) for v in arr])


def fmt_mat(mat: np.ndarray, decimals: int = 5) -> str:
    rows = [json.dumps([round(float(v), decimals) for v in row]) for row in mat]
    return "[\n    " + ",\n    ".join(rows) + "\n  ]"


def export_typescript(
    out_path: Path,
    classes: list[str],
    model: tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray],
    metrics: dict[str, Any],
    source_label: str,
) -> None:
    mu, sd, W, b = model
    # Store W transposed as [n_classes][n_features] for fast dot product in TS
    W_t = W.T
    ts_code = f'''// Auto-generated by train_genre_model.py — on-device ML genre classifier for Gate 31.
// Trained on: {source_label}
// 5-fold CV accuracy: {metrics["accuracy"]:.1%} (balanced: {metrics["balanced_accuracy"]:.1%})
// High-confidence (>= 0.65) accuracy: {metrics["sure_threshold_accuracy"]:.1%} ({metrics["sure_threshold_coverage"]:.1%} coverage)
// Pure TypeScript, zero runtime dependencies — safe for src/engine/analysis.worker.ts.

import {{ genreFeatures }} from './genre';
import type {{ Genre }} from './genre';

export type GenreVerdictLabel = 'sure' | 'check' | 'not sure';

export interface GenrePrediction extends Genre {{
  label: GenreVerdictLabel;
  top3: Array<{{ name: string; prob: number }}>;
}}

const CLASSES: readonly string[] = {json.dumps(classes)};
const MU: readonly number[] = {fmt_arr(mu)};
const SD: readonly number[] = {fmt_arr(sd)};
const BIAS: readonly number[] = {fmt_arr(b)};
const WEIGHTS: readonly (readonly number[])[] = {fmt_mat(W_t)};

function fftRadix2(re: Float64Array, im: Float64Array): void {{
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {{
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {{
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }}
  }}
  for (let len = 2; len <= n; len <<= 1) {{
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {{
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {{
        const a = i + k, bIdx = a + len / 2;
        const tr = re[bIdx] * cr - im[bIdx] * ci;
        const ti = re[bIdx] * ci + im[bIdx] * cr;
        re[bIdx] = re[a] - tr; im[bIdx] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = nr;
      }}
    }}
  }}
}}

function buildMelFilterbank(sr: number, nFft: number, nMels = 24, fMin = 30, fMax = 16000): Float64Array[] {{
  const hzToMel = (f: number) => 2595 * Math.log10(1 + f / 700);
  const melToHz = (m: number) => 700 * (Math.pow(10, m / 2595) - 1);
  const mMin = hzToMel(fMin), mMax = hzToMel(Math.min(fMax, sr * 0.48));
  const bins = new Int32Array(nMels + 2);
  for (let i = 0; i < nMels + 2; i++) {{
    const hz = melToHz(mMin + ((mMax - mMin) * i) / (nMels + 1));
    bins[i] = Math.floor(((nFft + 1) * hz) / sr);
  }}
  const nBins = nFft / 2 + 1;
  const fb: Float64Array[] = [];
  for (let i = 0; i < nMels; i++) {{
    const row = new Float64Array(nBins);
    const a = bins[i], bIdx = bins[i + 1], c = bins[i + 2];
    if (bIdx > a) for (let k = a; k < bIdx && k < nBins; k++) row[k] = (k - a) / (bIdx - a);
    if (c > bIdx) for (let k = bIdx; k < c && k < nBins; k++) row[k] = (c - k) / (c - bIdx);
    fb.push(row);
  }}
  return fb;
}}

/**
 * Extract the 72-dim timbre + flux-periodicity vector matching docs/ml/rich.py:
 * 24 Mel log-power means + 24 Mel stds + 6 spectral stats + 18 flux autocorrelation lags.
 */
export function extractTimbreFeatures(x: Float32Array, sr: number): number[] | null {{
  if (x.length < sr * 20) return null;
  const maxSamples = Math.floor(sr * 24);
  const start = x.length > maxSamples ? Math.floor(x.length / 2 - maxSamples / 2) : 0;
  const len = Math.min(x.length, maxSamples);

  const N = 2048, HOP = 1024, nMels = 24;
  const nFrames = Math.floor((len - N) / HOP) + 1;
  if (nFrames < 85) return null;

  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const fb = buildMelFilterbank(sr, N, nMels);
  const nBins = N / 2 + 1;
  const freqs = new Float64Array(nBins);
  for (let k = 0; k < nBins; k++) freqs[k] = (k * sr) / N;

  const re = new Float64Array(N), im = new Float64Array(N), power = new Float64Array(nBins);
  const melFrames = new Float64Array(nFrames * nMels);
  const centroids = new Float64Array(nFrames);
  const rolloffs = new Float64Array(nFrames);
  const flatnesses = new Float64Array(nFrames);

  for (let f = 0; f < nFrames; f++) {{
    const off = start + f * HOP;
    for (let i = 0; i < N; i++) {{ re[i] = x[off + i] * win[i]; im[i] = 0; }}
    fftRadix2(re, im);

    let tot = 1e-12, cenSum = 0, logSum = 0;
    for (let k = 0; k < nBins; k++) {{
      const p = re[k] * re[k] + im[k] * im[k];
      power[k] = p;
      tot += p;
      cenSum += p * freqs[k];
      logSum += Math.log(p + 1e-12);
    }}
    centroids[f] = cenSum / tot;
    flatnesses[f] = Math.exp(logSum / nBins) / (tot / nBins);

    let cs = 0, roll = freqs[nBins - 1];
    const target = 0.85 * tot;
    for (let k = 0; k < nBins; k++) {{
      cs += power[k];
      if (cs >= target) {{ roll = freqs[k]; break; }}
    }}
    rolloffs[f] = roll;

    const base = f * nMels;
    for (let m = 0; m < nMels; m++) {{
      const row = fb[m];
      let sum = 0;
      for (let k = 0; k < nBins; k++) if (row[k] > 0) sum += power[k] * row[k];
      melFrames[base + m] = Math.log10(sum + 1e-10);
    }}
  }}

  const melMean = new Float64Array(nMels), melStd = new Float64Array(nMels);
  for (let m = 0; m < nMels; m++) {{
    let s = 0;
    for (let f = 0; f < nFrames; f++) s += melFrames[f * nMels + m];
    const mu = s / nFrames;
    melMean[m] = mu;
    let v = 0;
    for (let f = 0; f < nFrames; f++) {{ const d = melFrames[f * nMels + m] - mu; v += d * d; }}
    melStd[m] = Math.sqrt(v / nFrames);
  }}

  const fluxLen = nFrames - 1;
  const flux = new Float64Array(fluxLen);
  let fluxSum = 0;
  for (let f = 0; f < fluxLen; f++) {{
    let fl = 0;
    const cur = (f + 1) * nMels, prev = f * nMels;
    for (let m = 0; m < nMels; m++) {{
      const d = melFrames[cur + m] - melFrames[prev + m];
      if (d > 0) fl += d;
    }}
    flux[f] = fl;
    fluxSum += fl;
  }}
  const fluxMean = fluxSum / fluxLen;
  let fluxVar = 0;
  for (let f = 0; f < fluxLen; f++) {{ const d = flux[f] - fluxMean; fluxVar += d * d; }}
  const fluxStd = Math.sqrt(fluxVar / fluxLen);

  let ac0 = 1e-12;
  for (let f = 0; f < fluxLen; f++) {{ const d = flux[f] - fluxMean; ac0 += d * d; }}
  const lags: number[] = [];
  for (let lag = 8; lag < 80; lag += 4) {{
    let s = 0;
    for (let f = 0; f + lag < fluxLen; f++) s += (flux[f] - fluxMean) * (flux[f + lag] - fluxMean);
    lags.push(s / ac0);
  }}

  const meanOf = (a: Float64Array) => {{ let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / a.length; }};
  const cenMean = meanOf(centroids);
  let cenVar = 0;
  for (let i = 0; i < nFrames; i++) {{ const d = centroids[i] - cenMean; cenVar += d * d; }}

  return [
    ...Array.from(melMean),
    ...Array.from(melStd),
    cenMean / 1000,
    Math.sqrt(cenVar / nFrames) / 1000,
    meanOf(rolloffs) / 1000,
    meanOf(flatnesses),
    fluxMean,
    fluxStd,
    ...lags,
  ];
}}

/** Predict genre probabilities from an 85-dim (13 rhythm + 72 timbre) feature vector. */
export function predictGenreFromVector(vec: readonly number[]): GenrePrediction | null {{
  if (vec.length !== MU.length) return null;
  const xs = new Float64Array(vec.length);
  for (let i = 0; i < vec.length; i++) {{
    const z = (vec[i] - MU[i]) / SD[i];
    xs[i] = z > 5 ? 5 : z < -5 ? -5 : z;
  }}
  const logits = new Float64Array(CLASSES.length);
  let maxLogit = -Infinity;
  for (let c = 0; c < CLASSES.length; c++) {{
    const w = WEIGHTS[c];
    let s = BIAS[c];
    for (let i = 0; i < xs.length; i++) s += xs[i] * w[i];
    logits[c] = s;
    if (s > maxLogit) maxLogit = s;
  }}
  let expSum = 0;
  const probs = new Float64Array(CLASSES.length);
  for (let c = 0; c < CLASSES.length; c++) {{
    const e = Math.exp(logits[c] - maxLogit);
    probs[c] = e;
    expSum += e;
  }}
  const ranked = CLASSES.map((name, c) => ({{ name, prob: +(probs[c] / expSum).toFixed(3) }}))
    .sort((a, b) => b.prob - a.prob);

  const top = ranked[0];
  const label: GenreVerdictLabel = top.prob >= 0.65 ? 'sure' : top.prob >= 0.42 ? 'check' : 'not sure';
  if (top.prob < 0.32) return null;
  return {{
    name: top.name,
    confidence: +Math.min(0.85, top.prob).toFixed(2),
    source: 'audio',
    label,
    top3: ranked.slice(0, 3),
  }};
}}

/**
 * Full on-device ML genre prediction for Gate 31 (drop-in upgrade for analyseGenre in src/engine/genre.ts).
 */
export function analyseGenreML(
  x: Float32Array,
  sr: number,
  bpm: number,
  firstBeat: number,
  bpmConf = 0.7,
): GenrePrediction | null {{
  try {{
    const rf = genreFeatures(x, sr, bpm, firstBeat);
    if (!rf) return null;
    const timbre = extractTimbreFeatures(x, sr);
    if (!timbre) return null;
    const vec = [
      rf.bpm, rf.fourFloor, rf.backbeat, rf.kickPerBeat, rf.hatsPerBeat,
      rf.onsetsPerBeat, rf.low, rf.mid, rf.high, rf.sustainLow,
      Math.log2(rf.bpm / 100), Math.abs(Math.log2(rf.bpm / 128)), bpmConf,
      ...timbre,
    ];
    return predictGenreFromVector(vec);
  }} catch {{
    return null;
  }}
}}
'''
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(ts_code, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Train Gate 31's on-device genre model and export genre_model.ts.")
    src = parser.add_mutually_exclusive_group(required=True)
    src.add_argument("--features", type=Path, help="Path to Gate 31's fma-sample-features.json.")
    src.add_argument("--audio-dir", type=Path, help="Directory with one subfolder per genre containing MP3/WAV files.")
    parser.add_argument("--out", type=Path, default=Path("genre_model.ts"), help="Output TypeScript file path.")
    parser.add_argument("--all-classes", action="store_true", help="Train on all 10 FMA genres instead of 6 DJ families.")
    parser.add_argument("--C", type=float, default=0.25, help="Inverse L2 regularization strength (default: 0.25).")
    parser.add_argument("--balanced", action="store_true", help="Use inverse-frequency class weights.")
    args = parser.parse_args()

    if args.features:
        families = None if args.all_classes else DEFAULT_FAMILIES
        X, y, classes = load_from_fma_json(args.features, families)
        source_label = f"{args.features.name} ({len(y)} tracks, {len(classes)} classes)"
    else:
        X, y, classes = load_from_audio_dir(args.audio_dir)
        source_label = f"{args.audio_dir.name} ({len(y)} tracks, {len(classes)} classes)"

    print(f"Dataset: {source_label}")
    print("Class counts:", dict(collections.Counter(classes[i] for i in y)))

    metrics = evaluate_cv(X, y, classes, C=args.C, balanced=args.balanced)
    print(f"5-fold CV accuracy:          {metrics['accuracy']:.1%}")
    print(f"5-fold CV balanced accuracy: {metrics['balanced_accuracy']:.1%}")
    print(
        f"High-conf (>=0.65) accuracy: {metrics['sure_threshold_accuracy']:.1%} "
        f"({metrics['sure_threshold_coverage']:.1%} coverage)"
    )
    for cls, info in metrics["per_class"].items():
        print(f"  {cls:15s}: {info['correct']:2d}/{info['total']:2d} ({info['recall']:.1%})")

    full_model = fit_logreg(X, y, len(classes), C=args.C, balanced=args.balanced)
    export_typescript(args.out, classes, full_model, metrics, source_label)
    print(f"\nExported TypeScript model to: {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
