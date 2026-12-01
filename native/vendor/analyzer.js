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
  const N4 = 4096, frames = 96;
  const total = Math.floor(x.length / dec);
  if (total < N4 * 4) return { key: "?", camelot: "?", confidence: 0 };
  const kMin = Math.max(1, Math.floor(65 * N4 / sr2));
  const kMax = Math.min(N4 / 2 - 1, Math.ceil(2200 * N4 / sr2));
  const nBins = kMax - kMin + 1;
  if (nBins < 12) return { key: "?", camelot: "?", confidence: 0 };
  const re = new Float32Array(N4), im = new Float32Array(N4);
  const hann = new Float32Array(N4);
  for (let i = 0; i < N4; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N4 - 1));
  const spec = new Float32Array(frames * nBins);
  let maxMag = 0;
  for (let fi = 0; fi < frames; fi++) {
    const start = Math.floor((total - N4) * (fi + 0.5) / frames);
    for (let i = 0; i < N4; i++) {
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
      const f = (kMin + b) * sr2 / N4;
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
    const f = (kMin + b) * sr2 / N4;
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

// src/engine/key/fft.ts
var FFT = class {
  constructor(n) {
    if (n < 2 || (n & n - 1) !== 0) throw new Error("FFT size must be a power of two");
    this.n = n;
    this.cos = new Float64Array(n / 2);
    this.sin = new Float64Array(n / 2);
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos(2 * Math.PI * i / n);
      this.sin[i] = -Math.sin(2 * Math.PI * i / n);
    }
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & 1 << b) r |= 1 << bits - 1 - b;
      this.rev[i] = r;
    }
  }
  transform(re, im) {
    const n = this.n, rev = this.rev;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1, step = n / size;
      for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, wr = this.cos[k], wi = this.sin[k];
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
};

// src/engine/key/chroma.ts
var KEY_SR = 22050;
var FRAME = 8192;
var HOP3 = 4096;
var SEGMENTS = 4;
var FMIN = 50;
var FMAX = 5e3;
var BASS_MAX = 250;
function toKeyRate(x, sr) {
  if (sr === KEY_SR) return x;
  let y = x, r = sr;
  const f = Math.floor(sr / KEY_SR);
  if (f > 1) {
    const n2 = Math.floor(x.length / f);
    y = new Float32Array(n2);
    for (let i = 0; i < n2; i++) {
      let s = 0;
      for (let k = 0; k < f; k++) s += x[i * f + k];
      y[i] = s / f;
    }
    r = sr / f;
  }
  if (Math.abs(r - KEY_SR) < 1e-9) return y;
  const n = Math.floor(y.length * KEY_SR / r), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * r / KEY_SR, i0 = Math.floor(p), fr = p - i0;
    out[i] = y[i0] * (1 - fr) + (y[Math.min(i0 + 1, y.length - 1)] ?? 0) * fr;
  }
  return out;
}
var median52 = (a, b, c, d, e) => {
  const v = [a, b, c, d, e];
  v.sort((p, q) => p - q);
  return v[2];
};
function extractKeyFeatures(input, sr) {
  const x = toKeyRate(input, sr);
  const empty = { all: new Array(36).fill(0), bass: new Array(36).fill(0), segments: Array.from({ length: SEGMENTS }, () => new Array(36).fill(0)), voicedFrames: 0, totalFrames: 0, peaksPerFrame: 0, tonalRatio: 0, energyAbove100: 0 };
  const total = Math.floor((x.length - FRAME) / HOP3) + 1;
  if (total < 8) return { ...empty, totalFrames: Math.max(0, total) };
  const fft3 = new FFT(FRAME), re = new Float64Array(FRAME), im = new Float64Array(FRAME);
  const win = new Float64Array(FRAME);
  for (let i = 0; i < FRAME; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FRAME - 1));
  const binHz = KEY_SR / FRAME, k0 = Math.floor(FMIN / binHz), k1 = Math.ceil(FMAX / binHz), nb = k1 - k0 + 1;
  const k100 = Math.floor(100 / binHz) - k0;
  const mags = new Float32Array(total * nb), frameE = new Float64Array(total), eHi = new Float64Array(total);
  for (let f = 0; f < total; f++) {
    const s = f * HOP3;
    for (let i = 0; i < FRAME; i++) {
      re[i] = x[s + i] * win[i];
      im[i] = 0;
    }
    fft3.transform(re, im);
    let e = 0, eh = 0;
    for (let b = 0; b < nb; b++) {
      const m = Math.hypot(re[k0 + b], im[k0 + b]);
      mags[f * nb + b] = m;
      e += m * m;
      if (b >= k100) eh += m * m;
    }
    frameE[f] = e;
    eHi[f] = eh;
  }
  let maxE = 0;
  for (let f = 0; f < total; f++) if (frameE[f] > maxE) maxE = frameE[f];
  if (maxE < 1e-6) return { ...empty, totalFrames: total };
  const voiced = [];
  for (let f = 0; f < total; f++) if (frameE[f] > maxE * 1e-3) voiced.push(f);
  if (voiced.length < 8) return { ...empty, totalFrames: total };
  const allH = new Float64Array(36), bassH = new Float64Array(36), segH = Array.from({ length: SEGMENTS }, () => new Float64Array(36));
  let peaksSum = 0, tonalNum = 0, tonalDen = 0, hiNum = 0, hiDen = 0;
  const H = new Float32Array(nb), fr = new Float64Array(36), fb = new Float64Array(36);
  for (let vi = 0; vi < voiced.length; vi++) {
    const f = voiced[vi];
    const fa = Math.max(0, f - 2), fb1 = Math.max(0, f - 1), fc = Math.min(total - 1, f + 1), fd = Math.min(total - 1, f + 2);
    let hmax = 0;
    for (let b = 0; b < nb; b++) {
      const v = median52(mags[fa * nb + b], mags[fb1 * nb + b], mags[f * nb + b], mags[fc * nb + b], mags[fd * nb + b]);
      H[b] = v;
      if (v > hmax) hmax = v;
    }
    fr.fill(0);
    fb.fill(0);
    let pk = 0, pe = 0, te = 0;
    for (let b = 0; b < nb; b++) te += H[b] * H[b];
    const thr = hmax * 0.02;
    for (let b = 2; b < nb - 2; b++) {
      const v = H[b];
      if (v < thr || !(v > H[b - 1] && v >= H[b + 1]) || !(v > H[b - 2] && v >= H[b + 2])) continue;
      const a = Math.log(H[b - 1] + 1e-12), c = Math.log(v + 1e-12), d = Math.log(H[b + 1] + 1e-12);
      const den = a - 2 * c + d, off = den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - d) / den)) : 0;
      const hz = (k0 + b + off) * binHz;
      const pos = 36 * Math.log2(hz / 440), wrapped = (pos % 36 + 36) % 36;
      const j0 = Math.floor(wrapped), fracp = wrapped - j0, w = Math.sqrt(v);
      fr[j0 % 36] += w * (1 - fracp);
      fr[(j0 + 1) % 36] += w * fracp;
      if (hz <= BASS_MAX) {
        fb[j0 % 36] += w * (1 - fracp);
        fb[(j0 + 1) % 36] += w * fracp;
      }
      pk++;
      pe += v * v;
    }
    peaksSum += pk;
    tonalNum += pe;
    tonalDen += te;
    hiNum += eHi[f];
    hiDen += frameE[f];
    let sum = 0;
    for (let j = 0; j < 36; j++) sum += fr[j];
    if (sum > 0) {
      const seg = Math.min(SEGMENTS - 1, Math.floor(vi * SEGMENTS / voiced.length));
      for (let j = 0; j < 36; j++) {
        const v = fr[j] / sum;
        allH[j] += v;
        segH[seg][j] += v;
      }
    }
    let sb = 0;
    for (let j = 0; j < 36; j++) sb += fb[j];
    if (sb > 0) for (let j = 0; j < 36; j++) bassH[j] += fb[j] / sb;
  }
  const norm = (v) => {
    let s = 0;
    for (const a of v) s += a;
    return Array.from(v, (a) => s > 0 ? a / s : 0);
  };
  return {
    all: norm(allH),
    bass: norm(bassH),
    segments: segH.map(norm),
    voicedFrames: voiced.length,
    totalFrames: total,
    peaksPerFrame: peaksSum / voiced.length,
    tonalRatio: tonalDen > 0 ? tonalNum / tonalDen : 0,
    energyAbove100: hiDen > 0 ? hiNum / hiDen : 0
  };
}
function tuningOffset(h36) {
  let c = 0, s = 0;
  for (let j = 0; j < 36; j++) {
    const a = 2 * Math.PI * (j % 3) / 3;
    c += h36[j] * Math.cos(a);
    s += h36[j] * Math.sin(a);
  }
  return c === 0 && s === 0 ? 0 : Math.atan2(s, c) / (2 * Math.PI) * 3;
}
function fold12(h36, tuneBins) {
  const out = new Array(12).fill(0);
  for (let j = 0; j < 36; j++) {
    const semi = (j - tuneBins) / 3;
    const lo = Math.floor(semi + 0.5);
    const pc = ((lo + 9) % 12 + 12) % 12;
    out[pc] += h36[j];
  }
  return out;
}

// src/engine/key/model.ts
var KEY_MODEL = {
  "version": "key-v1",
  "W": [
    [
      1.61624,
      -3.30827,
      1.14538,
      -1.51847,
      1.46483,
      -1.07925,
      -0.58228,
      2.6835,
      -1.17969,
      -1.23016,
      -0.5581,
      0.75386
    ],
    [
      1.54157,
      -1.81997,
      0.16367,
      0.95329,
      -1.48897,
      -0.51565,
      -0.73737,
      2.6581,
      -0.87964,
      -1.29386,
      1.32143,
      -0.72383
    ]
  ],
  "V": [
    [
      0.77988,
      -0.27582,
      -0.56911,
      -0.32702,
      -0.04451,
      0.57109,
      -0.70428,
      0.08529,
      -0.06512,
      0.27134,
      -0.78474,
      -0.18445
    ],
    [
      0.95979,
      -0.14081,
      -0.65668,
      0.08921,
      0.38752,
      -0.20162,
      -0.54262,
      -0.02927,
      0.03452,
      -0.34517,
      -0.42638,
      -0.03321
    ]
  ],
  "bias": [
    -0.06653,
    0.06653
  ],
  "calibration": {
    "w": [
      0.80541,
      0.08988,
      0.70939,
      -0.01019,
      -1.43428
    ],
    "b": 0.45485
  },
  "sureAt": 0.7,
  "checkAt": 0.47,
  "gate": {
    "minVoicedFrames": 8,
    "minEnergyAbove100": 0.05,
    "minPeaksPerFrame": 3,
    "minTonalRatio": 0.2
  }
};

// src/engine/key/classify.ts
var PITCH_NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
var CAM_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
var CAM_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];
var camelotOf = (tonic, mode) => mode === "major" ? CAM_MAJOR[tonic] + "B" : CAM_MINOR[tonic] + "A";
var sigmoid = (z) => 1 / (1 + Math.exp(-z));
function scoreHypotheses(all12, bass12, m) {
  const s = new Array(24).fill(0);
  for (let mode = 0; mode < 2; mode++) for (let t = 0; t < 12; t++) {
    let v = m.bias[mode];
    for (let i = 0; i < 12; i++) v += m.W[mode][i] * all12[(i + t) % 12] * 12 + m.V[mode][i] * bass12[(i + t) % 12] * 12;
    s[mode * 12 + t] = v;
  }
  return s;
}
var softmax = (s) => {
  const mx = Math.max(...s);
  const e = s.map((v) => Math.exp(v - mx));
  const z = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / z);
};
function foldFeatures(f) {
  const tune = tuningOffset(f.all);
  return { all12: fold12(f.all, tune), bass12: fold12(f.bass, tune), tune };
}
function confidenceInputs(f, p, segAgree) {
  const sorted = [...p].sort((a, b) => b - a);
  const ent = -p.reduce((a, v) => a + (v > 1e-12 ? v * Math.log(v) : 0), 0) / Math.log(24);
  return [Math.log(sorted[0] / (1 - Math.min(sorted[0], 1 - 1e-9))), Math.log((sorted[0] + 1e-9) / (sorted[1] + 1e-9)), segAgree, f.tonalRatio, 1 - ent];
}
function calibrate(x, m) {
  let z = m.calibration.b;
  for (let i = 0; i < x.length; i++) z += m.calibration.w[i] * x[i];
  return sigmoid(z);
}
function detectKey2(samples, sampleRate, model = KEY_MODEL) {
  return keyFromFeatures(extractKeyFeatures(samples, sampleRate), model);
}
function keyFromFeatures(f, model = KEY_MODEL) {
  const g = model.gate;
  const base = { alternatives: [], tuningCents: 0, modelVersion: model.version };
  const ev = (reason, seg = 0) => ({ reason, segmentAgreement: seg, tonalRatio: f.tonalRatio, peaksPerFrame: f.peaksPerFrame, energyAbove100: f.energyAbove100, voicedFrames: f.voicedFrames });
  if (f.voicedFrames < g.minVoicedFrames) return { ...base, key: null, confidence: 0, verdict: "no key", evidence: ev("too short or silent") };
  if (f.energyAbove100 < g.minEnergyAbove100) return { ...base, key: null, confidence: 0, verdict: "no key", evidence: ev("no pitched content above 100 Hz (sub-bass only)") };
  if (f.peaksPerFrame < g.minPeaksPerFrame) return { ...base, key: null, confidence: 0, verdict: "no key", evidence: ev("too few spectral peaks to hold a key") };
  if (f.tonalRatio < g.minTonalRatio) return { ...base, key: null, confidence: 0, verdict: "no key", evidence: ev("noise-like spectrum, no tonal content") };
  const { all12, bass12, tune } = foldFeatures(f);
  const p = softmax(scoreHypotheses(all12, bass12, model));
  const order = p.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
  const cand = ([v, i]) => {
    const mode = i >= 12 ? "minor" : "major", t = i % 12;
    return { tonic: t, mode, name: `${PITCH_NAMES[t]} ${mode}`, camelot: camelotOf(t, mode), prob: v };
  };
  let agree = 0, used = 0;
  for (const seg of f.segments) {
    if (seg.every((v) => v === 0)) continue;
    const ps = scoreHypotheses(fold12(seg, tune), bass12, model);
    const bi = ps.indexOf(Math.max(...ps));
    used++;
    if (bi === order[0][1]) agree++;
  }
  const segAgree = used ? agree / used : 0;
  const confidence = calibrate(confidenceInputs(f, p, segAgree), model);
  const verdict = confidence >= model.sureAt ? "sure" : confidence >= model.checkAt ? "check" : "not sure";
  return {
    key: cand(order[0]),
    confidence,
    verdict,
    alternatives: order.slice(1, 4).map(cand),
    tuningCents: Math.round(tune * 33.3),
    evidence: ev(verdict === "not sure" ? "weak or conflicting key evidence" : "tonal evidence found", segAgree),
    modelVersion: model.version
  };
}

// src/engine/genre/features.ts
var GENRE_FEATURE_VERSION = "genre-feat-v1";
var N3 = 2048;
var HOP4 = 512;
var NMEL = 24;
var MAXSEC = 120;
var LAGS = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1, 2, 3, 4, 8];
var melEdges = (() => {
  const mel = (f) => 2595 * Math.log10(1 + f / 700), inv = (m) => 700 * (10 ** (m / 2595) - 1);
  const lo = mel(30), hi = mel(10500);
  return Array.from({ length: NMEL + 2 }, (_, i) => inv(lo + (hi - lo) * i / (NMEL + 1)));
})();
function extractGenreFeatures(input, sr) {
  let x = toKeyRate(input, sr);
  if (x.length > MAXSEC * KEY_SR) {
    const s = Math.floor((x.length - MAXSEC * KEY_SR) / 2);
    x = x.subarray(s, s + MAXSEC * KEY_SR);
  }
  const frames = Math.floor((x.length - N3) / HOP4) + 1;
  if (frames < 200) return null;
  const fft3 = new FFT(N3), re = new Float64Array(N3), im = new Float64Array(N3), win = new Float64Array(N3);
  for (let i = 0; i < N3; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N3 - 1));
  const binHz = KEY_SR / N3, half = N3 / 2;
  const melW = [];
  for (let m = 0; m < NMEL; m++) {
    const a = melEdges[m], b = melEdges[m + 1], c = melEdges[m + 2], row = [];
    for (let k = 1; k < half; k++) {
      const f = k * binHz;
      const w = f <= a || f >= c ? 0 : f < b ? (f - a) / (b - a) : (c - f) / (c - b);
      if (w > 0) row.push([k, w]);
    }
    melW.push(row);
  }
  const melLog = new Float32Array(frames * NMEL), lowE = new Float32Array(frames), midE = new Float32Array(frames), highE = new Float32Array(frames);
  const cen = new Float32Array(frames), roll = new Float32Array(frames), flat = new Float32Array(frames), rms = new Float32Array(frames);
  const kLow = Math.floor(150 / binHz), kMid = Math.floor(2500 / binHz);
  const prev = new Float64Array(half);
  const flux = { all: new Float32Array(frames), low: new Float32Array(frames), mid: new Float32Array(frames), high: new Float32Array(frames) };
  for (let f = 0; f < frames; f++) {
    const s = f * HOP4;
    let e = 0;
    for (let i = 0; i < N3; i++) {
      const v = x[s + i];
      re[i] = v * win[i];
      im[i] = 0;
      e += v * v;
    }
    rms[f] = Math.sqrt(e / N3);
    fft3.transform(re, im);
    let sum = 0, wsum = 0, logSum = 0, cnt = 0, fl = 0, fLo = 0, fMi = 0, fHi = 0, eL = 0, eM = 0, eH = 0;
    const mags = new Float64Array(half);
    for (let k = 1; k < half; k++) {
      const p = re[k] * re[k] + im[k] * im[k], m = Math.sqrt(p);
      mags[k] = m;
      sum += p;
      wsum += p * k * binHz;
      logSum += Math.log(p + 1e-12);
      cnt++;
      const lm = Math.log1p(m * 20), lp = Math.log1p(prev[k] * 20), d = Math.max(0, lm - lp);
      fl += d;
      if (k < kLow) {
        fLo += d;
        eL += p;
      } else if (k < kMid) {
        fMi += d;
        eM += p;
      } else {
        fHi += d;
        eH += p;
      }
    }
    for (let k = 1; k < half; k++) prev[k] = mags[k];
    cen[f] = sum > 0 ? wsum / sum : 0;
    let acc = 0, ro = 0;
    for (let k = 1; k < half; k++) {
      acc += mags[k] * mags[k];
      if (acc >= 0.85 * sum) {
        ro = k * binHz;
        break;
      }
    }
    roll[f] = ro;
    flat[f] = Math.exp(logSum / cnt) / (sum / cnt + 1e-12);
    for (let m = 0; m < NMEL; m++) {
      let v = 0;
      for (const [k, w] of melW[m]) v += w * mags[k] * mags[k];
      melLog[f * NMEL + m] = Math.log10(v + 1e-10);
    }
    flux.all[f] = fl;
    flux.low[f] = fLo;
    flux.mid[f] = fMi;
    flux.high[f] = fHi;
    lowE[f] = eL;
    midE[f] = eM;
    highE[f] = eH;
  }
  const mean = (a) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i];
    return s / a.length;
  };
  const std = (a, m = mean(a)) => {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2;
    return Math.sqrt(s / a.length);
  };
  const names = [], values = [], add = (n, v) => {
    names.push(n);
    values.push(Number.isFinite(v) ? v : 0);
  };
  const globalLevel = (() => {
    let s = 0;
    for (let i = 0; i < melLog.length; i++) s += melLog[i];
    return s / melLog.length;
  })();
  for (let m = 0; m < NMEL; m++) {
    const col = new Float32Array(frames);
    for (let f = 0; f < frames; f++) col[f] = melLog[f * NMEL + m];
    const mu = mean(col);
    add(`melMean${m}`, mu - globalLevel);
    add(`melStd${m}`, std(col, mu));
  }
  add("centroidMean", mean(cen) / 1e3);
  add("centroidStd", std(cen) / 1e3);
  add("rolloffMean", mean(roll) / 1e3);
  add("flatnessMean", mean(flat));
  const tot = mean(lowE) + mean(midE) + mean(highE) + 1e-12;
  add("lowShare", mean(lowE) / tot);
  add("midShare", mean(midE) / tot);
  add("highShare", mean(highE) / tot);
  const rm = mean(rms);
  add("rmsLogMean", Math.log10(rm + 1e-6));
  add("rmsCv", std(rms, rm) / (rm + 1e-9));
  let pk = 0;
  for (let i = 0; i < frames; i++) if (rms[i] > pk) pk = rms[i];
  add("crest", pk / (rm + 1e-9));
  const fps = KEY_SR / HOP4, maxLag = Math.floor(fps * 6);
  const ac = (e) => {
    const m = mean(e), z = Float32Array.from(e, (v) => v - m);
    const out = new Float64Array(maxLag + 1);
    let a0 = 0;
    for (let i = 0; i < z.length; i++) a0 += z[i] * z[i];
    if (a0 <= 0) return out;
    for (let l = 0; l <= maxLag; l++) {
      let s = 0;
      for (let i = 0; i + l < z.length; i++) s += z[i] * z[i + l];
      out[l] = s / a0;
    }
    return out;
  };
  const acAll = ac(flux.all), acLow = ac(flux.low), acMid = ac(flux.mid), acHigh = ac(flux.high);
  let bestL = 0, bestS = -1e9;
  for (let l = Math.floor(fps * 60 / 190); l <= Math.ceil(fps * 60 / 70); l++) {
    const bpm2 = 60 * fps / l, prior = Math.exp(-0.5 * (Math.log2(bpm2 / 125) / 0.55) ** 2);
    const sc = (acAll[l] + 0.5 * (acAll[2 * l] || 0) + 0.25 * (acAll[4 * l] || 0)) * prior;
    if (sc > bestS) {
      bestS = sc;
      bestL = l;
    }
  }
  let lag = bestL;
  if (bestL > 1 && bestL < maxLag) {
    const a = acAll[bestL - 1], b = acAll[bestL], c = acAll[bestL + 1], d = a - 2 * b + c;
    if (d < 0) lag = bestL + 0.5 * (a - c) / d;
  }
  const bpm = 60 * fps / lag, at = (a, beats) => {
    const l = lag * beats, i = Math.floor(l), fr = l - i;
    return i + 1 <= maxLag ? a[i] * (1 - fr) + a[i + 1] * fr : 0;
  };
  add("log2bpm", Math.log2(bpm / 125));
  add("tempoStrength", acAll[bestL]);
  for (const [bn, a] of [["all", acAll], ["low", acLow], ["mid", acMid], ["high", acHigh]]) for (const L of LAGS) add(`ac_${bn}_${L.toFixed(2)}`, at(a, L));
  const fm = (e) => mean(e);
  add("fluxLow", fm(flux.low));
  add("fluxMid", fm(flux.mid));
  add("fluxHigh", fm(flux.high));
  add("fluxAll", fm(flux.all));
  add("fluxLowCv", std(flux.low) / (fm(flux.low) + 1e-9));
  add("fluxHighCv", std(flux.high) / (fm(flux.high) + 1e-9));
  const lowSorted = Float32Array.from(lowE).sort();
  add("lowSustain", lowSorted[Math.floor(frames * 0.3)] / (mean(lowE) + 1e-12));
  const stats = {};
  names.forEach((n, i) => stats[n] = values[i]);
  return { names, values, bpm, tempoStrength: acAll[bestL], stats };
}

// src/engine/genre/model.ts
var GENRE_MODEL = { "version": "genre-v1", "featureVersion": "genre-feat-v1", "classes": ["breaks", "chill_out", "deep_house", "drum_and_bass", "dubstep", "electro_house", "electronica", "house", "indie_dance_nu_disco", "minimal", "progressive_house", "tech_house", "techno", "trance"], "featureNames": ["melMean0", "melStd0", "melMean1", "melStd1", "melMean2", "melStd2", "melMean3", "melStd3", "melMean4", "melStd4", "melMean5", "melStd5", "melMean6", "melStd6", "melMean7", "melStd7", "melMean8", "melStd8", "melMean9", "melStd9", "melMean10", "melStd10", "melMean11", "melStd11", "melMean12", "melStd12", "melMean13", "melStd13", "melMean14", "melStd14", "melMean15", "melStd15", "melMean16", "melStd16", "melMean17", "melStd17", "melMean18", "melStd18", "melMean19", "melStd19", "melMean20", "melStd20", "melMean21", "melStd21", "melMean22", "melStd22", "melMean23", "melStd23", "centroidMean", "centroidStd", "rolloffMean", "flatnessMean", "lowShare", "midShare", "highShare", "rmsLogMean", "rmsCv", "crest", "log2bpm", "tempoStrength", "ac_all_0.25", "ac_all_0.33", "ac_all_0.50", "ac_all_0.67", "ac_all_0.75", "ac_all_1.00", "ac_all_2.00", "ac_all_3.00", "ac_all_4.00", "ac_all_8.00", "ac_low_0.25", "ac_low_0.33", "ac_low_0.50", "ac_low_0.67", "ac_low_0.75", "ac_low_1.00", "ac_low_2.00", "ac_low_3.00", "ac_low_4.00", "ac_low_8.00", "ac_mid_0.25", "ac_mid_0.33", "ac_mid_0.50", "ac_mid_0.67", "ac_mid_0.75", "ac_mid_1.00", "ac_mid_2.00", "ac_mid_3.00", "ac_mid_4.00", "ac_mid_8.00", "ac_high_0.25", "ac_high_0.33", "ac_high_0.50", "ac_high_0.67", "ac_high_0.75", "ac_high_1.00", "ac_high_2.00", "ac_high_3.00", "ac_high_4.00", "ac_high_8.00", "fluxLow", "fluxMid", "fluxHigh", "fluxAll", "fluxLowCv", "fluxHighCv", "lowSustain"], "mean": [1.5601, 1.0063, 0.9949, 0.7602, 0.7931, 0.6928, 0.6255, 0.6895, 0.4961, 0.7016, 0.3973, 0.7097, 0.291, 0.7188, 0.2061, 0.7302, 0.1162, 0.7404, 0.0465, 0.7524, -0.042, 0.768, -0.1145, 0.7816, -0.1789, 0.8016, -0.242, 0.8189, -0.2953, 0.8395, -0.3377, 0.8661, -0.3759, 0.899, -0.4294, 0.937, -0.476, 0.9843, -0.5112, 1.0329, -0.5334, 1.0736, -0.5751, 1.1122, -0.6475, 1.1547, -0.7679, 1.2021, 0.7852, 0.7166, 1.4186, 0.0448, 0.6651, 0.2805, 0.0543, -0.6192, 0.4567, 2.1827, -0.0127, 0.6032, 0.0623, -0.0753, 0.3915, -0.0558, 0.1005, 0.5708, 0.6066, 0.5026, 0.6171, 0.5631, -0.0218, -0.0715, 0.1051, -0.0498, 0.0403, 0.3317, 0.3635, 0.2957, 0.4388, 0.4321, 0.0719, -0.0963, 0.3111, -0.077, 0.1213, 0.4809, 0.5172, 0.4201, 0.5479, 0.5095, 0.0552, -0.0605, 0.3738, -0.0409, 0.0923, 0.5693, 0.6067, 0.5002, 0.617, 0.561, 3.4301, 66.0442, 223.977, 293.4513, 1.0248, 0.9065, 0.1713], "sd": [0.6169, 0.4223, 0.5037, 0.3048, 0.4775, 0.2839, 0.4218, 0.2755, 0.387, 0.2699, 0.3623, 0.2733, 0.329, 0.2803, 0.3092, 0.2869, 0.2821, 0.2938, 0.2666, 0.3021, 0.2517, 0.3074, 0.245, 0.3127, 0.2362, 0.3234, 0.2258, 0.3374, 0.2215, 0.35, 0.2336, 0.3657, 0.2448, 0.3798, 0.2673, 0.3954, 0.2992, 0.413, 0.3275, 0.4294, 0.363, 0.4444, 0.3944, 0.4613, 0.4242, 0.4782, 0.4631, 0.4928, 0.3519, 0.3111, 0.7505, 0.0296, 0.1593, 0.1414, 0.0419, 0.1112, 0.1386, 0.4838, 0.1422, 0.1718, 0.197, 0.1897, 0.2709, 0.2045, 0.1996, 0.1632, 0.1677, 0.1669, 0.1628, 0.1547, 0.0951, 0.0853, 0.1398, 0.0953, 0.1308, 0.187, 0.1965, 0.1787, 0.1922, 0.1697, 0.183, 0.1531, 0.2373, 0.1685, 0.1955, 0.1651, 0.1613, 0.1602, 0.166, 0.1518, 0.1963, 0.1907, 0.2628, 0.2048, 0.1975, 0.1696, 0.1734, 0.1728, 0.166, 0.1577, 0.4254, 5.7755, 29.9009, 34.1215, 0.2128, 0.3227, 0.1831], "W": [[0.0863, 0.3726, 0.0936, 0.3192, -0.013, -0.3922, 0.1205, -0.1161, 0.0885, 0.5282, -0.2178, 0.2232, -0.2661, -0.0405, 0.2569, -0.1539, -0.1764, -0.0951, -0.105, 0.2686, 0.1222, 0.1923, -0.1535, 0.1499, -0.3363, 0.1223, 0.387, -0.2365, 0.3229, -0.2389, 0.7712, -0.2278, 0.2684, -0.1555, 79e-4, 0.1561, -0.4446, 0.1457, -0.2031, 0.1483, -0.067, -0.0179, -0.1002, -0.3393, 0.0659, -0.4254, -0.214, -0.5004, -0.2381, -0.1872, -0.1492, 0.4933, -0.2654, 0.2292, 0.2919, -0.5739, -0.279, -0.2069, 0.1216, -0.0716, -0.2185, 0.012, 0.4639, 0.1358, 0.3041, -0.1155, 0.0977, 0.1774, 0.2201, 0.6136, 0.2664, -0.0908, 0.3654, -0.4085, -0.7865, -0.8738, -0.5754, -0.5642, -0.4816, -0.1134, 0.2762, 0.2704, -0.4056, 0.6554, 0.5773, -0.3834, -0.3367, 0.2568, -0.2878, 0.23, -0.1558, 0.1354, 0.7864, 0.1821, 0.3139, -0.0254, 0.0847, 0.1702, 0.2078, 0.6435, 0.0129, 0.5471, 0.1542, 0.2278, -0.1381, 0.7461, -0.0119], [0.2837, -0.2478, 0.1376, 0.1664, 0.583, 0.6742, -0.3761, 0.4202, -0.2779, -0.3452, 0.5384, -0.3473, 0.1669, 0.0985, 0.2801, 0.2239, 0.2525, -0.2019, -0.8152, -0.2734, 0.1203, 8e-3, -0.2459, 0.2663, -0.3666, -0.01, -0.5157, -0.1413, -0.0713, -56e-4, 0.0245, 0.2231, 0.1483, 0.0827, -0.1153, -0.1929, -0.3211, -0.3281, -0.5629, -0.1118, -0.1619, -0.3012, -0.1924, -0.2341, 0.4155, -0.0669, 0.062, 0.0769, 68e-4, 0.2915, 0.0227, -0.4355, 0.2841, -0.2294, -0.3037, -0.3197, 0.0897, 0.285, -0.741, -0.0471, 0.2868, -0.039, 0.1631, -0.0568, -0.0174, -0.0845, 0.3317, -0.2792, 0.0295, 0.0984, 0.215, 0.1838, 0.7578, -0.259, -0.5061, 0.0506, -1.567, 0.0418, -0.2294, -0.4188, -0.0287, 0.1988, 0.2924, 0.1582, -0.0923, 0.1965, 0.0314, -12e-4, -0.0102, 0.3422, 0.2559, -0.1531, 0.1891, -0.165, -0.0434, -0.3584, 0.2853, -0.4738, -64e-4, 0.016, -0.539, -0.2404, -0.1779, -0.2027, 0.0279, -0.072, -0.4573], [-0.0531, -0.1816, 0.258, -0.465, -0.033, 0.1623, 0.0857, -0.1323, 0.0244, -0.1425, 0.111, -0.1146, 0.0922, -0.4362, -0.4317, -0.144, 0.5941, 0.4956, -0.2434, 0.617, -0.4238, -48e-4, 0.2413, -0.0531, -0.8305, 0.305, 0.4079, 0.1713, 0.0467, -0.2847, 0.1521, -0.5885, 0.0381, -0.3251, -0.4884, 0.1527, -0.1607, 0.072, 0.0337, 0.1828, 0.2794, 0.0755, 0.2856, 0.0177, -0.2076, -0.1617, -0.0618, -0.0355, 0.5873, 0.0343, 0.0961, -0.4274, -0.1044, 0.1948, -0.2529, -0.4409, 0.3853, 56e-4, -0.2122, -0.3418, -0.1618, -0.1432, 0.2217, 0.0261, 0.0876, -0.1341, 0.1629, 0.1917, 0.2565, 0.1963, -0.1844, -0.2523, -0.4171, -0.0145, 0.4, 0.0328, 0.1999, 0.175, 0.0579, -0.1078, -0.6942, 0.0884, -0.2091, 0.1619, 0.2939, 0.2288, 0.0636, 0.5371, -0.4331, -0.2522, 0.0213, -0.1855, 0.084, -0.0783, 0.0463, -0.3062, 0.0195, 0.0775, 0.471, 0.3841, -0.1166, 0.1449, 0.2479, 0.2403, 0.371, 0.3039, -47e-4], [-0.45, 0.1675, -0.4003, 0.253, 0.0228, 0.192, 0.2986, -0.267, -0.0394, -0.3068, -0.4979, -0.0706, -0.1454, -0.0238, 0.2679, 0.1751, -0.2337, 0.1537, -0.2347, 0.0923, -0.0744, -0.1851, -0.0758, -0.2637, -0.4028, -0.1655, 0.0488, -0.3438, 0.3291, 0.0203, 0.2888, -0.055, 0.1923, 84e-4, 0.3514, 0.0877, 0.4397, 0.0664, 0.4167, 0.065, 0.1379, 0.0456, 0.277, 0.2562, 0.1732, 0.5449, -0.065, 0.6429, -0.241, -0.3225, -0.4255, 0.0461, -0.1409, 0.1291, 0.117, 0.7878, 0.4659, -0.421, 0.1216, 0.3278, 0.0615, -0.1787, -0.1832, 0.3897, -0.1288, 0.2865, -0.4373, -0.0815, 0.1733, -0.293, 0.4783, -0.0959, 0.3091, 0.3165, 0.2756, -0.0613, -0.5492, -0.6501, -0.2174, 0.2043, -0.2512, -0.0306, -0.2222, 0.7147, -0.1732, 0.1259, -0.393, -0.3933, -0.0845, 0.2654, 0.1246, -0.1232, -0.2127, 0.3776, -0.0868, 0.3003, -0.404, -0.0238, 0.2412, -0.3144, 0.0735, -0.042, -0.4574, -0.407, 0.013, 0.216, 0.568], [0.0221, -5e-4, -0.4514, 0.321, -33e-4, 0.1819, -0.2679, -0.2084, -0.0789, -0.1372, 0.1477, -2e-3, -0.388, -0.0834, -0.1643, 0.149, 0.1014, 0.0828, 0.3966, -0.0416, 0.1917, 0.1676, 0.4266, 0.196, 0.2271, 0.1356, -0.024, 0.2849, -0.0308, 0.192, -0.3202, 0.1714, -0.4316, 0.1338, 0.2478, -0.0717, 0.0929, -0.1181, -0.0439, -0.1164, 0.2048, -0.0393, 0.3014, -0.0798, 0.0709, -0.112, 0.0726, 0.0532, -0.2094, -0.2735, 0.0329, -0.1896, 0.1532, -0.3559, 0.6238, 0.3014, 0.1578, -0.3307, 0.0898, -0.3581, 0.0262, 0.2513, 0.0553, -0.4229, -0.2565, -0.2979, -0.0215, 0.1091, -0.1443, -0.1633, -0.154, 0.5297, -0.056, 17e-4, -0.5955, -0.0677, -0.029, -0.3104, -0.8564, -0.3341, -0.3113, 0.1937, -0.1297, -0.6495, -0.7918, -0.686, 0.3454, -0.2524, 0.023, -0.2726, 0.1432, 0.2716, 0.1408, -0.3669, -0.1158, -0.4113, -0.2729, 0.0214, -0.1934, -0.1991, -0.144, -0.8443, 0.0474, -0.1036, 0.636, 0.4843, -0.1953], [0.1817, -0.3151, 82e-4, -71e-4, -0.4646, -0.2685, -0.4413, 0.1296, -0.079, 0.2632, 0.0142, 0.041, 0.3056, 0.4077, 0.0662, 61e-4, -0.2188, -0.0382, 0.6017, -0.2181, -0.0332, -0.1448, -0.2358, -0.1966, 0.2579, 0.1712, 0.0861, 0.2193, 0.1376, 0.0942, 0.1194, 0.1775, -0.6325, -0.2149, -0.1362, -0.0166, 0.2148, 0.2719, 0.1694, -0.1592, 0.2884, -0.0947, -0.2443, 0.0522, -0.1557, 0.4827, 0.3326, 0.3104, 0.0441, -0.0333, 0.3685, 0.4048, -0.0764, 0.1993, -0.3065, 0.8483, 0.0686, 0.1319, 0.4124, -0.0301, -0.0706, 0.0368, -0.1431, -0.0787, -0.0487, 0.1009, -0.3321, -0.1914, -0.0778, -0.1098, 0.4243, 25e-4, -0.1005, 0.0565, -0.3102, 0.32, 0.3891, 0.3809, -0.2243, 42e-4, 0.3222, 0.2214, -0.3724, 0.0105, 0.2291, 0.3857, -0.153, -0.3308, -0.0876, 0.3422, -0.0876, -0.094, -0.01, -0.1792, -0.0857, 0.1826, -0.1342, -0.0299, -0.0149, -0.2526, 0.2532, -0.162, -0.0242, -0.0456, 0.0304, -0.5134, -0.2765], [0.7402, 0.7668, -0.3026, 0.6725, -86e-4, -0.1612, 0.3562, 0.1331, -0.4105, -0.0593, 0.0906, -0.1091, 0.4717, 0.5181, -0.1572, -0.2695, -0.0159, -0.2152, 0.1995, -0.7733, -0.394, 0.0119, -0.0421, -0.1069, 0.1512, -0.355, -0.2512, 0.3074, -0.3871, 0.0516, -0.1741, -0.1512, 0.0691, -0.5252, 0.1991, -0.1737, -0.1193, 0.3873, 0.1711, 0.1839, -0.0512, 0.5097, -0.3128, 0.1996, -0.3131, -0.3019, -0.0822, -0.5514, 0.0696, 0.012, 0.3172, -0.4251, -0.2878, 0.1531, 0.5949, -44e-4, -0.1728, -0.737, -0.1402, -0.2322, 0.2924, 0.1465, -0.103, 0.0369, -0.1969, 0.0133, -0.0534, -0.2064, -0.2507, -0.2067, -0.6993, 0.2551, -58e-4, -0.5068, 0.2898, 0.3562, -0.7428, -0.0643, 0.4179, -0.1966, 0.3788, 0.0358, 0.1497, -0.0375, 0.1383, 0.2731, -0.4781, -0.402, 0.2377, 0.499, 0.4236, 0.1764, -0.0494, 0.0339, -0.1601, 0.2756, 0.2644, 0.0249, -0.2694, -0.3546, 0.5752, -0.7832, -0.0429, -0.1626, -0.249, 0.8524, 0.4194], [-0.1501, -0.0613, -0.042, -0.8628, -0.2041, 0.0898, -0.2201, 0.1984, -0.0277, -0.0914, -0.1162, 0.48, 0.1564, 0.0818, 0.0429, -0.0205, -0.0986, -0.0235, 0.3706, -0.1112, -0.0694, -0.1087, 0.2866, 0.1733, 0.0896, 0.0402, -0.5615, 0.1731, 0.3333, -0.047, 0.2648, -0.2425, -0.0144, 0.14, -0.3138, -0.0316, -0.1763, -0.1429, -0.0429, 0.2329, 0.0515, 0.2587, 0.4693, -0.1912, 0.2768, -0.243, -0.062, -0.0275, 0.0225, 97e-4, -0.0345, -0.4559, -0.6038, 0.6662, 0.1505, -0.0657, -0.5146, 0.3399, 0.019, 0.0995, -0.1077, 0.2313, 0.1187, 0.178, -0.0287, 0.045, 0.1092, 0.2791, 0.2611, 0.1584, -0.189, -0.9752, -0.519, -0.3536, 0.2148, 42e-4, 0.4716, 0.3678, -0.4422, 0.9568, -0.3435, -0.2079, -0.114, -0.0286, -0.0801, -0.5074, -0.2493, -0.3996, 0.3467, -0.0975, -16e-4, 0.1603, -86e-4, 0.1278, 0.1272, -0.0339, 0.0661, 0.2155, 0.0956, 0.048, 0.2625, -0.1517, 0.3431, 0.278, 0.39, -0.073, -0.2656], [-0.5276, -0.3045, 0.3488, 0.4202, 0.056, -0.2196, -0.5241, -0.4179, 0.5542, -0.4156, 0.4572, 37e-4, 0.87, 0.3556, -0.0807, 0.154, -0.4117, -0.1255, -0.4435, -0.4348, 0.3531, -0.1678, -97e-4, 0.2712, 0.324, -0.2065, -0.3834, 0.0582, 0.515, 0.1756, -0.1131, 0.3325, 0.1217, 0.9178, 0.0436, -0.1708, -0.318, -0.1723, -0.0441, -0.3646, 0.145, -0.3944, -0.5612, 0.3126, -0.1611, 0.2113, 0.1689, -0.3017, -0.0258, 0.4261, 0.3072, -0.2417, 0.0884, -53e-4, -0.3179, -0.1244, 0.3004, 0.3214, -0.618, 0.0383, -0.2298, 0.1382, -0.0213, -0.1598, -0.1362, -0.1008, 0.3778, 0.0826, -0.1919, -0.1778, -0.1149, 0.0869, -0.3548, -0.9663, -0.194, -0.3384, 0.5599, -0.1585, 0.211, 0.0391, 0.5255, -0.3141, 0.6946, -0.6059, 0.2284, -0.2485, 0.1362, 0.0363, -0.2015, -0.0603, -0.2446, 0.1629, 0.0158, -0.0712, -0.0888, -0.1205, 0.4113, -0.0669, -0.2678, -0.2331, -0.3499, 0.1221, 0.5126, 0.4654, 0.4852, -0.8571, 0.8851], [-0.1963, -0.0345, 0.0146, 0.0897, 0.0551, 0.1513, 0.1391, 0.4437, 0.068, 0.114, 0.326, -0.1748, 0.1415, -0.0337, -0.3928, -0.1742, 0.1217, -0.0588, -0.3127, -0.0354, -0.2176, 0.0241, -0.0121, 0.2904, 0.2649, 0.2991, 0.4243, 0.2653, -0.3621, 0.1441, -0.6038, 0.0697, 0.0605, -0.2017, 0.7964, -0.2256, 0.721, -0.0868, 0.5163, -0.135, -0.4103, 0.0161, -0.3763, 0.2549, -0.3565, 0.0298, -0.0667, 0.4204, 0.0775, -0.0934, -0.1137, -0.3583, 0.4704, -0.5467, 0.0561, -0.6341, -0.4162, -0.635, 0.1309, 0.3669, 0.0202, -0.0488, -0.3156, -0.1191, -0.0948, 0.22, -0.0312, -0.2164, -0.1233, -0.0881, -0.2169, -0.1656, 0.2305, 0.5733, 0.2222, 0.3641, 0.8069, 0.2489, 0.0324, 0.0339, 0.1268, 0.1847, 0.7003, 0.2317, 0.0292, 0.2567, -0.0373, -0.1901, 0.0956, 0.0865, -0.1205, -0.2876, -0.2277, -0.4358, -0.2542, 0.0383, -0.1055, -0.3565, -0.1064, -0.117, -0.0912, 1.3648, -0.3569, -0.0613, -0.3937, 0.7975, -0.3067], [-0.2896, 0.1998, -0.1078, -0.3345, 0.1581, -0.1501, 0.1375, 0.29, 13e-4, -0.2233, 0.1189, -0.4058, 0.2731, -0.1034, 0.1527, 0.1269, -0.0637, -0.1353, -0.0759, 0.3728, 0.4613, 0.0626, -0.0364, -0.0282, -0.0656, 0.0293, 0.2937, -0.1384, -0.1191, -0.0353, -0.0236, 0.1269, -0.0887, 0.0646, -0.4064, 0.1698, 0.2501, 0.0323, 0.0628, 0.1728, -0.0818, -0.4004, -0.1656, -0.2179, -0.1541, -0.1525, 0.0568, 0.265, 0.0856, 0.1714, -0.2155, 0.6205, 66e-4, 0.0175, -0.08, 0.6107, 0.2585, 0.2146, 0.4964, 0.2254, -0.1845, -0.0252, 0.081, 0.1242, 0.2315, 0.2282, -0.3512, -0.0523, -0.3597, -0.2418, -0.2791, 0.2667, 0.1693, 0.1694, 0.5926, 0.2965, -0.1296, 0.3649, 0.1349, -0.2315, -0.1119, -0.1171, 0.015, 0.027, 0.2545, 0.2397, 0.4461, 0.1535, 0.2189, -0.0671, -0.2327, 0.1519, 0.2592, 0.2665, 0.2622, 0.4042, -0.2562, 0.0683, -0.177, -0.107, 0.185, -0.5739, 0.1995, 0.0801, 0.0576, -0.6049, -0.1277], [0.3917, 0.0939, 0.4033, -0.1701, 0.3517, -0.17, -0.5439, 0.0152, -0.0808, 0.0713, -0.1903, -0.1476, -0.5703, -0.2742, -0.2578, 0.2177, 0.0619, 0.1889, 0.4626, 0.357, -0.4283, 0.2942, 0.0351, -0.2792, 0.1142, -0.126, 0.1219, -0.2539, -0.2338, 0.1021, -0.1655, 0.1237, 0.2834, -0.3905, -0.5737, -0.2082, -0.2658, 0.0148, -0.1993, 0.0352, 0.0342, 0.3006, 0.3043, -0.0403, 0.1309, 0.0975, 0.0424, -0.0327, 0.0438, -0.4147, 0.0487, 0.2786, 0.1565, -0.1544, -0.0731, -0.3443, -0.2418, 0.6996, -0.0385, 0.0416, -0.2871, -0.1604, 0.264, 0.2442, 0.0116, -0.1642, 0.2456, 0.1025, 0.0558, 0.2502, 0.0612, -0.2493, -0.1321, 0.3269, -0.3306, -0.133, 0.4174, -0.1346, 0.5775, -0.1143, -0.0134, -0.7395, 0.1017, -0.4175, 0.0316, -0.2197, 0.6959, -0.1726, -0.3567, -0.4266, -0.3203, 0.0295, 0.1239, 0.3982, 0.0276, -0.1758, -0.0131, 0.1903, 0.1781, 0.3336, 0.2503, 0.827, -0.0107, 0.1344, 2e-4, 0.1697, -0.1205], [0.2562, -0.2032, 0.5621, -0.1173, -0.4849, -0.1995, 0.5831, -0.4094, 0.1778, 0.3698, -0.2852, 0.1193, -0.7385, -0.3595, 0.23, 0.0615, 0.1876, 0.1071, -0.0516, 0.3648, -0.2267, -0.077, -0.429, -0.3223, 0.641, -0.2317, 0.1292, -0.2487, -0.2834, 0.0935, 0.1673, 0.2739, -0.1876, 0.4534, 0.0824, 0.4703, 0.2765, -0.342, -0.1188, -0.318, -0.076, -0.1485, 0.2925, -0.0185, -0.1007, 0.1083, -0.7526, -0.1425, -0.2641, 0.6241, 0.0116, -0.1772, 0.3756, -0.333, -0.303, 0.1903, 0.1376, 0.5001, 0.1159, -0.1579, 0.3628, -0.2191, -0.2195, -0.2969, 0.1642, -0.2684, -0.2231, -0.1796, 0.236, -0.0296, -0.0858, -0.0949, 0.3113, 0.4348, 0.308, 0.1034, 0.7751, 0.1797, 0.8901, 0.2842, 0.0241, 0.4913, -0.3922, 0.118, -0.3325, -0.2465, -0.3145, 0.3972, 0.1695, -0.4953, 0.0481, -0.2642, -0.72, -0.1582, -0.0328, 0.2783, 0.1663, 0.2655, 0.1425, 0.2331, -0.3047, 0.3746, -0.0119, 0.0492, -0.7737, -0.2101, 0.2561], [-0.2904, -0.2528, -0.5208, -0.2839, -0.0141, 0.1067, 0.653, -0.0816, 0.0857, 0.3747, -0.5072, 0.5116, -0.3757, -0.1013, 0.1843, -0.3499, -0.0964, -0.132, 0.2521, -0.1837, 0.6211, -0.0756, 0.2495, -0.1028, -0.0677, -0.0106, -0.1631, -0.1173, -0.1956, -0.2656, -0.3851, -0.2346, 0.1742, 0.0131, 0.3045, 0.06, -0.1902, 0.2022, -0.1481, 0.1866, -0.2913, 0.1915, 0.0229, 0.0257, 0.3122, -0.0126, 0.5694, -0.1763, 0.0416, -0.2443, -0.2656, 0.871, -0.0562, 0.0357, -0.1957, -0.2298, -0.2414, -0.1695, 0.2475, 0.1477, 0.2099, 0.0191, -0.383, -0.0114, 0.1105, 0.2793, 0.1261, 0.26, -0.0845, -0.0136, 0.4772, 0.6011, -0.5636, 0.6278, 0.4195, -0.0438, -0.018, 0.1359, 0.161, -7e-4, 0.1121, -0.2642, -0.1011, -0.3859, -0.3061, 0.6139, 0.2468, 0.7649, 0.3717, -0.0898, 0.1442, 0.033, -0.374, 0.0606, 0.0899, -0.0308, -0.1022, -0.0741, -0.2961, -0.0819, -0.0613, -0.6614, -0.4258, -0.486, -0.4584, -1.2431, -0.3612]], "b": [-0.0689, -2.136, 1.7504, -1.7847, -2.7042, 1.788, 1.3009, 1.5243, 0.7416, -1.3027, 2.3462, 1.1244, 1.2671, 0.0126], "temperature": 2.15, "sureAt": 0.46, "checkAt": 0.26, "secondaryAt": 0.15, "ood": { "meanAbsZ": 1.985, "outFrac": 0.097 } };

// src/engine/genre/taxonomy.ts
var FAMILY_NAMES = { house: "House", techno: "Techno", trance: "Trance", bass: "Bass and Drum and Bass", breaks: "Breaks", downtempo: "Electronica and Downtempo", dance_pop: "Indie Dance and Pop", hard: "Hard Dance", urban: "Hip-Hop, Funk and Reggae", other: "Other" };
var TAXONOMY = [
  { id: "progressive_house", name: "Progressive House", family: "house", beatport: "progressive-house" },
  { id: "tech_house", name: "Tech House", family: "house", beatport: "tech-house" },
  { id: "deep_house", name: "Deep House", family: "house", beatport: "deep-house" },
  { id: "electro_house", name: "Electro House", family: "house", beatport: "electro-house" },
  { id: "house", name: "House", family: "house", beatport: "house" },
  { id: "techno", name: "Techno", family: "techno", beatport: "techno" },
  { id: "minimal", name: "Minimal", family: "techno", beatport: "minimal" },
  { id: "trance", name: "Trance", family: "trance", beatport: "trance" },
  { id: "psy_trance", name: "Psy-Trance", family: "trance", beatport: "psy-trance" },
  { id: "drum_and_bass", name: "Drum and Bass", family: "bass", beatport: "drum-and-bass" },
  { id: "dubstep", name: "Dubstep", family: "bass", beatport: "dubstep" },
  { id: "glitch_hop", name: "Glitch Hop", family: "bass", beatport: "glitch-hop" },
  { id: "breaks", name: "Breaks", family: "breaks", beatport: "breaks" },
  { id: "electronica", name: "Electronica", family: "downtempo", beatport: "electronica" },
  { id: "chill_out", name: "Chill Out", family: "downtempo", beatport: "chill-out" },
  { id: "indie_dance_nu_disco", name: "Indie Dance / Nu Disco", family: "dance_pop", beatport: "indie-dance nu-disco" },
  { id: "pop_rock", name: "Pop / Rock", family: "dance_pop", beatport: "pop rock" },
  { id: "hard_dance", name: "Hard Dance", family: "hard", beatport: "hard-dance" },
  { id: "hardcore_hard_techno", name: "Hardcore / Hard Techno", family: "hard", beatport: "hardcore hard-techno" },
  { id: "hip_hop", name: "Hip-Hop", family: "urban", beatport: "hip-hop" },
  { id: "funk_rnb", name: "Funk / R&B", family: "urban", beatport: "funk r&b" },
  { id: "reggae_dub", name: "Reggae / Dub", family: "urban", beatport: "reggae dub" }
];
var byId = (id) => TAXONOMY.find((g) => g.id === id);
var LEGACY_FAMILY = {
  progressive_house: "house",
  tech_house: "house",
  deep_house: "house",
  electro_house: "house",
  house: "house",
  techno: "techno",
  minimal: "techno",
  hardcore_hard_techno: "techno",
  hard_dance: "techno",
  trance: "trance",
  psy_trance: "trance",
  drum_and_bass: "drum and bass",
  dubstep: "dubstep",
  glitch_hop: "dubstep",
  hip_hop: "hip-hop",
  pop_rock: "pop",
  indie_dance_nu_disco: "pop",
  funk_rnb: "pop",
  breaks: null,
  electronica: null,
  chill_out: null,
  reggae_dub: null
};

// src/engine/genre/classify.ts
var softmax2 = (s) => {
  const m = Math.max(...s), e = s.map((v) => Math.exp(v - m)), z = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / z);
};
function describe(st) {
  const t = [];
  if (st["ac_low_1.00"] > 0.45 && st["ac_low_0.50"] < st["ac_low_1.00"]) t.push("four_on_the_floor");
  if (st["ac_all_0.75"] > 0.25 || st["ac_all_0.67"] > 0.3) t.push("syncopated");
  if (st.lowShare > 0.7) t.push("bass_heavy");
  if (st.highShare > 0.04 && st.centroidMean > 2.5) t.push("bright");
  if (st.centroidMean < 1.3) t.push("dark");
  if (st.lowSustain > 0.6) t.push("sustained_sub");
  if (st.rmsCv < 0.25) t.push("steady_energy");
  else if (st.rmsCv > 0.6) t.push("dynamic");
  if (st.flatnessMean < 2e-3) t.push("tonal");
  if (st.log2bpm > Math.log2(160 / 125)) t.push("fast");
  else if (st.log2bpm < Math.log2(100 / 125)) t.push("slow");
  return t;
}
function classifyFeatures(f, model = GENRE_MODEL) {
  const measured = { bpm: f.bpm, tempoStrength: f.tempoStrength };
  const none2 = () => ({ genre: { primary: null, secondary: [], subgenre: null, familyConfidence: 0, verdict: "unavailable", characteristics: describe(f.stats), evidence: [], classificationVersion: model?.version ?? "none" }, measured });
  if (!model) return none2();
  if (model.featureVersion !== GENRE_FEATURE_VERSION || model.featureNames.length !== f.values.length) throw new Error("genre model and feature extractor versions differ");
  const z = f.values.map((v, i) => Math.max(-6, Math.min(6, (v - model.mean[i]) / (model.sd[i] || 1))));
  const meanAbsZ = z.reduce((a, v) => a + Math.abs(v), 0) / z.length, outFrac = z.filter((v) => Math.abs(v) > 4).length / z.length;
  const fullBand = f.stats.midShare + f.stats.highShare >= 0.02;
  if (meanAbsZ > model.ood.meanAbsZ || outFrac > model.ood.outFrac || !fullBand) {
    const r = none2();
    r.genre.evidence = [{ feature: !fullBand ? "midShare+highShare" : meanAbsZ > model.ood.meanAbsZ ? "meanAbsZ" : "outFrac", value: +(!fullBand ? f.stats.midShare + f.stats.highShare : meanAbsZ > model.ood.meanAbsZ ? meanAbsZ : outFrac).toFixed(3), effect: 0 }];
    return r;
  }
  const logits = model.W.map((w, c) => model.b[c] + w.reduce((a, wi, i) => a + wi * z[i], 0));
  const p = softmax2(logits.map((l) => l / model.temperature));
  const order = p.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
  const top = order[0], id = model.classes[top[1]], node = byId(id);
  const verdict = top[0] >= model.sureAt ? "sure" : top[0] >= model.checkAt ? "check" : "not sure";
  const famP = model.classes.reduce((a, c, i) => a + (byId(c)?.family === node.family ? p[i] : 0), 0);
  const runner = order[1][1];
  const contrib = z.map((zi, i) => ({ feature: model.featureNames[i], value: f.values[i], effect: (model.W[top[1]][i] - model.W[runner][i]) * zi })).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect)).slice(0, 4).map((e) => ({ ...e, effect: +e.effect.toFixed(3), value: +e.value.toFixed(4) }));
  return {
    genre: {
      primary: { id, name: node.name, confidence: +top[0].toFixed(3), family: node.family, familyName: FAMILY_NAMES[node.family], legacyFamily: LEGACY_FAMILY[id] ?? null },
      secondary: order.slice(1, 4).filter(([v]) => v >= model.secondaryAt).map(([v, i]) => ({ id: model.classes[i], name: byId(model.classes[i]).name, confidence: +v.toFixed(3) })),
      subgenre: { id, name: node.name },
      familyConfidence: +famP.toFixed(3),
      verdict,
      characteristics: describe(f.stats),
      evidence: contrib,
      classificationVersion: model.version
    },
    measured
  };
}
function analyseGenre(samples, sampleRate, model = GENRE_MODEL) {
  const f = extractGenreFeatures(samples, sampleRate);
  return f ? classifyFeatures(f, model) : null;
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
  const o = buildAnalysisObject(m, sr);
  const kr = detectKey2(mono, sr);
  o.key = kr.key ? { value: { key: kr.key.name, camelot: kr.key.camelot }, confidence: kr.confidence, reason: kr.verdict === "sure" ? void 0 : `${kr.verdict}: ${kr.evidence.reason}` } : { value: null, confidence: null, reason: kr.evidence.reason };
  const ga = analyseGenre(mono, sr), gp = ga?.genre.primary;
  if (ga && gp) o.genre = { value: { primary: gp.name, source: "audio", subGenres: ga.genre.secondary.map((x) => x.name), taxonomyId: gp.id, evidence: ga.genre.characteristics, classifierVersion: ga.genre.classificationVersion }, confidence: gp.confidence, reason: `estimate (${ga.genre.verdict})` };
  return o;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  analyzeFile,
  buildAnalysisObject,
  generateAnalysisReport
});
