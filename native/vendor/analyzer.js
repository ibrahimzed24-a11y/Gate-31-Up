"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/engine/core/analyzefile.ts
var analyzefile_exports = {};
__export(analyzefile_exports, {
  analyzeFile: () => analyzeFile,
  buildAnalysisObject: () => buildAnalysisObject,
  generateAnalysisReport: () => generateAnalysisReport
});
module.exports = __toCommonJS(analyzefile_exports);

// src/analysis/beattrust.ts
var BEAT_TRUST = 0.25;
function trustedSpans(beats, minBeats = 16, win = 8, thr = BEAT_TRUST) {
  const n = beats.length, ok = new Array(n).fill(false);
  for (let i2 = 0; i2 < n; i2++) {
    const a = Math.max(0, i2 - (win >> 1)), b = Math.min(n, a + win), s = beats.slice(a, b).map((x) => x.confidence).sort((p, q) => p - q);
    ok[i2] = s[s.length >> 1] >= thr;
  }
  const out = [];
  let i = 0;
  while (i < n) {
    if (!ok[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && ok[j + 1]) j++;
    if (j - i + 1 >= minBeats) out.push({ from: beats[i].time_seconds, to: beats[j].time_seconds });
    i = j + 1;
  }
  return out;
}

// src/analysis/combpulse.ts
var FRAME_CENTRE_S = 512 / 2 / 22050;
var PULSE_BAND = [100, 300];
var PULSE_RATIO = 1.5;
var PULSE_BEATS = 16;
var HALF_RATIO = 1.3;
var LEVEL_FLOOR = 0.3;
var HIT_LEVEL = 0.3;
var MIN_HIT_SHARE = 0.6;
var PHASES = 24;
function comb(e, t0, P, nb) {
  const sc = [], hitsAt = [];
  for (let k = 0; k < PHASES; k++) {
    let s = 0, h = 0;
    for (let j = 0; j < nb; j++) {
      const c = Math.round((t0 + (k / PHASES + j) * P) * e.rate) - 2;
      let m = 0;
      for (let i = Math.max(0, c); i < Math.min(e.env.length, c + 5); i++) if (e.env[i] > m) m = e.env[i];
      s += m;
      if (m >= HIT_LEVEL) h++;
    }
    sc.push(s / nb);
    hitsAt.push(h / nb);
  }
  let bi = 0;
  for (let k = 1; k < PHASES; k++) if (sc[k] > sc[bi]) bi = k;
  const md = [...sc].sort((a, b) => a - b)[PHASES >> 1];
  return sc[bi] >= LEVEL_FLOOR && hitsAt[bi] >= MIN_HIT_SHARE ? sc[bi] / (md + 1e-9) : 0;
}
function pulseRatio(e, t0, P, nb = PULSE_BEATS) {
  let best = 0;
  for (const s of [0.97, 0.98, 0.99, 1, 1.01, 1.02, 1.03]) best = Math.max(best, comb(e, t0, P * s, nb));
  return best;
}
function pulseEnvelope(x, sr) {
  const k = kickEnvelope(x, sr, PULSE_BAND[0], PULSE_BAND[1]);
  const p = Array.from(k.env).sort((a, b) => a - b)[Math.floor(k.env.length * 0.95)] || 1;
  return { env: k.env.map((v) => v / p), rate: k.rate };
}
function pulseWindows(e, durationSec, P, mult = 1, thr = PULSE_RATIO, nb = PULSE_BEATS) {
  const P2 = P * mult, out = [];
  for (let t0 = 0; t0 + nb * P2 * 1.05 < durationSec; t0 += 4 * P2) out.push({ t0, ok: pulseRatio(e, t0, P2, nb) > thr && pulseRatio(e, t0, P2, nb / 2) > HALF_RATIO && pulseRatio(e, t0 + nb / 2 * P2, P2, nb / 2) > HALF_RATIO });
  return out;
}
var ALIGN_MS = 12;
var med = (v) => {
  const s = v.filter((n) => !Number.isNaN(n)).sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : NaN;
};
function trustedPeriod(beats, thr = 0.25) {
  const t = beats.filter((b) => b.confidence >= thr);
  const d = [];
  for (let i = 1; i < t.length; i++) {
    const g = t[i].time_seconds - t[i - 1].time_seconds;
    if (g > 0.3 && g < 0.8) d.push(g);
  }
  return d.length >= 16 ? med(d) : NaN;
}
function pulseAlignedSpans(x, sr, beats, minSeconds = 8) {
  const P = trustedPeriod(beats);
  if (Number.isNaN(P)) return [];
  const e = pulseEnvelope(x, sr);
  if (!e.env.length) return [];
  const st = kickAtBeats(e, beats), len = PULSE_BEATS * P, out = [];
  for (const w of pulseWindows(e, x.length / sr, P)) {
    if (!w.ok) continue;
    const o = [];
    beats.forEach((b, k) => {
      if (b.confidence >= 0.25 && b.time_seconds >= w.t0 && b.time_seconds < w.t0 + len) o.push(st[k].offsetMs);
    });
    if (o.length < 8 || !(Math.abs(med(o)) <= ALIGN_MS)) continue;
    const last = out[out.length - 1];
    if (last && w.t0 <= last.to) last.to = w.t0 + len;
    else out.push({ from: w.t0, to: w.t0 + len });
  }
  const hit = (tm) => {
    const c = Math.round(tm * e.rate);
    let m = 0;
    for (let i = Math.max(0, c - 4); i <= Math.min(e.env.length - 1, c + 4); i++) if (e.env[i] > m) m = e.env[i];
    return m >= HIT_LEVEL;
  };
  const trimmed = [];
  for (const s of out) {
    const inside = beats.filter((b) => b.time_seconds >= s.from && b.time_seconds <= s.to && hit(b.time_seconds));
    if (inside.length >= 2) trimmed.push({ from: inside[0].time_seconds, to: inside[inside.length - 1].time_seconds });
  }
  return trimmed.filter((s) => s.to - s.from >= minSeconds);
}
function pulseFit(e, t0, P, nb = PULSE_BEATS) {
  let best = null;
  for (const s of [0.97, 0.98, 0.99, 1, 1.01, 1.02, 1.03]) for (let k = 0; k < PHASES; k++) {
    let sum = 0;
    for (let j = 0; j < nb; j++) {
      const c = Math.round((t0 + (k / PHASES + j) * P * s) * e.rate) - 2;
      let m = 0;
      for (let i = Math.max(0, c); i < Math.min(e.env.length, c + 5); i++) if (e.env[i] > m) m = e.env[i];
      sum += m;
    }
    const r = sum / nb;
    if (!best || r > best.ratio) best = { ratio: r, per: P * s, k };
  }
  if (!best) return null;
  const per = best.per, g0 = t0 + best.k / PHASES * per, offs = [];
  for (let j = 0; j < nb; j++) {
    const c = (g0 + j * per) * e.rate, a = Math.max(0, Math.round(c) - 4), z = Math.min(e.env.length - 1, Math.round(c) + 4);
    let k = a;
    for (let i = a; i <= z; i++) if (e.env[i] > e.env[k]) k = i;
    offs.push((k - c) / e.rate * 1e3);
  }
  const md = med(offs), mad = med(offs.map((v) => Math.abs(v - md)));
  return { ratio: best.ratio, period: per, first: g0 + md / 1e3 + FRAME_CENTRE_S - KICK_DELAY_MS / 1e3, madMs: mad };
}
var RUN_TOL_MS = 12;
function pulseRuns(e, durationSec, P, minWindows = 3) {
  const len = PULSE_BEATS * P, runs = [];
  let cur2 = null;
  const close = () => {
    if (cur2 && cur2.fits.length >= minWindows) {
      const m = cur2.fits;
      const per = med(m.map((v) => v.f.period));
      const first = m[0].f.first;
      runs.push({ from: m[0].t0, to: m[m.length - 1].t0 + len, period: per, first, windows: m.length, fits: m });
    }
    cur2 = null;
  };
  for (const w of pulseWindows(e, durationSec, P)) {
    const f = w.ok ? pulseFit(e, w.t0, P) : null;
    if (!f) {
      close();
      continue;
    }
    if (cur2) {
      const p = cur2.fits[cur2.fits.length - 1].f, ph = (f.first - p.first) / p.period, d = (ph - Math.round(ph)) * p.period * 1e3;
      if (Math.abs(d) <= RUN_TOL_MS && Math.abs(f.period / p.period - 1) < 0.015) cur2.fits.push({ t0: w.t0, f });
      else {
        close();
        cur2 = { fits: [{ t0: w.t0, f }] };
      }
    } else cur2 = { fits: [{ t0: w.t0, f }] };
  }
  close();
  return runs;
}
function repairBeats(beats, runs, trusted, len) {
  let replaced = 0;
  const out = beats.map((b) => {
    if (b.confidence >= 0.25 && trusted.some((s) => b.time_seconds >= s.from - 0.01 && b.time_seconds <= s.to + 0.01)) return b;
    const r = runs.find((q) => b.time_seconds >= q.from && b.time_seconds < q.to);
    if (!r) return b;
    let w = r.fits[0], bd = Infinity;
    for (const v of r.fits) {
      const d = Math.abs(v.t0 + len / 2 - b.time_seconds);
      if (d < bd) {
        bd = d;
        w = v;
      }
    }
    const k = Math.round((b.time_seconds - w.f.first) / w.f.period), ideal = w.f.first + k * w.f.period;
    if (Math.abs(ideal - b.time_seconds) > 0.35 * w.f.period) return b;
    replaced++;
    return { ...b, time_seconds: Math.round(ideal * 1e3) / 1e3, confidence: Math.max(b.confidence, 0.5) };
  });
  return { beats: out, replaced };
}
var REPAIR_MIN_WINDOWS = 40;
var REPAIR_MIN_AGREE = 0.95;
var REPAIR_AGREE_MS = 15;
function repairIfSafe(x, sr, beats) {
  const none2 = (reason, windows = 0, agree2 = 0) => ({ beats, info: { status: "rejected", reason, windows, agree: agree2, replaced: 0 } });
  const P = trustedPeriod(beats);
  if (Number.isNaN(P)) return none2("too few trusted beats to learn the tempo");
  const e = pulseEnvelope(x, sr);
  if (!e.env.length) return none2("no usable audio");
  const dur = x.length / sr, len = PULSE_BEATS * P, tr = trustedSpans(beats);
  let n = 0, ok = 0;
  for (const w of pulseWindows(e, dur, P)) {
    if (!w.ok || !tr.some((s) => s.from <= w.t0 && s.to >= w.t0 + len)) continue;
    const f = pulseFit(e, w.t0, P);
    if (!f) continue;
    const near = beats.filter((q) => q.confidence >= 0.25 && q.time_seconds >= w.t0 && q.time_seconds < w.t0 + len);
    if (near.length < 8) continue;
    const d = med(near.map((q) => {
      const ph = (q.time_seconds - f.first) / f.period;
      return (ph - Math.round(ph)) * f.period * 1e3;
    }));
    n++;
    if (Math.abs(d) <= REPAIR_AGREE_MS) ok++;
  }
  const agree = n ? ok / n : 0;
  if (n < REPAIR_MIN_WINDOWS) return none2(`only ${n} trusted windows to check against (need ${REPAIR_MIN_WINDOWS})`, n, agree);
  if (agree < REPAIR_MIN_AGREE) return none2(`the pulse grid agrees with the trusted beats in only ${Math.round(agree * 100)}% of windows (need ${REPAIR_MIN_AGREE * 100}%)`, n, agree);
  const r = repairBeats(beats, pulseRuns(e, dur, P), tr, len);
  return { beats: r.beats, info: { status: "applied", reason: "the pulse grid agrees with the trusted beats", windows: n, agree, replaced: r.replaced } };
}

// src/analysis/drumlock.ts
var RATE = 22050;
var N = 512;
var HOP = 128;
var LO = 40;
var HI = 150;
var KICK_DELAY_MS = -2.2;
function kickEnvelope(x, sr, lo = LO, hi = HI) {
  const f = Math.max(1, Math.round(sr / RATE)), m = Math.floor(x.length / f), y = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    let s = 0;
    for (let k = 0; k < f; k++) s += x[i * f + k];
    y[i] = s / f;
  }
  const rate = sr / f, n = Math.floor((m - N) / HOP);
  if (n <= 1) return { env: new Float32Array(0), rate: rate / HOP };
  const k0 = Math.ceil(lo * N / rate), k1 = Math.floor(hi * N / rate), nb = k1 - k0 + 1;
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const cs = new Float32Array(nb * N), sn = new Float32Array(nb * N);
  for (let b = 0; b < nb; b++) for (let i = 0; i < N; i++) {
    const a = 2 * Math.PI * (k0 + b) * i / N;
    cs[b * N + i] = Math.cos(a) * win[i];
    sn[b * N + i] = Math.sin(a) * win[i];
  }
  const env = new Float32Array(n), prev = new Float32Array(nb);
  for (let j = 0; j < n; j++) {
    const o = j * HOP;
    let flux = 0;
    for (let b = 0; b < nb; b++) {
      let re = 0, im = 0;
      const q = b * N;
      for (let i = 0; i < N; i++) {
        const v = y[o + i];
        re += v * cs[q + i];
        im -= v * sn[q + i];
      }
      const mag = Math.log1p(30 * Math.sqrt(re * re + im * im));
      if (j > 0 && mag > prev[b]) flux += mag - prev[b];
      prev[b] = mag;
    }
    env[j] = flux;
  }
  return { env, rate: rate / HOP };
}
function kickAtBeats(kick, beats) {
  const { env, rate } = kick, centre = N / 2 / RATE;
  const at = (t) => Math.round((t - centre) * rate);
  return beats.map((b) => {
    const a = Math.max(0, at(b.time_seconds - 0.05)), e = Math.min(env.length - 1, at(b.time_seconds + 0.05));
    if (e - a < 2) return { offsetMs: NaN, strength: 0 };
    let k = a;
    for (let i = a; i <= e; i++) if (env[i] > env[k]) k = i;
    const c = at(b.time_seconds), lo = Math.max(0, c - 300), hi = Math.min(env.length, c + 300), loc = Array.from(env.subarray(lo, hi)).sort((p, q) => p - q), med2 = loc[loc.length >> 1] || 1e-6;
    return { offsetMs: (k / rate + centre - b.time_seconds) * 1e3 - KICK_DELAY_MS, strength: env[k] / med2 };
  });
}
var median = (v) => {
  const s = v.filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : NaN;
};
function kickLockedSpans(beats, st, block = 16) {
  const n = beats.length, lock = new Array(n).fill(false), hit = st.map((s) => Math.abs(s.offsetMs) <= 15 && s.strength >= 3);
  for (let j = 0; j + block <= n; j += 4) {
    const o = st.slice(j, j + block).map((s2) => s2.offsetMs), s = st.slice(j, j + block).map((x) => x.strength), md = median(o), mad = median(o.map((v) => Math.abs(v - md)));
    if (hit.slice(j, j + block).filter(Boolean).length >= block - 4 && Math.abs(md) <= 10 && mad <= 8 && median(s) >= 3) for (let k = j; k < j + block; k++) lock[k] = true;
  }
  for (let k = 1; k < n - 1; k++) if (!lock[k] && lock[k - 1] && lock[k + 1]) lock[k] = true;
  const out = [];
  let i = 0;
  while (i < n) {
    if (!lock[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && lock[j + 1]) j++;
    let a = i, e = j;
    while (a < e && !hit[a]) a++;
    while (e > a && !hit[e]) e--;
    if (e > a) out.push({ from: beats[a].time_seconds, to: beats[e].time_seconds });
    i = j + 1;
  }
  return out;
}
function intersectSpans(a, b) {
  const out = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    const f = Math.max(a[i].from, b[j].from), t = Math.min(a[i].to, b[j].to);
    if (t > f) out.push({ from: f, to: t });
    if (a[i].to < b[j].to) i++;
    else j++;
  }
  return out;
}
function unionSpans(a, b) {
  const all = [...a, ...b].sort((p, q) => p.from - q.from), out = [];
  for (const s of all) {
    const l = out[out.length - 1];
    if (l && s.from <= l.to) l.to = Math.max(l.to, s.to);
    else out.push({ ...s });
  }
  return out;
}
function drumBackedSpans(x, sr, beats, minSeconds = 8) {
  if (beats.length < 32) return [];
  const kick = kickEnvelope(x, sr);
  if (!kick.env.length) return [];
  const locked = kickLockedSpans(beats, kickAtBeats(kick, beats)), pulse = pulseAlignedSpans(x, sr, beats, minSeconds);
  return intersectSpans(trustedSpans(beats), unionSpans(locked, pulse)).filter((s) => s.to - s.from >= minSeconds);
}

// src/engine/beatgrid.ts
var GRID_VERSION = "beatgrid-v6";
var SR = 22050;
var N2 = 1024;
var HOP2 = 256;
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = re[i];
      re[i] = re[j];
      re[j] = a;
      const b = im[i];
      im[i] = im[j];
      im[j] = b;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}
function resample(x, from) {
  const r = from / SR, n = Math.floor(x.length / r), o = new Float32Array(n), w = Math.max(1, Math.round(r));
  for (let i = 0; i < n; i++) {
    const s = Math.floor(i * r);
    let a = 0, c = 0;
    for (let k = 0; k < w && s + k < x.length; k++) {
      a += x[s + k];
      c++;
    }
    o[i] = c ? a / c : 0;
  }
  return o;
}
var aux = { mid: new Float32Array(0), lowLvl: new Float32Array(0), full: new Float32Array(0) };
function onsetStrengthWithAux(x) {
  const frames = Math.max(0, Math.floor((x.length - N2) / HOP2)), full = new Float32Array(frames), low = new Float32Array(frames), mid = new Float32Array(frames), lowLvl = new Float32Array(frames);
  const win = new Float64Array(N2);
  for (let i = 0; i < N2; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N2);
  const re = new Float64Array(N2), im = new Float64Array(N2), prev = new Float64Array(N2 / 2);
  const lo = 2, hi = 180, kickHi = 10;
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N2; i++) {
      re[i] = x[f * HOP2 + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0, kf = 0, mf = 0, ll = 0;
    for (let k = lo; k < hi; k++) {
      const m = Math.log(1 + 100 * Math.hypot(re[k], im[k]) / N2 * 8);
      const d = m - prev[k];
      if (d > 0) {
        flux += d;
        if (k < kickHi) kf += d;
        if (k >= 28) mf += d;
      }
      if (k < 8) ll += m;
      prev[k] = m;
    }
    full[f] = flux;
    low[f] = kf;
    mid[f] = mf;
    lowLvl[f] = ll / 6;
  }
  const z = (a) => {
    let mean = 0;
    for (const v of a) mean += v;
    mean /= a.length || 1;
    let sd = 0;
    for (const v of a) sd += (v - mean) ** 2;
    sd = Math.sqrt(sd / (a.length || 1)) || 1;
    for (let i = 0; i < a.length; i++) a[i] = (a[i] - mean) / sd;
  };
  aux.mid = mid;
  aux.lowLvl = lowLvl;
  aux.full = full.slice();
  z(full);
  z(low);
  const env = new Float32Array(frames);
  for (let i = 0; i < frames; i++) env[i] = Math.max(0, full[i] + 1.5 * low[i]);
  let m2 = 0;
  for (const v of env) m2 += v;
  m2 /= env.length || 1;
  let sd2 = 0;
  for (const v of env) sd2 += (v - m2) ** 2;
  sd2 = Math.sqrt(sd2 / (env.length || 1)) || 1;
  for (let i = 0; i < env.length; i++) env[i] = Math.max(0, (env[i] - m2) / sd2);
  return { env, mid, lowLvl, full: aux.full };
}
var FPS = SR / HOP2;
var ONSET_LAG = -85e-4;
var FAST_OCTAVE_MIN = 0.3;
function tempoCandidates(env) {
  const minLag = Math.floor(FPS * 60 / 200), maxLag = Math.ceil(FPS * 60 / 60), n = env.length, ac = [];
  for (let l = 0; l <= 4 * maxLag + 2 && l < n - 1; l++) {
    let s = 0;
    for (let i = 0; i + l < n; i++) s += env[i] * env[i + l];
    ac.push(s / Math.max(1, n - l));
  }
  const out = [];
  for (let l = minLag; l <= maxLag; l++) {
    if (!(ac[l] > ac[l - 1] && ac[l] >= ac[l + 1])) continue;
    const a = ac[l - 1], b = ac[l], c = ac[l + 1], d = a - 2 * b + c, off = d ? 0.5 * (a - c) / d : 0, lag = l + off, bpm = 60 * FPS / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
    let comb2 = 0, wsum = 0;
    for (let k = 1; k <= 4; k++) {
      const q = lag * k, q0 = Math.floor(q), v = q0 + 1 < ac.length ? ac[q0] * (1 - (q - q0)) + ac[q0 + 1] * (q - q0) : 0;
      comb2 += v / k ** 0.5;
      wsum += 1 / k ** 0.5;
    }
    out.push({ bpm, score: comb2 / wsum * (0.5 + prior) });
  }
  return out.sort((p, q) => q.score - p.score);
}
function refineBpm(env, bpm) {
  const n = env.length, p0 = 60 * FPS / bpm;
  let best = bpm, bph = 0, bv = -1;
  for (let r = -0.015; r <= 0.0150001; r += 2e-4) {
    const q = p0 * (1 + r);
    let top = 0, tph = 0;
    for (let ph = 0; ph < q; ph += 0.5) {
      let s = 0;
      for (let t = ph; t < n - 1; t += q) {
        const i = Math.floor(t), f = t - i;
        s += env[i] * (1 - f) + env[i + 1] * f;
      }
      if (s > top) {
        top = s;
        tph = ph;
      }
    }
    if (top > bv) {
      bv = top;
      best = 60 * FPS / q;
      bph = tph;
    }
  }
  return { bpm: best, phase: bph };
}
function track(env, bpm) {
  const period = 60 * FPS / bpm, n = env.length, tight = 100, C = new Float64Array(n), from = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    let best = 0, bj = -1;
    const j0 = Math.max(0, Math.floor(i - 2 * period)), j1 = Math.floor(i - period / 2);
    for (let j = j0; j <= j1; j++) {
      const v = C[j] - tight * Math.log((i - j) / period) ** 2;
      if (bj < 0 || v > best) {
        best = v;
        bj = j;
      }
    }
    C[i] = env[i] + (bj >= 0 ? Math.max(best, 0) : 0);
    from[i] = bj >= 0 && best > 0 ? bj : -1;
  }
  let end = n - 1, bv = -1;
  for (let i = Math.max(0, n - Math.ceil(period)); i < n; i++) if (C[i] > bv) {
    bv = C[i];
    end = i;
  }
  const idx = [];
  for (let i = end; i >= 0; i = from[i]) {
    idx.push(i);
    if (from[i] < 0) break;
  }
  idx.reverse();
  const w = Math.max(1, Math.round(period * 0.15)), beats = [], strength = [];
  for (const i of idx) {
    let bi = i, bv2 = -1;
    for (let k = Math.max(0, i - w); k <= Math.min(n - 1, i + w); k++) if (env[k] > bv2) {
      bv2 = env[k];
      bi = k;
    }
    beats.push(bi);
    strength.push(bv2);
  }
  return { beats, strength };
}
function analyseBeatgrid(input, sampleRate) {
  const dur = input.length / sampleRate, x = resample(input, sampleRate), { env, mid: localMid, lowLvl: localLowLvl, full: localFull } = onsetStrengthWithAux(x);
  const grid = { analysis_version: GRID_VERSION, duration_seconds: dur, sample_rate: sampleRate, tempo: { global_bpm: 0, candidates_bpm: [], variable: false }, meter: { numerator: 4, denominator: 4, downbeat_confidence: 0 }, beat_events: [], tempo_segments: [], overall_confidence: 0, low_confidence_reasons: [], user_corrections: [] };
  if (env.length < FPS * 8) {
    grid.low_confidence_reasons.push("track too short or too quiet to find a tempo");
    return grid;
  }
  const cands = tempoCandidates(env);
  if (!cands.length) {
    grid.low_confidence_reasons.push("no clear repeating pulse found");
    return grid;
  }
  let top = cands[0];
  if (top.bpm < 80) {
    const d = cands.find((c) => Math.abs(c.bpm / (top.bpm * 2) - 1) < 0.04 && c.score >= 0.3 * top.score);
    if (d) top = d;
  }
  if (top.bpm >= 82 && top.bpm <= 92) {
    const d = cands.find((c) => Math.abs(c.bpm / (top.bpm * 2) - 1) < 0.04 && c.score >= FAST_OCTAVE_MIN * top.score);
    if (d) top = d;
  }
  const alts = /* @__PURE__ */ new Set();
  [top.bpm, top.bpm / 2, top.bpm * 2, ...cands.slice(1, 4).map((c) => c.bpm)].forEach((b) => {
    if (b >= 60 && b <= 200) alts.add(Math.round(b * 10) / 10);
  });
  grid.tempo.candidates_bpm = [...alts];
  const rf = refineBpm(env, top.bpm), rb = rf.bpm;
  let { beats, strength } = track(env, rb);
  let beatsF0 = null;
  {
    const q = 60 * FPS / rb, nn = env.length, top25 = [...env].sort((a, b) => b - a)[Math.floor(nn * 0.02)] || 1, grid2 = [], res2 = [];
    let hit = 0, tot = 0;
    for (let t = rf.phase; t < nn - 3; t += q) {
      const c = Math.round(t);
      let bi = c, bv3 = -1;
      for (let k = Math.max(1, c - 2); k <= Math.min(nn - 2, c + 2); k++) if (env[k] > bv3) {
        bv3 = env[k];
        bi = k;
      }
      tot++;
      const isHit = bv3 >= 0.3 * top25;
      if (isHit) {
        hit++;
        res2.push(Math.abs(bi - t));
      }
      grid2.push(t);
    }
    res2.sort((a, b) => a - b);
    const r97 = res2.length ? res2[Math.floor(res2.length * 0.97)] : 99;
    if (tot >= 16 && hit / tot >= 0.6 && r97 <= 2) {
      const first = grid2.findIndex((t) => {
        const c = Math.round(t);
        return Math.max(env[c - 1] ?? 0, env[c] ?? 0, env[c + 1] ?? 0) >= 0.3 * top25;
      });
      let last = grid2.length - 1;
      while (last > first && !(Math.max(env[Math.round(grid2[last]) - 1] ?? 0, env[Math.round(grid2[last])] ?? 0, env[Math.round(grid2[last]) + 1] ?? 0) >= 0.3 * top25)) last--;
      const g = grid2.slice(Math.max(0, first), last + 1);
      if (g.length >= 8) {
        beatsF0 = g;
        beats = g.map((t) => Math.round(t));
        strength = beats.map((i) => Math.max(env[i - 1] ?? 0, env[i] ?? 0, env[i + 1] ?? 0));
      }
    }
  }
  if (beats.length < 8) {
    grid.low_confidence_reasons.push("too few beats found");
    return grid;
  }
  const beatsF = beatsF0 ?? beats.map((i) => {
    const a = env[i - 1], b = env[i], c = env[i + 1];
    if (i < 1 || i >= env.length - 1 || !(b >= a && b >= c)) return i;
    const d = a - 2 * b + c;
    return d < 0 ? i + Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : i;
  });
  const ints = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b), med2 = ints[Math.floor(ints.length / 2)];
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  const nb = beats.length;
  beatsF.forEach((b, i) => {
    sx += i;
    sy += b;
    sxx += i * i;
    sxy += i * b;
  });
  const slope = (nb * sxy - sx * sy) / (nb * sxx - sx * sx);
  const slopeBpm = 60 * FPS / (Number.isFinite(slope) && slope > 0 ? slope : med2), gbpm = Math.abs(slopeBpm / rb - 1) < 0.01 ? rb : slopeBpm;
  grid.tempo.global_bpm = Math.round(gbpm * 100) / 100;
  const at = (a, i) => {
    let m = 0;
    for (let k = Math.max(0, i - 1); k <= Math.min(a.length - 1, i + 1); k++) if (a[k] > m) m = a[k];
    return m;
  };
  const cue = (a) => {
    const v = beats.map((i) => at(a, i)), mu = v.reduce((p, c) => p + c, 0) / (v.length || 1);
    let sd = 0;
    for (const q of v) sd += (q - mu) ** 2;
    sd = Math.sqrt(sd / (v.length || 1)) || 1;
    return v.map((q) => (q - mu) / sd);
  };
  const cm = cue(localMid), cl = cue(localLowLvl), cf = cue(localFull);
  const phaseScore = (ph) => {
    let back = 0, low = 0, acc = 0, nb2 = 0;
    for (let i = 0; i < beats.length; i++) {
      const r = ((i - ph) % 4 + 4) % 4;
      const sg = r === 0 ? 1 : -1 / 3;
      low += sg * cl[i];
      acc += sg * cf[i];
      back += (r === 1 || r === 3 ? 1 : r === 0 ? -1 : 0) * 0.5 * cm[i] * (r === 2 ? 0 : 1);
      nb2++;
    }
    return (1 * back + 0.8 * low + 0.6 * acc) / (nb2 || 1);
  };
  const sc = [0, 1, 2, 3].map(phaseScore), order = [0, 1, 2, 3].sort((a, b) => sc[b] - sc[a]);
  const phase = order[0];
  grid.meter.downbeat_confidence = Math.round(Math.max(0, Math.min(1, (sc[order[0]] - sc[order[1]]) / 0.25)) * 100) / 100;
  const smax = Math.max(...strength) || 1, tms = beatsF.map((b) => (b * HOP2 + N2 / 2) / SR - ONSET_LAG);
  grid.beat_events = tms.map((t, i) => {
    const bi = i - phase;
    return { time_seconds: Math.round(t * 1e3) / 1e3, source_sample: Math.round(t * sampleRate), beat_index: i, bar_index: Math.floor(bi / 4), beat_in_bar: (bi % 4 + 4) % 4 + 1, confidence: Math.round(Math.min(1, strength[i] / smax) * 100) / 100, source: "algorithm" };
  });
  const seg = [];
  for (let s = 0; s + 8 < tms.length; s += 16) {
    const e = Math.min(tms.length - 1, s + 16), b = 60 * (e - s) / (tms[e] - tms[s]);
    seg.push({ start_seconds: tms[s], end_seconds: tms[e], start_bpm: Math.round(b * 10) / 10, end_bpm: Math.round(b * 10) / 10 });
  }
  grid.tempo_segments = seg;
  const bp = seg.map((q) => q.start_bpm);
  const fitLine = (pts2) => {
    let a = 0, b = 0, c = 0, d = 0;
    for (const [i, t] of pts2) {
      a += i;
      b += t;
      c += i * i;
      d += i * t;
    }
    const m = pts2.length, sl = (m * d - a * b) / (m * c - a * a);
    return { sl, ic: (b - sl * a) / m };
  };
  let pts = beatsF.map((b, i) => [i, b]);
  let ln = fitLine(pts);
  const per = slope;
  pts = pts.filter(([i, b]) => Math.abs(b - (ln.ic + ln.sl * i)) < 0.25 * per);
  ln = fitLine(pts);
  pts = pts.filter(([i, b]) => Math.abs(b - (ln.ic + ln.sl * i)) < 0.25 * per);
  ln = fitLine(pts);
  const res = pts.map(([i, b]) => Math.abs(b - (ln.ic + ln.sl * i)) * HOP2 / SR * 1e3).sort((p, q) => p - q);
  const drift = res.length ? res[Math.floor(res.length * 0.97)] : 0;
  grid.tempo.max_drift_ms = Math.round(drift);
  grid.tempo.variable = bp.length > 1 && (Math.max(...bp) - Math.min(...bp)) / gbpm > 0.05 || drift > 30;
  const dev = ints.map((v) => Math.abs(v - med2) / med2), reg = 1 - Math.min(1, dev.reduce((a, b) => a + b, 0) / dev.length * 8);
  const onset = strength.reduce((a, b) => a + (b > 0.5 ? 1 : 0), 0) / strength.length;
  const second = cands.find((c) => Math.abs(c.bpm / top.bpm - 1) > 0.08 && Math.abs(c.bpm / top.bpm - 2) > 0.1 && Math.abs(c.bpm / top.bpm - 0.5) > 0.05);
  const margin = second ? Math.min(1, 1 - second.score / top.score) : 1;
  grid.overall_confidence = Math.round((0.4 * reg + 0.35 * onset + 0.25 * margin) * 100) / 100;
  if (reg < 0.6) grid.low_confidence_reasons.push("beat spacing is uneven");
  if (onset < 0.6) grid.low_confidence_reasons.push("weak transients at many beats");
  if (margin < 0.3) grid.low_confidence_reasons.push("competing tempo candidates");
  if (grid.tempo.variable) grid.low_confidence_reasons.push(`tempo not steady: the beats drift up to ${grid.tempo.max_drift_ms} ms from a constant tempo, so a fixed grid will not stay on the beat`);
  if (grid.meter.downbeat_confidence < 0.3) grid.low_confidence_reasons.push("bar start (beat 1) is ambiguous");
  try {
    const rp = repairIfSafe(input, sampleRate, grid.beat_events);
    grid.pulse_repair = rp.info;
    if (rp.info.status === "applied") grid.beat_events = rp.beats.map((b) => b === void 0 ? b : { ...b, source_sample: Math.round(b.time_seconds * sampleRate) });
  } catch {
  }
  try {
    grid.drum_spans = drumBackedSpans(input, sampleRate, grid.beat_events);
  } catch {
  }
  return grid;
}

// src/analysis/analysis.ts
function fft2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}
var MAJ = [6.45, 2, 3.55, 2.15, 4.55, 4.05, 2.25, 5.45, 2.2, 3.65, 2.15, 3.1];
var MIN = [6.45, 2.35, 3.5, 5.3, 2.35, 3.65, 2.3, 5.1, 3.95, 2.45, 3.55, 2.95];
var NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
var CAMELOT_MAJ = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"];
var CAMELOT_MIN = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"];
function median5(a, b, c, d, e) {
  const v = [a, b, c, d, e].sort((p, q) => p - q);
  return v[2];
}
function detectKey(x, sr) {
  const dec = Math.max(1, Math.round(sr / 11025)), sr2 = sr / dec;
  const N3 = 4096, frames = 96;
  const total = Math.floor(x.length / dec);
  if (total < N3 * 4) return { key: "?", camelot: "?", confidence: 0 };
  const kMin = Math.max(1, Math.floor(65 * N3 / sr2));
  const kMax = Math.min(N3 / 2 - 1, Math.ceil(2200 * N3 / sr2));
  const nBins = kMax - kMin + 1;
  if (nBins < 12) return { key: "?", camelot: "?", confidence: 0 };
  const re = new Float32Array(N3), im = new Float32Array(N3);
  const hann = new Float32Array(N3);
  for (let i = 0; i < N3; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N3 - 1));
  const spec = new Float32Array(frames * nBins);
  let maxMag = 0;
  for (let fi = 0; fi < frames; fi++) {
    const start = Math.floor((total - N3) * (fi + 0.5) / frames);
    for (let i = 0; i < N3; i++) {
      let s = 0;
      for (let d = 0; d < dec; d++) s += x[(start + i) * dec + d] || 0;
      re[i] = s / dec * hann[i];
      im[i] = 0;
    }
    fft2(re, im);
    const base = fi * nBins;
    for (let b = 0; b < nBins; b++) {
      const k = kMin + b;
      const mag = Math.hypot(re[k], im[k]);
      spec[base + b] = mag;
      if (mag > maxMag) maxMag = mag;
    }
  }
  if (maxMag < 1e-7) return { key: "?", camelot: "?", confidence: 0 };
  const harmMean = new Float64Array(nBins);
  for (let fi = 0; fi < frames; fi++) {
    const f0 = Math.max(0, fi - 2), f1 = Math.max(0, fi - 1), f3 = Math.min(frames - 1, fi + 1), f4 = Math.min(frames - 1, fi + 2);
    const b0 = f0 * nBins, b1 = f1 * nBins, b2 = fi * nBins, b3 = f3 * nBins, b4 = f4 * nBins;
    for (let b = 0; b < nBins; b++) {
      const h = median5(spec[b0 + b], spec[b1 + b], spec[b2 + b], spec[b3 + b], spec[b4 + b]);
      const p = b >= 2 && b < nBins - 2 ? median5(spec[b2 + b - 2], spec[b2 + b - 1], spec[b2 + b], spec[b2 + b + 1], spec[b2 + b + 2]) : spec[b2 + b];
      const mask = h * h / (h * h + p * p + 1e-12);
      harmMean[b] += Math.log1p(spec[b2 + b] * mask);
    }
  }
  let cosSum = 0, sinSum = 0;
  for (let b = 1; b < nBins - 1; b++) {
    const v = harmMean[b];
    if (v > harmMean[b - 1] && v >= harmMean[b + 1]) {
      const f = (kMin + b) * sr2 / N3;
      const midi = 12 * Math.log2(f / 440) + 69;
      const frac = midi - Math.round(midi);
      const ang = frac * 2 * Math.PI;
      cosSum += v * Math.cos(ang);
      sinSum += v * Math.sin(ang);
    }
  }
  const tuningSemi = cosSum !== 0 || sinSum !== 0 ? Math.atan2(sinSum, cosSum) / (2 * Math.PI) : 0;
  const tuningCents = Math.round(tuningSemi * 100);
  const chroma = new Float64Array(12);
  for (let b = 0; b < nBins; b++) {
    const f = (kMin + b) * sr2 / N3;
    const midi = 12 * Math.log2(f / 440) + 69 - tuningSemi;
    const pc = (Math.round(midi) % 12 + 12) % 12;
    const bassWeight = f <= 260 ? 1.35 : 1;
    chroma[pc] += harmMean[b] * bassWeight;
  }
  const corr = (prof, shift) => {
    let mp = 0, mc = 0;
    for (let i = 0; i < 12; i++) {
      mp += prof[i];
      mc += chroma[i];
    }
    mp /= 12;
    mc /= 12;
    let num = 0, dp = 0, dc = 0;
    for (let i = 0; i < 12; i++) {
      const p = prof[(i - shift + 12) % 12] - mp, c = chroma[i] - mc;
      num += p * c;
      dp += p * p;
      dc += c * c;
    }
    return num / Math.sqrt(dp * dc || 1);
  };
  let best = -2, second = -2, bk = "?", bc = "?", altK = "?", altC = "?";
  for (let s = 0; s < 12; s++) {
    for (const [prof, name, cam] of [[MAJ, " major", CAMELOT_MAJ], [MIN, " minor", CAMELOT_MIN]]) {
      const c = corr(prof, s);
      if (c > best) {
        second = best;
        altK = bk;
        altC = bc;
        best = c;
        bk = NAMES[s] + name;
        bc = cam[s];
      } else if (c > second) {
        second = c;
        altK = NAMES[s] + name;
        altC = cam[s];
      }
    }
  }
  return {
    key: bk,
    camelot: bc,
    confidence: Math.max(0, Math.min(1, (best - second) * 5)),
    tuningCents,
    alternativeKey: altK,
    alternativeCamelot: altC
  };
}

// src/engine/seamless.ts
function downbeats(m) {
  const g = m.grid, times = [];
  if (g && g.overall_confidence >= 0.6 && g.beat_events.length >= 32) {
    for (const b of g.beat_events) if (b.beat_in_bar === 1) times.push(b.time_seconds);
  }
  const corrected = !!(g && g.user_corrections.length), sure = corrected || !!(g && g.meter.downbeat_confidence >= 0.25);
  if (times.length >= 4) return { times, measured: true, sure };
  const bl = m.bpm > 0 ? 60 / m.bpm : 0;
  if (!(bl > 0)) return { times: [], measured: false, sure: false };
  for (let t = m.firstBeat; t < m.duration; t += 4 * bl) times.push(t);
  return { times, measured: false, sure: corrected };
}

// src/engine/genremap.ts
var K = (outroIntro, mainMain, breakdownDrop, cueCut, energySwap, mashup) => ({ "outro-intro": outroIntro, "main-main": mainMain, "breakdown-drop": breakdownDrop, "cue-cut": cueCut, "energy-swap": energySwap, mashup });
var GENRE_MAP = {
  "house": { kinds: K(1.1, 1.1, 1, 0.8, 1, 0.9), maxBars: 32, effects: ["Bass Swap", "Filter Sweep", "Echo Out"] },
  "techno": { kinds: K(1.05, 1.1, 1, 0.75, 1.1, 0.85), maxBars: 32, effects: ["Bass Swap", "Filter Sweep", "Reverb Wash"] },
  "trance": { kinds: K(1.1, 1, 1.15, 0.7, 0.95, 0.8), maxBars: 32, effects: ["Reverb Wash", "Filter Sweep", "Bass Swap"] },
  "drum and bass": { kinds: K(0.95, 1.05, 1.15, 1, 1, 0.85), maxBars: 16, effects: ["Bass Swap", "Echo Out", "Filter Sweep"] },
  "hip-hop": { kinds: K(0.9, 0.9, 0.85, 1.15, 1, 1.1), maxBars: 8, effects: ["Echo Out", "Tape Stop", "Beat Repeat"] },
  "dubstep": { kinds: K(0.9, 0.95, 1.15, 1.05, 0.95, 0.85), maxBars: 16, effects: ["Reverb Wash", "Echo Out", "Filter Sweep"] },
  "pop": { kinds: K(1.1, 1, 0.9, 0.9, 1.05, 1), maxBars: 16, effects: ["Echo Out", "Filter Sweep", "Bass Swap"] }
};

// src/engine/helpers.ts
var HELPER_FACTORY = { vocalOut: "auto", gradualBass: "auto", echoChecks: true, loudnessMatch: false, loopExtend: true, eqRecipe: false };
var KEY = "g31-helpers";
var cur = { ...HELPER_FACTORY };
try {
  if (typeof localStorage !== "undefined") {
    const j = JSON.parse(localStorage.getItem(KEY) || "null");
    if (j && typeof j === "object") cur = { ...HELPER_FACTORY, ...j };
  }
} catch {
}

// src/engine/position.ts
var PHRASE_BARS = 8;
function barStarts(m) {
  const d = downbeats(m);
  if (d.measured && d.times.length >= 8) return { bars: d.times, sure: true };
  if (m.bpm > 0 && m.bpmConf >= 0.5 && d.times.length >= 8) return { bars: d.times, sure: false };
  return null;
}
function mapTrack(m) {
  const b = barStarts(m);
  if (!b) return null;
  const bd = m.bands, per = (arr, i, sq) => {
    const t = b.bars[i], end = i + 1 < b.bars.length ? b.bars[i + 1] : m.duration;
    const a = Math.max(0, Math.floor(t * 100)), z = Math.min(arr.length, Math.floor(end * 100));
    let sum = 0;
    for (let k = a; k < z; k++) sum += sq ? arr[k] * arr[k] : arr[k];
    return z > a ? sum / (z - a) : 0;
  };
  const norm = (v) => {
    const so = [...v].sort((x, y) => x - y), p90 = so[Math.floor(so.length * 0.9)] || 1;
    return v.map((e) => Math.min(1, e / (p90 || 1)));
  };
  const hiE = norm(b.bars.map((_, i) => per(m.hi, i, true)));
  let energy = hiE, lo = null, mid = null, hg = null;
  if (bd && bd.low.length > 100) {
    lo = norm(b.bars.map((_, i) => per(bd.low, i, false)));
    mid = norm(b.bars.map((_, i) => per(bd.mid, i, false)));
    hg = norm(b.bars.map((_, i) => per(bd.high, i, false)));
    energy = lo.map((v, i) => 0.5 * v + 0.3 * mid[i] + 0.2 * hg[i]);
  }
  const barNovelty = (bar) => {
    if (bar <= 0 || bar >= energy.length) return 0;
    let d = Math.abs(energy[bar] - energy[bar - 1]);
    if (lo && mid && hg) d += 0.5 * Math.abs(lo[bar] - lo[bar - 1]) + 0.35 * Math.abs(mid[bar] - mid[bar - 1]) + 0.25 * Math.abs(hg[bar] - hg[bar - 1]);
    return d;
  };
  const phaseNovelty = (off) => {
    let s = 0, c = 0;
    for (let bar = off + PHRASE_BARS; bar < energy.length; bar += PHRASE_BARS) {
      s += barNovelty(bar);
      c++;
    }
    return c ? s / c : 0;
  };
  let phraseOffset = 0;
  const nov0 = phaseNovelty(0);
  if (energy.length >= PHRASE_BARS * 3) {
    let bestOff = 0, bestNov = nov0;
    for (let off = 1; off < PHRASE_BARS; off++) {
      const nv = phaseNovelty(off);
      if (nv > bestNov) {
        bestNov = nv;
        bestOff = off;
      }
    }
    if (bestOff > 0 && bestNov > Math.max(0.18, nov0 * 1.35)) phraseOffset = bestOff;
  }
  const phrases = [];
  if (phraseOffset >= 4) {
    const sl0 = energy.slice(0, phraseOffset);
    phrases.push({ bar: 0, sec: b.bars[0], level: sl0.reduce((a, c) => a + c, 0) / sl0.length, section: "intro" });
  }
  for (let bar = phraseOffset; bar < energy.length; bar += PHRASE_BARS) {
    const sl = energy.slice(bar, bar + PHRASE_BARS);
    if (sl.length < PHRASE_BARS / 2) break;
    phrases.push({ bar, sec: b.bars[bar], level: sl.reduce((a, c) => a + c, 0) / sl.length, section: "main" });
  }
  const lowMean = (bar, len = PHRASE_BARS) => {
    if (!lo) return null;
    const sl = lo.slice(bar, bar + len);
    return sl.length ? sl.reduce((a, c) => a + c, 0) / sl.length : null;
  };
  const n = phrases.length;
  phrases.forEach((p, i) => {
    const prev = phrases[i - 1], next = phrases[i + 1];
    const lCur = lowMean(p.bar), lPrev = prev ? lowMean(prev.bar) : null;
    const kickDropIn = lCur !== null && lPrev !== null && lCur >= 0.72 && lCur - lPrev >= 0.25;
    const kickDropOut = lCur !== null && lPrev !== null && lPrev >= 0.68 && lCur <= 0.42;
    if (i === 0 && p.level < 0.6) p.section = "intro";
    else if (i === n - 1 && p.level < 0.6 && i > 1) p.section = "outro";
    else if (prev && (p.level >= 0.8 && p.level - prev.level >= 0.15 || kickDropIn)) p.section = "drop";
    else if (prev && (prev.level >= 0.7 && p.level <= 0.6 || kickDropOut)) p.section = "breakdown";
    else if (next && next.level - p.level >= 0.15 && p.level < 0.8) p.section = "build";
    else if (i < 2 && p.level < 0.6) p.section = "intro";
    else if (i >= n - 2 && p.level < 0.6 && prev && prev.level >= p.level) p.section = "outro";
  });
  const trackEnergy = energy.length ? Math.round(energy.reduce((a, c) => a + c, 0) / energy.length * 1e3) / 1e3 : 0;
  return { bars: b.bars, energy, mid, phrases, beatsPerBar: 4, sure: b.sure, phraseOffset, trackEnergy };
}

// src/engine/sections.ts
var SOUND_FLOOR = 1e-3;
function soundBounds(m) {
  const hi = m.hi;
  if (!hi || !hi.length) return null;
  let a = -1, z = -1;
  for (let i = 0; i < hi.length; i++) if (hi[i] > SOUND_FLOOR) {
    if (a < 0) a = i;
    z = i;
  }
  return a < 0 ? null : { first: a / 100, last: (z + 1) / 100 };
}
function sectionMarks(m) {
  const sb = soundBounds(m), mp = mapTrack(m);
  if (!sb || !mp) return null;
  const ph = mp.phrases;
  let ie = null, os = null;
  const k = ph.findIndex((p) => p.section !== "intro" && p.section !== "build");
  if (k > 0) ie = ph[k].bar;
  let j = ph.length;
  while (j > 0 && (ph[j - 1].section === "outro" || ph[j - 1].section === "breakdown")) j--;
  if (j < ph.length && ph[ph.length - 1].section === "outro") os = ph[j].bar;
  return { first: sb.first, last: sb.last, introEndBar: ie, outroStartBar: os, bars: mp.bars };
}

// src/engine/core/analysisobject.ts
var ANALYSIS_OBJECT_VERSION = "analysis-object-v1";
var KEY_MIN_CONF = 0.3;
var none = (reason) => ({ value: null, confidence: null, reason });
function buildAnalysisObject(m, sampleRate = 44100) {
  const g = m.grid, sr = sampleRate, S = (t) => Math.round(t * sr), notes = [];
  const gReason = g && !g.beat_events.length ? g.low_confidence_reasons.join("; ") || "no beats found" : "";
  const tempo = gReason ? none(gReason) : g ? { value: { bpm: g.tempo.global_bpm, variable: g.tempo.variable, candidates: g.tempo.candidates_bpm, segments: g.tempo_segments.map((s) => ({ startSample: S(s.start_seconds), endSample: S(s.end_seconds), startBpm: s.start_bpm, endBpm: s.end_bpm })) }, confidence: g.overall_confidence } : m.bpm ? { value: { bpm: m.bpm, variable: false, candidates: [m.bpm], segments: [] }, confidence: m.bpmConf } : none("no tempo measured");
  const beatgrid = gReason ? none(gReason) : g && g.beat_events.length ? { value: { beatsSamples: g.beat_events.map((b) => S(b.time_seconds)), downbeatSamples: g.beat_events.filter((b) => b.beat_in_bar === 1).map((b) => S(b.time_seconds)), beatsPerBar: g.meter.numerator, driftMs: null }, confidence: g.overall_confidence } : none(m.gridFailed ? "beat analysis found no usable beats" : "no beat grid yet");
  if (g && g.beat_events.length && g.meter.downbeat_confidence < 0.3) notes.push(`downbeat (bar 1) confidence is low (${g.meter.downbeat_confidence.toFixed(2)}): bar numbers may be off by a beat or more`);
  const kc = m.keyConf ?? null;
  const key = !m.key ? none("no key measured") : kc !== null && kc < KEY_MIN_CONF ? none(`pitch content too weak or unclear to name a key (confidence ${kc.toFixed(2)}, shown guess: ${m.key})`) : { value: { key: m.key, camelot: m.camelot }, confidence: kc, reason: kc !== null && kc < 0.6 ? "low confidence, treat as a guess" : void 0 };
  const energy = m.hi && m.hi.length ? { value: { lufs: m.lufs ?? null, perBar: [] }, confidence: null, reason: "per-bar energy list not built yet" } : none("no loudness profile");
  const sm = sectionMarks(m);
  const structure = sm ? { value: { introEndBar: sm.introEndBar, outroStartBar: sm.outroStartBar, labelled: false }, confidence: null, reason: "only intro end and outro start; no build/drop/breakdown labels yet" } : none("no structure measured");
  const genre = m.genre ? { value: { primary: m.genre.name, source: m.genre.source, subGenres: [], taxonomyId: null, evidence: [m.genre.source === "tag" ? "file tag" : "rules over tempo, kick pattern, onset density, band balance"], classifierVersion: "genre-rules-v1" }, confidence: m.genre.confidence } : none("no genre estimate");
  const mixRegions = g?.drum_spans ? { value: { drumSpansSec: g.drum_spans }, confidence: g.overall_confidence } : none("no drum-backed spans");
  return { version: ANALYSIS_OBJECT_VERSION, trackId: m.id, name: m.name, durationSec: m.duration, sampleRate: sr, tempo, beatgrid, key, energy, structure, genre, mixRegions, notes };
}
function generateAnalysisReport(o) {
  const L = [`${o.name} (${o.version})`];
  const line = (label, p, ok) => L.push(`${label}: ${p.value ? ok + (p.confidence != null ? ` (confidence ${p.confidence.toFixed(2)})` : "") : "NOT AVAILABLE, " + p.reason}`);
  line("Tempo", o.tempo, o.tempo.value ? `${o.tempo.value.bpm.toFixed(2)} BPM${o.tempo.value.variable ? ", varies" : ", steady"}` : "");
  line("Beat grid", o.beatgrid, o.beatgrid.value ? `${o.beatgrid.value.beatsSamples.length} beats, ${o.beatgrid.value.downbeatSamples.length} bars` : "");
  line("Key", o.key, o.key.value ? `${o.key.value.key} (${o.key.value.camelot})${o.key.reason ? ", " + o.key.reason : ""}` : "");
  line("Energy", o.energy, "loudness profile present");
  line("Structure", o.structure, o.structure.value ? `intro ends bar ${o.structure.value.introEndBar ?? "?"}, outro from bar ${o.structure.value.outroStartBar ?? "?"}` : "");
  line("Genre", o.genre, o.genre.value ? `${o.genre.value.primary} (from ${o.genre.value.source})` : "");
  line("Mix regions", o.mixRegions, o.mixRegions.value ? `${o.mixRegions.value.drumSpansSec.length} drum-backed spans` : "");
  for (const n of o.notes) L.push("Note: " + n);
  return L.join("\n");
}

// src/engine/core/analyzefile.ts
function analyzeFile(mono, sr, name = "track") {
  const g = analyseBeatgrid(mono, sr), k = detectKey(mono, sr);
  const m = { id: name, name, duration: mono.length / sr, bpm: g.tempo.global_bpm, firstBeat: g.beat_events[0]?.time_seconds ?? 0, key: k.key ?? "", camelot: k.camelot ?? "", keyConf: k.confidence, bpmConf: g.overall_confidence, hi: new Float32Array(0), grid: g };
  return buildAnalysisObject(m, sr);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  analyzeFile,
  buildAnalysisObject,
  generateAnalysisReport
});
