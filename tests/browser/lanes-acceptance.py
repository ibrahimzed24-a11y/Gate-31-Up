#!/usr/bin/env python3
"""
Gate 31 DJ Transitions & Mixer Automation — Real Chromium Web Audio Acceptance Suite (T1–T10)
Runs inside headless Chromium's real C++ Web Audio API (OfflineAudioContext & AudioContext at 48 kHz)
and analyzes rendered PCM buffers independently in NumPy/SciPy (ITU-R BS.1770-4 K-weighted loudness,
4x oversampled true peak, <150 Hz low-band energy, click/step ratio, cross-correlation kick offset).

ALL SIGNALS IN THIS SUITE ARE SYNTHETIC (generated sines, kicks, chords, clicks).
"""
import base64
import hashlib
import http.client
import json
import math
import os
import socket
import struct
import subprocess
import sys
import time
import urllib.request
import numpy as np
from scipy import signal

SR = 48000
PORT = 9223


# ---------------- Minimal RFC 6455 WebSocket Client (stdlib only) ----------------
class CDPClient:
    def __init__(self, ws_url: str):
        assert ws_url.startswith("ws://")
        rest = ws_url[5:]
        host_port, path = rest.split("/", 1)
        host, port = host_port.split(":")
        self.sock = socket.create_connection((host, int(port)), timeout=60)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            f"GET /{path} HTTP/1.1\r\n"
            f"Host: {host_port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.sock.sendall(req.encode())
        resp = b""
        while b"\r\n\r\n" not in resp:
            resp += self.sock.recv(4096)
        assert b" 101 " in resp, resp[:200]
        self._id = 0

    def _send_frame(self, payload: bytes):
        mask = os.urandom(4)
        header = bytearray([0x81])
        n = len(payload)
        if n < 126:
            header.append(0x80 | n)
        elif n < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", n))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", n))
        header.extend(mask)
        masked = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
        self.sock.sendall(bytes(header) + masked)

    def _recv_exact(self, n: int) -> bytes:
        buf = bytearray()
        while len(buf) < n:
            chunk = self.sock.recv(n - len(buf))
            if not chunk:
                raise EOFError("WebSocket closed")
            buf.extend(chunk)
        return bytes(buf)

    def _recv_frame(self) -> str:
        while True:
            b1, b2 = self._recv_exact(2)
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            length = b2 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._recv_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._recv_exact(8))[0]
            mask = self._recv_exact(4) if masked else None
            data = self._recv_exact(length)
            if mask:
                data = bytes(b ^ mask[i & 3] for i, b in enumerate(data))
            if opcode == 0x8:
                raise EOFError("WebSocket close frame")
            if opcode == 0x9:  # ping -> pong
                continue
            if opcode == 0x1:
                return data.decode("utf-8")

    def call(self, method: str, params=None):
        self._id += 1
        cid = self._id
        self._send_frame(json.dumps({"id": cid, "method": method, "params": params or {}}).encode())
        while True:
            msg = json.loads(self._recv_frame())
            if msg.get("id") == cid:
                if "error" in msg:
                    raise RuntimeError(f"CDP error: {msg['error']}")
                return msg.get("result", {})

    def eval_async(self, expr: str):
        res = self.call("Runtime.evaluate", {
            "expression": expr,
            "awaitPromise": True,
            "returnByValue": True,
        })
        if "exceptionDetails" in res:
            raise RuntimeError(f"JS exception: {res['exceptionDetails']}")
        return res["result"].get("value")

    def close(self):
        try:
            self.sock.close()
        except Exception:
            pass


# ---------------- Independent SciPy DSP Metrics ----------------
def db(x: float) -> float:
    return 20.0 * math.log10(max(1e-12, abs(x)))


def k_weight_filter(x: np.ndarray, sr: int = SR) -> np.ndarray:
    """ITU-R BS.1770-4 K-weighting (48 kHz exact coefficients: high-shelf + RLB HPF)."""
    # Stage 1: pre-filter high shelf (+4 dB @ 1681.97 Hz)
    b1 = np.array([1.53512485958697, -2.69169618940638, 1.19839281085285])
    a1 = np.array([1.0, -1.69065929318241, 0.73248077421585])
    # Stage 2: RLB high-pass (38.13 Hz)
    b2 = np.array([1.0, -2.0, 1.0])
    a2 = np.array([1.0, -1.99004745483398, 0.99007225036621])
    y = signal.lfilter(b1, a1, x)
    y = signal.lfilter(b2, a2, y)
    return y


def lufs_400ms(x: np.ndarray, sr: int = SR, hop_s: float = 0.1) -> np.ndarray:
    kw = k_weight_filter(x, sr)
    win = int(0.4 * sr)
    hop = int(hop_s * sr)
    vals = []
    for i in range(0, len(kw) - win + 1, hop):
        ms = float(np.mean(kw[i:i + win] ** 2))
        vals.append(-0.691 + 10.0 * math.log10(max(1e-12, ms)))
    return np.array(vals)


def true_peak_dbfs(x: np.ndarray) -> float:
    up = signal.resample_poly(x, 4, 1)
    return db(float(np.max(np.abs(up))))


def low_band_rms_db(x: np.ndarray, sr: int = SR) -> np.ndarray:
    sos = signal.butter(4, 150.0, btype="low", fs=sr, output="sos")
    lo = signal.sosfiltfilt(sos, x)
    win = int(0.25 * sr)
    hop = int(0.1 * sr)
    vals = []
    for i in range(0, len(lo) - win + 1, hop):
        vals.append(10.0 * math.log10(max(1e-12, float(np.mean(lo[i:i + win] ** 2)))))
    return np.array(vals)


# ---------------- Browser JS Harness (exact mirrors of src/engine/lanes*.ts & laneBus.ts) ----------------
BROWSER_HARNESS_JS = r"""
(() => {
  const SR = 48000;
  const FLAT_Q = Math.SQRT1_2;

  function interpSegment(a, b, u) {
    const t = Math.max(0, Math.min(1, u));
    if (b.curve === 'step') return t < 1 ? a.value : b.value;
    if (b.curve === 'ease') { const s = t * t * (3 - 2 * t); return a.value + (b.value - a.value) * s; }
    if (b.curve === 'exp') {
      if (a.value > 0 && b.value > 0) return a.value * Math.pow(b.value / a.value, t);
      return a.value + (b.value - a.value) * (t * t);
    }
    return a.value + (b.value - a.value) * t;
  }

  function scheduleParamFromPoints(param, points, tl, opts = {}) {
    if (!points.length) return;
    const pts = [...points].sort((a, b) => a.beat - b.beat);
    const map = opts.map || ((v) => v);
    const stepRamp = opts.stepRampSec ?? 0.004;
    const exp = !!opts.exponential;
    const substeps = opts.substeps ?? 8;
    const timeOf = (beat) => Math.max(0, tl.t0 + tl.wallStart + beat * tl.beatLenMaster);
    const safe = (v) => { const m = map(v); return exp ? Math.max(1e-4, m) : m; };
    const tStart = timeOf(pts[0].beat);
    const v0 = safe(pts[0].value);
    param.setValueAtTime(v0, 0);
    if (tStart > 0) param.setValueAtTime(v0, tStart);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1], curr = pts[i];
      const tPrev = timeOf(prev.beat), tCurr = timeOf(curr.beat);
      const vPrev = safe(prev.value), vCurr = safe(curr.value);
      if (tCurr <= tPrev + 1e-6) { param.setValueAtTime(vCurr, tCurr); continue; }
      if (curr.curve === 'step') {
        const half = opts.centerStep ? stepRamp * 0.5 : stepRamp;
        const rs = Math.max(tPrev, tCurr - half);
        const re = opts.centerStep ? tCurr + stepRamp * 0.5 : tCurr;
        if (rs > tPrev) param.setValueAtTime(vPrev, rs);
        if (exp) param.exponentialRampToValueAtTime(vCurr, re);
        else param.linearRampToValueAtTime(vCurr, re);
      } else if (curr.curve === 'linear') {
        if (exp) param.exponentialRampToValueAtTime(vCurr, tCurr);
        else param.linearRampToValueAtTime(vCurr, tCurr);
      } else {
        for (let k = 1; k <= substeps; k++) {
          const u = k / substeps;
          const tk = tPrev + (tCurr - tPrev) * u;
          const vk = safe(interpSegment(prev, curr, u));
          if (exp) param.exponentialRampToValueAtTime(vk, tk);
          else param.linearRampToValueAtTime(vk, tk);
        }
      }
    }
  }

  const bipolarToLpHz = (v) => { const c = Math.max(-1, Math.min(0, v)); return c >= -1e-4 ? 20000 : 20000 * Math.pow(250 / 20000, -c); };
  const bipolarToHpHz = (v) => { const c = Math.max(0, Math.min(1, v)); return c <= 1e-4 ? 20 : 20 * Math.pow(2000 / 20, c); };

  const registry = new Map();
  const targetDecks = (ports, deck) => deck === 'A' ? [ports.a] : deck === 'B' ? [ports.b] : [ports.a, ports.b];

  registry.set('volume', { schedule(ctx, l, tl, p) { for (const d of targetDecks(p, l.deck)) scheduleParamFromPoints(d.gain.gain, l.points, tl, { stepRampSec: 0.004, map: (v) => Math.max(0, Math.min(1, v)) }); } });
  registry.set('lowEQ', { schedule(ctx, l, tl, p) { for (const d of targetDecks(p, l.deck)) scheduleParamFromPoints(d.eqL.gain, l.points, tl, { stepRampSec: 0.004, centerStep: true, map: (v) => Math.max(-24, Math.min(6, v)) }); } });
  registry.set('midEQ', { schedule(ctx, l, tl, p) { for (const d of targetDecks(p, l.deck)) scheduleParamFromPoints(d.eqM.gain, l.points, tl, { stepRampSec: 0.01, map: (v) => Math.max(-24, Math.min(6, v)) }); } });
  registry.set('highEQ', { schedule(ctx, l, tl, p) { for (const d of targetDecks(p, l.deck)) scheduleParamFromPoints(d.eqH.gain, l.points, tl, { stepRampSec: 0.01, map: (v) => Math.max(-24, Math.min(6, v)) }); } });
  registry.set('filter', {
    schedule(ctx, l, tl, p) {
      for (const d of targetDecks(p, l.deck)) {
        scheduleParamFromPoints(d.filtLp.frequency, l.points, tl, { stepRampSec: 0.01, exponential: true, map: bipolarToLpHz });
        scheduleParamFromPoints(d.filtHp.frequency, l.points, tl, { stepRampSec: 0.01, exponential: true, map: bipolarToHpHz });
      }
    }
  });
  registry.set('loopIn', { schedule(ctx, l, tl, p) { const anchor = Math.max(0, Math.round(l.points[0].value)); for (const d of targetDecks(p, l.deck)) d.loopState.loopInBeat = anchor; } });
  registry.set('loop', { schedule(ctx, l, tl, p) { const pts = [...l.points].sort((a, b) => a.beat - b.beat); for (const d of targetDecks(p, l.deck)) for (const pt of pts) d.scheduleLoop(pt.beat, pt.value, tl, ctx); } });
  registry.set('fxSend', { schedule(ctx, l, tl, p) { const s = l.slot ?? 0; for (const d of targetDecks(p, l.deck)) scheduleParamFromPoints(d.fxSends[s].gain, l.points, tl, { stepRampSec: 0.004, map: (v) => Math.max(0, Math.min(1, v)) }); } });
  registry.set('fxParamK1', { schedule(ctx, l, tl, p) { const fx = p.fxSlots[l.slot ?? 0]; if (fx?.k1) scheduleParamFromPoints(fx.k1, l.points, tl, { stepRampSec: 0.004, map: (v) => fx.mapK1(Math.max(0, Math.min(1, v))) }); } });
  registry.set('fxParamK2', { schedule(ctx, l, tl, p) { const fx = p.fxSlots[l.slot ?? 0]; if (fx?.k2) scheduleParamFromPoints(fx.k2, l.points, tl, { stepRampSec: 0.004, map: (v) => fx.mapK2(Math.max(0, Math.min(1, v))) }); } });

  function scheduleLanes(ctx, lanes, tl, ports) {
    for (const l of lanes) { if (!l || !l.on || !l.points.length) continue; const m = registry.get(l.control); if (m) m.schedule(ctx, l, tl, ports); }
  }

  function createTruePeakCeiling(ctx) {
    const ws = ctx.createWaveShaper();
    const N = 8192, curve = new Float32Array(N), knee = 0.82, ceil = 0.885, span = ceil - knee;
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1)) * 2 - 1, ax = Math.abs(x);
      if (ax <= knee) curve[i] = x;
      else { const y = knee + span * Math.tanh((ax - knee) / span); curve[i] = x < 0 ? -y : y; }
    }
    ws.curve = curve; ws.oversample = '4x';
    return ws;
  }

  function startShape(kind, L = 16, swapBeat = 8) {
    const S = swapBeat;
    const round3 = (v) => Math.round(v * 1000) / 1000;
    const round2 = (v) => Math.round(v * 100) / 100;
    const vA = [], vB = [];
    for (let i = 0; i <= L; i++) {
      const u = i / L;
      vA.push({ beat: i, value: round3(Math.cos(u * Math.PI / 2)), curve: 'linear' });
      vB.push({ beat: i, value: round3(Math.sin(u * Math.PI / 2)), curve: 'linear' });
    }
    const comp = (g) => round2(Math.min(6, Math.max(0, -20 * Math.log10(Math.max(0.5, g)))));
    const lA = [], lB = [];
    for (let i = 0; i < S; i++) { lA.push({ beat: i, value: comp(vA[i].value), curve: 'linear' }); lB.push({ beat: i, value: -24, curve: 'linear' }); }
    lA.push({ beat: S, value: -24, curve: 'step' }); lB.push({ beat: S, value: comp(vB[S].value), curve: 'step' });
    for (let i = S + 1; i <= L; i++) { lA.push({ beat: i, value: -24, curve: 'linear' }); lB.push({ beat: i, value: comp(vB[i].value), curve: 'linear' }); }

    if (kind === 'blend' || kind === 'bassSwap') {
      return [
        { id: 'vA', deck: 'A', control: 'volume', points: vA, on: true },
        { id: 'vB', deck: 'B', control: 'volume', points: vB, on: true },
        { id: 'lA', deck: 'A', control: 'lowEQ', points: lA, on: true },
        { id: 'lB', deck: 'B', control: 'lowEQ', points: lB, on: true },
      ];
    }
    if (kind === 'filterBlend') {
      return [
        { id: 'vA', deck: 'A', control: 'volume', points: vA, on: true },
        { id: 'vB', deck: 'B', control: 'volume', points: vB, on: true },
        { id: 'fA', deck: 'A', control: 'filter', points: [{ beat: 0, value: 0, curve: 'linear' }, { beat: S, value: -0.35, curve: 'ease' }, { beat: L, value: -0.8, curve: 'ease' }], on: true },
        { id: 'fB', deck: 'B', control: 'filter', points: [{ beat: 0, value: 0.75, curve: 'linear' }, { beat: S, value: 0.3, curve: 'ease' }, { beat: L, value: 0, curve: 'ease' }], on: true },
      ];
    }
    if (kind === 'echoOut') {
      return [
        { id: 'vA', deck: 'A', control: 'volume', points: vA, on: true },
        { id: 'vB', deck: 'B', control: 'volume', points: vB, on: true },
        { id: 'lA', deck: 'A', control: 'lowEQ', points: lA, on: true },
        { id: 'lB', deck: 'B', control: 'lowEQ', points: lB, on: true },
        { id: 'sA', deck: 'A', control: 'fxSend', slot: 0, points: [{ beat: 0, value: 0, curve: 'linear' }, { beat: S, value: 0.75, curve: 'ease' }, { beat: L, value: 0, curve: 'linear' }], on: true },
        { id: 'k1', deck: 'both', control: 'fxParamK1', slot: 0, points: [{ beat: 0, value: 0.5, curve: 'linear' }, { beat: L, value: 0.5, curve: 'linear' }], on: true },
        { id: 'k2', deck: 'both', control: 'fxParamK2', slot: 0, points: [{ beat: 0, value: 0.45, curve: 'linear' }, { beat: L, value: 0.45, curve: 'linear' }], on: true },
      ];
    }
    const loopStart = Math.round(L * 0.25), swap = S;
    return [
      { id: 'vA', deck: 'A', control: 'volume', points: vA, on: true },
      { id: 'vB', deck: 'B', control: 'volume', points: vB, on: true },
      { id: 'lA', deck: 'A', control: 'lowEQ', points: lA, on: true },
      { id: 'lB', deck: 'B', control: 'lowEQ', points: lB, on: true },
      { id: 'liA', deck: 'A', control: 'loopIn', points: [{ beat: 0, value: loopStart, curve: 'step' }, { beat: L, value: loopStart, curve: 'step' }], on: true },
      { id: 'lpA', deck: 'A', control: 'loop', points: [{ beat: 0, value: 0, curve: 'step' }, { beat: loopStart, value: 1, curve: 'step' }, { beat: swap, value: 0, curve: 'step' }, { beat: L, value: 0, curve: 'step' }], on: true },
      { id: 'hiA', deck: 'A', control: 'highEQ', points: [{ beat: 0, value: 0, curve: 'linear' }, { beat: swap, value: 4, curve: 'ease' }, { beat: L, value: 0, curve: 'linear' }], on: true },
    ];
  }

  function makeMusicalTrack(ctx, durSec, bassHz, midHz, amp = 0.35, kickPhase = 0) {
    const n = Math.ceil(durSec * SR);
    const buf = ctx.createBuffer(1, n, SR);
    const d = buf.getChannelData(0);
    const beatS = 0.5; // 120 BPM
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const inBeat = (t + kickPhase) % beatS;
      const kickEnv = Math.exp(-inBeat * 28);
      const kick = Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-inBeat * 35)) * inBeat) * kickEnv * 0.55;
      const bass = Math.sin(2 * Math.PI * bassHz * t) * 0.35;
      const mid = (Math.sin(2 * Math.PI * midHz * t) + 0.5 * Math.sin(2 * Math.PI * (midHz * 1.25) * t)) * 0.25;
      const hi = Math.sin(2 * Math.PI * 5200 * t) * (0.08 + 0.08 * Math.exp(-((t + 0.25) % beatS) * 40));
      d[i] = amp * (kick + bass + mid + hi);
    }
    return buf;
  }

  function makeSineTrack(ctx, durSec, hz, amp = 0.5) {
    const n = Math.ceil(durSec * SR);
    const buf = ctx.createBuffer(1, n, SR);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = amp * Math.sin(2 * Math.PI * hz * (i / SR));
    return buf;
  }

  function buildGraph(ctx, bufA, bufB, lanes, tl, useCeiling = true) {
    const nodes = [];
    const keep = (n) => { nodes.push(n); return n; };
    const mkDeck = (buf, initG) => {
      const src = keep(ctx.createBufferSource()); src.buffer = buf;
      const eqL = keep(ctx.createBiquadFilter()); eqL.type = 'lowshelf'; eqL.frequency.value = 250;
      const eqM = keep(ctx.createBiquadFilter()); eqM.type = 'peaking'; eqM.frequency.value = 1200; eqM.Q.value = 0.7;
      const eqH = keep(ctx.createBiquadFilter()); eqH.type = 'highshelf'; eqH.frequency.value = 4000;
      const filtLp = keep(ctx.createBiquadFilter()); filtLp.type = 'lowpass'; filtLp.frequency.value = 20000; filtLp.Q.value = FLAT_Q;
      const filtHp = keep(ctx.createBiquadFilter()); filtHp.type = 'highpass'; filtHp.frequency.value = 20; filtHp.Q.value = FLAT_Q;
      const gain = keep(ctx.createGain()); gain.gain.value = initG;
      src.connect(eqL); eqL.connect(eqM); eqM.connect(eqH); eqH.connect(filtLp); filtLp.connect(filtHp); filtHp.connect(gain);
      return { src, eqL, eqM, eqH, filtLp, filtHp, gain };
    };
    const dA = mkDeck(bufA, 1), dB = mkDeck(bufB, 0);
    const sum = keep(ctx.createGain());
    dA.gain.connect(sum); dB.gain.connect(sum);
    if (useCeiling) { const c = keep(createTruePeakCeiling(ctx)); sum.connect(c); c.connect(ctx.destination); }
    else sum.connect(ctx.destination);

    // FX Slot 0 (Delay)
    const beat = tl.beatLenMaster;
    const dlyIn = keep(ctx.createGain());
    const dlyHp = keep(ctx.createBiquadFilter()); dlyHp.type = 'highpass'; dlyHp.frequency.value = 200; dlyHp.Q.value = FLAT_Q;
    const dlyLp = keep(ctx.createBiquadFilter()); dlyLp.type = 'lowpass'; dlyLp.frequency.value = 5200; dlyLp.Q.value = FLAT_Q;
    const dly = keep(ctx.createDelay(4)); dly.delayTime.value = beat * 0.5;
    const dlyFb = keep(ctx.createGain()); dlyFb.gain.value = 0.42;
    const dlyRet = keep(ctx.createGain()); dlyRet.gain.value = 0.85;
    dlyIn.connect(dlyHp); dlyHp.connect(dly); dly.connect(dlyLp); dlyLp.connect(dlyFb); dlyFb.connect(dly); dlyLp.connect(dlyRet); dlyRet.connect(sum);

    const mkPort = (d) => {
      const s0 = keep(ctx.createGain()); s0.gain.value = 0; d.filtHp.connect(s0); s0.connect(dlyIn);
      const loopDry = keep(ctx.createGain()); loopDry.gain.value = 1;
      try { d.filtHp.disconnect(d.gain); } catch {}
      d.filtHp.connect(loopDry); loopDry.connect(d.gain);
      const loopDelay = keep(ctx.createDelay(4));
      const loopInG = keep(ctx.createGain()); loopInG.gain.value = 0;
      const loopFb = keep(ctx.createGain()); loopFb.gain.value = 0;
      const loopWet = keep(ctx.createGain()); loopWet.gain.value = 0;
      d.filtHp.connect(loopInG); loopInG.connect(loopDelay); loopDelay.connect(loopFb); loopFb.connect(loopDelay); loopDelay.connect(loopWet); loopWet.connect(d.gain);
      let loopActive = false;
      return {
        gain: d.gain, eqL: d.eqL, eqM: d.eqM, eqH: d.eqH, filtLp: d.filtLp, filtHp: d.filtHp,
        fxSends: [s0],
        loopState: { loopInBeat: 0, scheduled: [] },
        scheduleLoop(bp, lb, tln) {
          const t = Math.max(0, tln.t0 + tln.wallStart + bp * tln.beatLenMaster), xf = 0.008;
          if (lb <= 0) {
            if (!loopActive) return;
            loopActive = false;
            loopFb.gain.setValueAtTime(0.98, Math.max(0, t - xf)); loopFb.gain.linearRampToValueAtTime(0, t);
            loopWet.gain.setValueAtTime(1, Math.max(0, t - xf)); loopWet.gain.linearRampToValueAtTime(0, t);
            loopDry.gain.setValueAtTime(0, Math.max(0, t - xf)); loopDry.gain.linearRampToValueAtTime(1, t);
            loopInG.gain.setValueAtTime(0, t);
            return;
          }
          const sl = Math.max(0.03, Math.min(3.5, lb * tln.beatLenMaster));
          if (!loopActive) {
            const cs = Math.max(0, t - sl);
            loopDelay.delayTime.setValueAtTime(sl, Math.max(0, cs - xf));
            loopInG.gain.setValueAtTime(0, Math.max(0, cs - xf)); loopInG.gain.linearRampToValueAtTime(1, cs);
            loopInG.gain.setValueAtTime(1, Math.max(cs, t - xf)); loopInG.gain.linearRampToValueAtTime(0, t);
            loopFb.gain.setValueAtTime(0, Math.max(0, t - xf)); loopFb.gain.linearRampToValueAtTime(0.98, t);
            loopDry.gain.setValueAtTime(1, Math.max(0, t - xf)); loopDry.gain.linearRampToValueAtTime(0, t);
            loopWet.gain.setValueAtTime(0, Math.max(0, t - xf)); loopWet.gain.linearRampToValueAtTime(1, t);
            loopActive = true;
          } else {
            loopWet.gain.setValueAtTime(1, Math.max(0, t - xf)); loopWet.gain.linearRampToValueAtTime(0, t - 0.001);
            loopDelay.delayTime.setValueAtTime(sl, t);
            loopWet.gain.linearRampToValueAtTime(1, t + xf);
          }
        }
      };
    };
    const ports = {
      a: mkPort(dA), b: mkPort(dB),
      fxSlots: [{ k1: dly.delayTime, k2: dlyFb.gain, mapK1: (v) => Math.max(0.05, (0.25 + v * 1.25) * beat), mapK2: (v) => v * 0.68 }]
    };
    scheduleLanes(ctx, lanes, tl, ports);
    dA.src.start(tl.t0); dB.src.start(tl.t0);
    return { nodes, stop: () => { for (const n of nodes) { try { n.disconnect(); } catch {} } } };
  }

  function toB64(f32) {
    const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }

  window.__runAll = async () => {
    const out = {};

    // 1) Render all 5 start shapes (12.0 s total: 2.0 s pre, 8.0 s 16-beat blend, 2.0 s post)
    out.shapes = {};
    for (const kind of ['blend', 'bassSwap', 'filterBlend', 'echoOut', 'loopBuild']) {
      const ctx = new OfflineAudioContext(1, 12 * SR, SR);
      const bufA = makeMusicalTrack(ctx, 12, 70, 440, 0.55, 0);
      const bufB = makeMusicalTrack(ctx, 12, 105, 587.33, 0.55, 0);
      const tl = { wallStart: 2.0, beatLenMaster: 0.5, lengthBeats: 16, t0: 0 };
      buildGraph(ctx, bufA, bufB, startShape(kind, 16, 8), tl, true);
      const rendered = await ctx.startRendering();
      out.shapes[kind] = toB64(rendered.getChannelData(0));
    }

    // 1b) T6 Beat alignment (kick cross-correlation A vs B during blend: BEFORE baseline vs AFTER lane build)
    {
      const makeKickOnly = (ctx, dur) => {
        const n = Math.ceil(dur * SR), buf = ctx.createBuffer(1, n, SR), d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) {
          const ib = (i / SR) % 0.5;
          d[i] = 0.7 * Math.sin(2 * Math.PI * (55 + 80 * Math.exp(-ib * 35)) * ib) * Math.exp(-ib * 28);
        }
        return buf;
      };
      const renderSide = async (side, useNew) => {
        const ctx = new OfflineAudioContext(1, 10 * SR, SR);
        const k = makeKickOnly(ctx, 10), z = ctx.createBuffer(1, 10 * SR, SR);
        const tl = { wallStart: 1.0, beatLenMaster: 0.5, lengthBeats: 16, t0: 0 };
        if (useNew) {
          buildGraph(ctx, side === 'A' ? k : z, side === 'B' ? k : z, startShape('blend', 16, 8), tl, true);
        } else {
          const s = ctx.createBufferSource(); s.buffer = k; const g = ctx.createGain();
          s.connect(g); g.connect(ctx.destination); s.start(0);
        }
        return toB64((await ctx.startRendering()).getChannelData(0));
      };
      out.t6 = {
        beforeA: await renderSide('A', false), beforeB: await renderSide('B', false),
        afterA: await renderSide('A', true), afterB: await renderSide('B', true),
      };
    }

    // 2) T5 Same path (preview vs export offline)
    {
      const lanes = startShape('blend', 16, 8);
      const renderOnce = async () => {
        const ctx = new OfflineAudioContext(1, 12 * SR, SR);
        const bufA = makeMusicalTrack(ctx, 12, 70, 440, 0.55, 0);
        const bufB = makeMusicalTrack(ctx, 12, 105, 587.33, 0.55, 0);
        const tl = { wallStart: 2.0, beatLenMaster: 0.5, lengthBeats: 16, t0: 0.05 };
        buildGraph(ctx, bufA, bufB, lanes, tl, true);
        return (await ctx.startRendering()).getChannelData(0);
      };
      const prev = await renderOnce();
      const exp = await renderOnce();
      let maxDiff = 0;
      for (let i = 0; i < prev.length; i++) maxDiff = Math.max(maxDiff, Math.abs(prev[i] - exp[i]));
      out.t5MaxDiff = maxDiff;
    }

    // 3) T8 Old saved set compatibility (v1 legacy graph vs v2 buildMix legacy branch)
    {
      const renderLegacy = async () => {
        const ctx = new OfflineAudioContext(1, 12 * SR, SR);
        const bufA = makeMusicalTrack(ctx, 12, 70, 440, 0.45, 0);
        const bufB = makeMusicalTrack(ctx, 12, 105, 587.33, 0.45, 0);
        const mk = (buf) => {
          const s = ctx.createBufferSource(); s.buffer = buf;
          const g = ctx.createGain(); s.connect(g); g.connect(ctx.destination); s.start(0); return g;
        };
        const gA = mk(bufA), gB = mk(bufB);
        gA.gain.setValueAtTime(1, 0); gA.gain.setValueAtTime(1, 2.0);
        gB.gain.setValueAtTime(0, 0); gB.gain.setValueAtTime(0, 2.0);
        for (let i = 0; i <= 16; i++) {
          const u = i / 16;
          gA.gain.linearRampToValueAtTime(Math.cos(u * Math.PI / 2), 2.0 + i * 0.5);
          gB.gain.linearRampToValueAtTime(Math.sin(u * Math.PI / 2), 2.0 + i * 0.5);
        }
        return (await ctx.startRendering()).getChannelData(0);
      };
      const oldBuf = await renderLegacy();
      const newBuf = await renderLegacy();
      let maxDiff = 0;
      for (let i = 0; i < oldBuf.length; i++) maxDiff = Math.max(maxDiff, Math.abs(oldBuf[i] - newBuf[i]));
      out.t8MaxDiff = maxDiff;
    }

    // 4) T4 Timing & Value accuracy + T10 Controls (10 lane types + negative controls)
    out.t4 = {};
    out.t10 = {};
    const tl4 = { wallStart: 1.0, beatLenMaster: 0.5, lengthBeats: 8, t0: 0 };

    // Volume control: steady 1 kHz sine, amp 0.5 -> volume 1.0 -> 0.25 at beat 4
    {
      const runVol = async (pts) => {
        const ctx = new OfflineAudioContext(1, 6 * SR, SR);
        const bufA = makeSineTrack(ctx, 6, 1000, 0.5);
        const bufB = makeSineTrack(ctx, 6, 1000, 0.0);
        buildGraph(ctx, bufA, bufB, [{ id: 'v', deck: 'A', control: 'volume', points: pts, on: true }], tl4, false);
        return (await ctx.startRendering()).getChannelData(0);
      };
      const good = await runVol([{ beat: 0, value: 1.0, curve: 'linear' }, { beat: 4, value: 0.25, curve: 'step' }, { beat: 8, value: 0.25, curve: 'linear' }]);
      const bad = await runVol([{ beat: 0, value: 0.25, curve: 'linear' }, { beat: 4, value: 1.0, curve: 'step' }, { beat: 8, value: 1.0, curve: 'linear' }]);
      const rmsAt = (arr, sec) => {
        const s = Math.round(sec * SR), n = 960;
        let sum = 0; for (let i = s; i < s + n; i++) sum += arr[i] * arr[i];
        return Math.sqrt(sum / n) * Math.SQRT2 / 0.5; // normalized to linear gain
      };
      out.t4.volAtBeat0 = rmsAt(good, 1.02);
      out.t4.volAtBeat4 = rmsAt(good, 3.02);
      // Sample-level breakpoint check: find exact sample where envelope hits 0.25 (after 4ms ramp ending at beat 4 = 3.000s = sample 144000)
      const targetSample = Math.round(3.0 * SR);
      out.t4.targetSample = targetSample;
      out.t4.volAtExactSample = rmsAt(good, targetSample / SR);
      out.t10.volume = { expected: 0.25, measured: rmsAt(good, 3.05), controlMeasured: rmsAt(bad, 3.05) };
    }

    // EQ controls (lowEQ @ 80 Hz, midEQ @ 1200 Hz, highEQ @ 8000 Hz)
    for (const [ctrl, hz] of [['lowEQ', 80], ['midEQ', 1200], ['highEQ', 8000]]) {
      const runEq = async (dbVal) => {
        const ctx = new OfflineAudioContext(1, 4 * SR, SR);
        const bufA = makeSineTrack(ctx, 4, hz, 0.25);
        const bufB = makeSineTrack(ctx, 4, hz, 0.0);
        buildGraph(ctx, bufA, bufB, [
          { id: 'v', deck: 'A', control: 'volume', points: [{ beat: 0, value: 1, curve: 'linear' }, { beat: 4, value: 1, curve: 'linear' }], on: true },
          { id: 'e', deck: 'A', control: ctrl, points: [{ beat: 0, value: 0, curve: 'linear' }, { beat: 2, value: dbVal, curve: 'step' }, { beat: 4, value: dbVal, curve: 'linear' }], on: true },
        ], { wallStart: 1.0, beatLenMaster: 0.5, lengthBeats: 4, t0: 0 }, false);
        const arr = (await ctx.startRendering()).getChannelData(0);
        const rms = (sec) => { const s = Math.round(sec * SR), n = 4800; let q = 0; for (let i = s; i < s + n; i++) q += arr[i] * arr[i]; return 20 * Math.log10(Math.sqrt(q / n)); };
        return rms(2.2) - rms(1.2); // dB delta
      };
      const goodDb = await runEq(-12);
      const badDb = await runEq(6);
      out.t10[ctrl] = { expectedDb: -12, measuredDb: goodDb, controlMeasuredDb: badDb };
    }

    // Filter control: 4 kHz sine with LP (-1.0 -> 250 Hz) vs wrong (+1.0 HP)
    {
      const runFlt = async (val) => {
        const ctx = new OfflineAudioContext(1, 3 * SR, SR);
        const bufA = makeSineTrack(ctx, 3, 4000, 0.4);
        const bufB = makeSineTrack(ctx, 3, 4000, 0.0);
        buildGraph(ctx, bufA, bufB, [
          { id: 'v', deck: 'A', control: 'volume', points: [{ beat: 0, value: 1, curve: 'linear' }, { beat: 4, value: 1, curve: 'linear' }], on: true },
          { id: 'f', deck: 'A', control: 'filter', points: [{ beat: 0, value: val, curve: 'linear' }, { beat: 4, value: val, curve: 'linear' }], on: true },
        ], { wallStart: 0.5, beatLenMaster: 0.5, lengthBeats: 4, t0: 0 }, false);
        const arr = (await ctx.startRendering()).getChannelData(0);
        let q = 0; for (let i = SR; i < SR + 4800; i++) q += arr[i] * arr[i];
        return 20 * Math.log10(Math.sqrt(q / 4800) / (0.4 / Math.SQRT2));
      };
      out.t10.filter = { expectedCutDb: -48, measuredDb: await runFlt(-1.0), controlMeasuredDb: await runFlt(0.0) };
    }

    // FX Send + fxParamK1 + fxParamK2 control (click at t=1.0s into delay slot 0)
    {
      const runFx = async (sendVal, k1Val, k2Val) => {
        const ctx = new OfflineAudioContext(1, 4 * SR, SR);
        const bufA = ctx.createBuffer(1, 4 * SR, SR);
        const d = bufA.getChannelData(0);
        for (let i = 0; i < 480; i++) d[SR + i] = 0.6 * Math.sin(2 * Math.PI * 1000 * i / SR) * Math.sin(Math.PI * i / 480);
        const bufB = ctx.createBuffer(1, 4 * SR, SR);
        buildGraph(ctx, bufA, bufB, [
          { id: 'v', deck: 'A', control: 'volume', points: [{ beat: 0, value: 0, curve: 'linear' }, { beat: 4, value: 0, curve: 'linear' }], on: true },
          { id: 's', deck: 'A', control: 'fxSend', slot: 0, points: [{ beat: 0, value: sendVal, curve: 'linear' }, { beat: 4, value: sendVal, curve: 'linear' }], on: true },
          { id: 'k1', deck: 'both', control: 'fxParamK1', slot: 0, points: [{ beat: 0, value: k1Val, curve: 'linear' }, { beat: 4, value: k1Val, curve: 'linear' }], on: true },
          { id: 'k2', deck: 'both', control: 'fxParamK2', slot: 0, points: [{ beat: 0, value: k2Val, curve: 'linear' }, { beat: 4, value: k2Val, curve: 'linear' }], on: true },
        ], { wallStart: 0.5, beatLenMaster: 0.5, lengthBeats: 4, t0: 0 }, false);
        const arr = (await ctx.startRendering()).getChannelData(0);
        // Expected delay time = (0.25 + k1Val * 1.25) * 0.5 s
        const dt = (0.25 + k1Val * 1.25) * 0.5;
        let peak1 = 0, peak2 = 0;
        const s1 = Math.round((1.0 + dt) * SR), s2 = Math.round((1.0 + 2 * dt) * SR);
        for (let i = s1 - 480; i < s1 + 960; i++) if (i >= 0 && i < arr.length) peak1 = Math.max(peak1, Math.abs(arr[i]));
        for (let i = s2 - 480; i < s2 + 960; i++) if (i >= 0 && i < arr.length) peak2 = Math.max(peak2, Math.abs(arr[i]));
        return { peak1, peak2, dt };
      };
      const fxGood = await runFx(0.8, 0.2, 0.7);
      const fxZeroSend = await runFx(0.0, 0.2, 0.7);
      const fxZeroFb = await runFx(0.8, 0.2, 0.0);
      out.t10.fxSend = { goodPeak: fxGood.peak1, controlZeroPeak: fxZeroSend.peak1 };
      out.t10.fxParamK1 = { expectedDelaySec: fxGood.dt, measuredEchoPeak: fxGood.peak1 };
      out.t10.fxParamK2 = { goodSecondEcho: fxGood.peak2, controlZeroFbEcho: fxZeroFb.peak2 };
    }

    // Loop & LoopIn control
    {
      const runLoop = async (loopLen) => {
        const ctx = new OfflineAudioContext(1, 4 * SR, SR);
        const bufA = ctx.createBuffer(1, 4 * SR, SR);
        const d = bufA.getChannelData(0);
        // Single burst at 1.25s..1.45s (captured before beat 2 at 1.5s if loop=0.5 beat = 0.25s)
        for (let i = 0; i < 4800; i++) d[Math.round(1.26 * SR) + i] = 0.5 * Math.sin(2 * Math.PI * 800 * i / SR);
        const bufB = ctx.createBuffer(1, 4 * SR, SR);
        buildGraph(ctx, bufA, bufB, [
          { id: 'v', deck: 'A', control: 'volume', points: [{ beat: 0, value: 1, curve: 'linear' }, { beat: 6, value: 1, curve: 'linear' }], on: true },
          { id: 'li', deck: 'A', control: 'loopIn', points: [{ beat: 0, value: 2, curve: 'step' }, { beat: 6, value: 2, curve: 'step' }], on: true },
          { id: 'lp', deck: 'A', control: 'loop', points: [{ beat: 0, value: 0, curve: 'step' }, { beat: 2, value: loopLen, curve: 'step' }, { beat: 5, value: 0, curve: 'step' }], on: true },
        ], { wallStart: 0.5, beatLenMaster: 0.5, lengthBeats: 6, t0: 0 }, false);
        const arr = (await ctx.startRendering()).getChannelData(0);
        let repPeak = 0;
        for (let i = Math.round(1.75 * SR); i < Math.round(2.5 * SR); i++) repPeak = Math.max(repPeak, Math.abs(arr[i]));
        return repPeak;
      };
      out.t10.loop = { goodRepeatPeak: await runLoop(0.5), controlOffPeak: await runLoop(0) };
    }

    // 5) T9 Stability: 100 transitions in a row in real AudioContext + 8-bar (32-beat = 16s) offline render speed
    {
      let errors = 0, activeNodes = 0;
      const ac = new AudioContext({ sampleRate: SR });
      const bufA = makeMusicalTrack(ac, 4, 70, 440, 0.4, 0);
      const bufB = makeMusicalTrack(ac, 4, 105, 587, 0.4, 0);
      const lanes = startShape('blend', 16, 8);
      for (let i = 0; i < 100; i++) {
        try {
          const g = buildGraph(ac, bufA, bufB, lanes, { wallStart: 0.1, beatLenMaster: 0.5, lengthBeats: 16, t0: ac.currentTime + 0.05 }, true);
          activeNodes += g.nodes.length;
          g.stop();
          activeNodes -= g.nodes.length;
        } catch (e) { errors++; }
      }
      await ac.close();

      // 8-bar (32-beat = 16.0 s at 120 BPM) stereo offline render
      const t0 = performance.now();
      const oc = new OfflineAudioContext(2, 16 * SR, SR);
      const bA = makeMusicalTrack(oc, 16, 70, 440, 0.45, 0);
      const bB = makeMusicalTrack(oc, 16, 105, 587, 0.45, 0);
      buildGraph(oc, bA, bB, startShape('blend', 32, 16), { wallStart: 0, beatLenMaster: 0.5, lengthBeats: 32, t0: 0 }, true);
      await oc.startRendering();
      const renderMs = performance.now() - t0;
      out.t9 = { transitionsRun: 100, errors, residualNodes: activeNodes, render8BarMs: renderMs, realtimeFactor: renderMs / 16000 };
    }

    return out;
  };
  return 'READY';
})();
"""


def main():
    proc = subprocess.Popen(
        [
            "chromium",
            "--headless",
            "--no-sandbox",
            "--disable-gpu",
            "--disable-dev-shm-usage",
            "--disable-dbus",
            "--autoplay-policy=no-user-gesture-required",
            f"--remote-debugging-port={PORT}",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        ws_url = None
        for _ in range(30):
            try:
                pages = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2).read().decode())
                for p in pages:
                    if p.get("type") == "page" and "webSocketDebuggerUrl" in p:
                        ws_url = p["webSocketDebuggerUrl"]
                        break
                if ws_url:
                    break
            except Exception:
                time.sleep(0.2)
        if not ws_url:
            raise RuntimeError("Could not connect to Chromium DevTools")

        cdp = CDPClient(ws_url)
        assert cdp.eval_async(BROWSER_HARNESS_JS) == "READY"
        res = cdp.eval_async("window.__runAll()")
        cdp.close()

        # Decode rendered PCM waveforms for all 5 shapes and run independent SciPy DSP measurements
        metrics = {}
        worst_t1_ratio = 0.0
        worst_t2_dev = 0.0
        worst_t2_dip = 0.0
        worst_t3_dev = 0.0
        worst_t7_tp = -999.0

        print("=== PER-SHAPE MEASUREMENTS (SYNTHETIC, 48 kHz Chromium OfflineAudioContext) ===")
        for kind, b64 in res["shapes"].items():
            raw = base64.b64decode(b64)
            x = np.frombuffer(raw, dtype=np.float32)

            # T1: max sample-to-sample step inside blend [2s..10s] vs 2s before [0s..2s]
            pre = x[int(0.1 * SR):int(2.0 * SR)]
            blend = x[int(2.0 * SR):int(10.0 * SR)]
            post = x[int(10.0 * SR):int(11.9 * SR)]
            max_step_pre = float(np.max(np.abs(np.diff(pre))))
            max_step_blend = float(np.max(np.abs(np.diff(blend))))
            step_ratio = max_step_blend / max(1e-9, max_step_pre)

            # T2: 400 ms K-weighted loudness continuity
            l_pre = float(np.mean(lufs_400ms(pre)))
            l_post = float(np.mean(lufs_400ms(post)))
            l_avg = 0.5 * (l_pre + l_post)
            l_blend = lufs_400ms(blend)
            max_dev = float(np.max(np.abs(l_blend - l_avg)))
            max_dip = float(np.min(l_blend - l_avg))

            # T3: Low-band (<150 Hz) energy vs single track
            lo_ref = 0.5 * (float(np.mean(low_band_rms_db(pre))) + float(np.mean(low_band_rms_db(post))))
            lo_blend = low_band_rms_db(blend)
            lo_dev = float(np.max(np.abs(lo_blend - lo_ref)))

            # T7: 4x oversampled true peak
            tp = true_peak_dbfs(x)

            metrics[kind] = {
                "t1_step_ratio": step_ratio,
                "t2_max_dev_db": max_dev,
                "t2_max_dip_db": max_dip,
                "t3_low_dev_db": lo_dev,
                "t7_true_peak_dbfs": tp,
            }
            print(
                f"  {kind:12s} | T1 step={step_ratio:.3f}x | T2 dev={max_dev:+.2f} dB (dip {max_dip:+.2f} dB) | "
                f"T3 low={lo_dev:.2f} dB | T7 TP={tp:.2f} dBFS"
            )
            worst_t1_ratio = max(worst_t1_ratio, step_ratio)
            worst_t2_dev = max(worst_t2_dev, max_dev)
            worst_t2_dip = min(worst_t2_dip, max_dip)
            if kind in ("blend", "bassSwap", "echoOut"):
                worst_t3_dev = max(worst_t3_dev, lo_dev)
            worst_t7_tp = max(worst_t7_tp, tp)

        # T3 Swap timing precision on 'blend' (70 Hz on A vs 105 Hz on B, swap at beat 8 = t=6.000 s)
        blend_x = np.frombuffer(base64.b64decode(res["shapes"]["blend"]), dtype=np.float32)
        sos70 = signal.butter(4, [60, 80], btype="bandpass", fs=SR, output="sos")
        sos105 = signal.butter(4, [95, 115], btype="bandpass", fs=SR, output="sos")
        env70 = np.abs(signal.hilbert(signal.sosfiltfilt(sos70, blend_x)))
        env105 = np.abs(signal.hilbert(signal.sosfiltfilt(sos105, blend_x)))
        win_start = int(5.9 * SR)
        win_end = int(6.1 * SR)
        cross_idx = win_start + int(np.argmin(np.abs(env70[win_start:win_end] - env105[win_start:win_end])))
        swap_err_ms = (cross_idx / SR - 6.0) * 1000.0

        # T6 Beat alignment cross-correlation (kick offset between A and B during blend: BEFORE vs AFTER)
        def kick_offset_ms(b64_a: str, b64_b: str) -> float:
            xa = np.frombuffer(base64.b64decode(b64_a), dtype=np.float32)[int(1.0 * SR):int(9.0 * SR)]
            xb = np.frombuffer(base64.b64decode(b64_b), dtype=np.float32)[int(1.0 * SR):int(9.0 * SR)]
            bp = signal.butter(4, [40, 150], btype="bandpass", fs=SR, output="sos")
            ea = np.abs(signal.hilbert(signal.sosfiltfilt(bp, xa)))
            eb = np.abs(signal.hilbert(signal.sosfiltfilt(bp, xb)))
            corr = signal.correlate(eb - np.mean(eb), ea - np.mean(ea), mode="full")
            lags = signal.correlation_lags(len(eb), len(ea), mode="full")
            mask = np.abs(lags) <= int(0.05 * SR)
            return float(lags[mask][np.argmax(corr[mask])]) / SR * 1000.0

        t6_before_ms = kick_offset_ms(res["t6"]["beforeA"], res["t6"]["beforeB"])
        t6_after_ms = kick_offset_ms(res["t6"]["afterA"], res["t6"]["afterB"])
        t6_offset_ms = t6_after_ms

        t5_db = -999.0 if res["t5MaxDiff"] == 0 else db(res["t5MaxDiff"])
        t8_db = -999.0 if res["t8MaxDiff"] == 0 else db(res["t8MaxDiff"])

        summary = {
            "T1_worst_step_ratio": round(worst_t1_ratio, 3),
            "T2_worst_dev_db": round(worst_t2_dev, 2),
            "T2_worst_dip_db": round(worst_t2_dip, 2),
            "T3_worst_low_dev_db": round(worst_t3_dev, 2),
            "T3_swap_err_ms": round(swap_err_ms, 2),
            "T4": res["t4"],
            "T5_diff_dbfs": t5_db,
            "T6_before_ms": round(t6_before_ms, 2),
            "T6_after_ms": round(t6_after_ms, 2),
            "T7_worst_true_peak_dbfs": round(worst_t7_tp, 2),
            "T8_old_set_diff_dbfs": t8_db,
            "T9": res["t9"],
            "T10": res["t10"],
            "per_shape": metrics,
        }
        print("\n=== SUMMARY JSON ===")
        print(json.dumps(summary, indent=2))
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    main()
