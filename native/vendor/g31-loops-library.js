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

// src/engine/library/bundle-entry.ts
var bundle_entry_exports = {};
__export(bundle_entry_exports, {
  library: () => library_exports,
  loops: () => loops_exports
});
module.exports = __toCommonJS(bundle_entry_exports);

// src/engine/loops/index.ts
var loops_exports = {};
__export(loops_exports, {
  BEAT_LOOP_LENGTHS: () => BEAT_LOOP_LENGTHS,
  BeatMap: () => BeatMap,
  DEFAULT_XFADE_SAMPLES: () => DEFAULT_XFADE_SAMPLES,
  LoopPlayer: () => LoopPlayer,
  LoopXfadeRenderer: () => LoopXfadeRenderer,
  MAX_SEGMENTS: () => MAX_SEGMENTS,
  MIN_LOOP_SAMPLES: () => MIN_LOOP_SAMPLES,
  convertLoop: () => convertLoop,
  discontinuityRatio: () => discontinuityRatio,
  doubleLoop: () => doubleLoop,
  halveLoop: () => halveLoop,
  makeBeatLoop: () => makeBeatLoop,
  makeManualLoop: () => makeManualLoop,
  moveLoop: () => moveLoop,
  validateLoop: () => validateLoop
});

// src/engine/loops/beatmap.ts
var BeatMap = class {
  constructor(beatsSamples, sampleRate) {
    this.sampleRate = sampleRate;
    if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new RangeError("sampleRate must be a positive integer");
    if (beatsSamples.length < 2) throw new RangeError("a beat map needs at least 2 beats");
    for (let i = 0; i < beatsSamples.length; i++) {
      if (!Number.isInteger(beatsSamples[i]) || beatsSamples[i] < 0) throw new RangeError(`beat ${i} is not a non-negative integer sample position`);
      if (i && beatsSamples[i] <= beatsSamples[i - 1]) throw new RangeError(`beats must be strictly increasing (beat ${i})`);
    }
    this.beats = beatsSamples;
  }
  /** sample position of a (fractional) beat index; beats outside the map extend with the first/last interval */
  sampleAtBeat(beat) {
    const b = this.beats, n = b.length;
    if (beat <= 0) return Math.round(b[0] + beat * (b[1] - b[0]));
    if (beat >= n - 1) return Math.round(b[n - 1] + (beat - (n - 1)) * (b[n - 1] - b[n - 2]));
    const i = Math.floor(beat), f = beat - i;
    return Math.round(b[i] + f * (b[i + 1] - b[i]));
  }
  /** fractional beat index at a sample position (inverse of sampleAtBeat) */
  beatAtSample(s) {
    const b = this.beats, n = b.length;
    if (s <= b[0]) return (s - b[0]) / (b[1] - b[0]);
    if (s >= b[n - 1]) return n - 1 + (s - b[n - 1]) / (b[n - 1] - b[n - 2]);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const m = lo + hi >> 1;
      if (b[m] <= s) lo = m;
      else hi = m;
    }
    return lo + (s - b[lo]) / (b[lo + 1] - b[lo]);
  }
  /** nearest whole beat (as a sample position) */
  nearestBeatSample(s) {
    return this.sampleAtBeat(Math.round(this.beatAtSample(s)));
  }
  /** tempo at a sample position, from the surrounding beat interval */
  bpmAtSample(s) {
    const i = Math.min(this.beats.length - 2, Math.max(0, Math.floor(this.beatAtSample(s))));
    return 60 * this.sampleRate / (this.beats[i + 1] - this.beats[i]);
  }
};

// src/engine/loops/loop.ts
var BEAT_LOOP_LENGTHS = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32];
var MIN_LOOP_SAMPLES = 16;
function validateLoop(l, durationSamples) {
  const e = [];
  if (!Number.isInteger(l.startSample) || l.startSample < 0) e.push("startSample must be a non-negative integer");
  if (!Number.isInteger(l.endSample)) e.push("endSample must be an integer");
  if (!Number.isInteger(l.sampleRate) || l.sampleRate <= 0) e.push("sampleRate must be a positive integer");
  if (e.length) return e;
  if (l.endSample - l.startSample < MIN_LOOP_SAMPLES) e.push(`loop shorter than ${MIN_LOOP_SAMPLES} samples`);
  if (durationSamples !== void 0 && l.endSample > durationSamples) e.push("loop ends after the end of the track");
  return e;
}
function mk(id, s, en, sr, beats, origin, dur) {
  const l = { id, startSample: s, endSample: en, sampleRate: sr, beats, origin };
  const err = validateLoop(l, dur);
  if (err.length) throw new RangeError(`invalid loop: ${err.join("; ")}`);
  return l;
}
function makeBeatLoop(id, map, anchorSample, beats, opts = {}) {
  if (!(beats > 0)) throw new RangeError("beats must be positive");
  const snap = opts.snap !== false;
  const start = snap ? map.nearestBeatSample(anchorSample) : anchorSample;
  const startBeat = map.beatAtSample(start);
  return mk(id, start, map.sampleAtBeat(startBeat + beats), map.sampleRate, beats, "beat", opts.durationSamples);
}
function makeManualLoop(id, inSample, outSample, sampleRate, opts = {}) {
  let a = inSample, b = outSample;
  if (opts.map && opts.snap) {
    a = opts.map.nearestBeatSample(a);
    b = opts.map.nearestBeatSample(b);
  }
  return mk(id, a, b, sampleRate, null, "manual", opts.durationSamples);
}
var lenOf = (l) => l.endSample - l.startSample;
function halveLoop(l, map) {
  if (l.beats !== null && map) return makeBeatLoop(l.id, map, l.startSample, l.beats / 2, { snap: false });
  return mk(l.id, l.startSample, l.startSample + Math.floor(lenOf(l) / 2), l.sampleRate, l.beats === null ? null : l.beats / 2, l.origin);
}
function doubleLoop(l, map, durationSamples) {
  if (l.beats !== null && map) return makeBeatLoop(l.id, map, l.startSample, l.beats * 2, { snap: false, durationSamples });
  return mk(l.id, l.startSample, l.startSample + lenOf(l) * 2, l.sampleRate, l.beats === null ? null : l.beats * 2, l.origin, durationSamples);
}
function moveLoop(l, dir, map, durationSamples) {
  if (l.beats !== null && map) return makeBeatLoop(l.id, map, map.sampleAtBeat(map.beatAtSample(l.startSample) + dir * l.beats), l.beats, { snap: false, durationSamples });
  const d = lenOf(l) * dir;
  return mk(l.id, l.startSample + d, l.endSample + d, l.sampleRate, l.beats, l.origin, durationSamples);
}
function convertLoop(l, toRate) {
  const c = (p) => {
    const n = BigInt(p) * BigInt(toRate), d = BigInt(l.sampleRate);
    return Number((2n * n + d) / (2n * d));
  };
  return mk(l.id, c(l.startSample), c(l.endSample), toRate, l.beats, l.origin);
}

// src/engine/loops/loopplayer.ts
var MAX_SEGMENTS = 64;
var LoopPlayer = class {
  constructor() {
    /** segment i: output frames [outFrame[i], outFrame[i]+frames[i]) read source at srcStart[i] + k*speed */
    this.outFrame = new Int32Array(MAX_SEGMENTS);
    this.frames = new Int32Array(MAX_SEGMENTS);
    this.srcStart = new Float64Array(MAX_SEGMENTS);
    /** where the track would be if the loop had never engaged (slip / loop roll) */
    this.slipPos = 0;
    this.start = 0;
    this.end = 0;
    this.active = false;
    this.slip = false;
    /** the result object is reused */
    this.result = { segments: 0, overflow: false, wraps: 0 };
    this.totalWraps = 0;
    this.overflowBlocks = 0;
    this.badSpeedBlocks = 0;
  }
  /** control-thread call: swap the loop between blocks (the audio thread reads plain numbers only) */
  set(loop, slip = false, playhead = 0) {
    if (loop) {
      this.start = loop.startSample;
      this.end = loop.endSample;
      this.active = true;
      this.slip = slip;
      this.slipPos = playhead;
    } else this.active = false;
  }
  isActive() {
    return this.active;
  }
  /** leave the loop. With slip the playhead jumps to where the track would be; otherwise it continues from where it is. */
  exit(playhead) {
    const was = this.active && this.slip;
    this.active = false;
    return was ? this.slipPos : playhead;
  }
  /** reloop: jump back to the loop start */
  reloopTarget() {
    return this.start;
  }
  /** Advance `n` output frames from `playhead` (source samples, fractional) at `speed` source samples per output frame. Returns the new playhead. */
  render(playhead, speed, n) {
    const r = this.result;
    r.segments = 0;
    r.overflow = false;
    r.wraps = 0;
    if (!(speed > 0) || n <= 0) {
      this.badSpeedBlocks += speed > 0 ? 0 : 1;
      return playhead;
    }
    if (this.slip) this.slipPos += n * speed;
    let pos = playhead, left = n, out = 0, seg = 0;
    const s = this.start, e = this.end, len = e - s;
    while (left > 0) {
      let take = left;
      const loops = this.active && pos < e;
      if (loops) {
        const toEnd = Math.ceil((e - pos) / speed);
        if (toEnd < take) take = toEnd < 1 ? 1 : toEnd;
      }
      if (seg < MAX_SEGMENTS) {
        this.outFrame[seg] = out;
        this.frames[seg] = take;
        this.srcStart[seg] = pos;
        seg++;
      } else r.overflow = true;
      pos += take * speed;
      out += take;
      left -= take;
      if (loops && pos >= e) {
        pos = s + (pos - s) % len;
        r.wraps++;
      }
    }
    r.segments = seg;
    this.totalWraps += r.wraps;
    if (r.overflow) this.overflowBlocks++;
    return pos;
  }
};

// src/engine/loops/xfade.ts
var DEFAULT_XFADE_SAMPLES = 64;
var LoopXfadeRenderer = class {
  constructor(src, shape = "linear", xfadeSamples = DEFAULT_XFADE_SAMPLES, tableSize = 1024) {
    this.src = src;
    this.shape = shape;
    this.xfadeSamples = xfadeSamples;
    /** actual full fade width used for the current loop (0 = hard wrap) */
    this.xfadeUsed = 0;
    this.start = 0;
    this.end = 0;
    this.len = 0;
    this.h = 0;
    this.active = false;
    this.N = src.length;
    this.table = new Float32Array(tableSize + 1);
    for (let i = 0; i <= tableSize; i++) {
      const t = i / tableSize;
      this.table[i] = shape === "linear" ? t : Math.sin(t * Math.PI / 2);
    }
  }
  /** control thread, between blocks */
  set(loop) {
    if (!loop) {
      this.active = false;
      return;
    }
    this.start = loop.startSample;
    this.end = loop.endSample;
    this.len = this.end - this.start;
    let x = Math.min(this.xfadeSamples, this.len >> 1, 2 * this.start, 2 * (this.N - this.end));
    x -= x & 1;
    if (x < 2) x = 0;
    this.xfadeUsed = x;
    this.h = x >> 1;
    this.active = true;
  }
  at(p) {
    const i = Math.floor(p);
    if (i < 0 || i >= this.N - 1) return i >= 0 && i < this.N ? this.src[i] : 0;
    const f = p - i;
    return this.src[i] + f * (this.src[i + 1] - this.src[i]);
  }
  /** Render `n` mono output frames into `out` from source position `playhead` at `speed`. Returns the new playhead. */
  render(out, playhead, speed, n) {
    let p = playhead;
    const e = this.end, h = this.h, len = this.len, w = 2 * h, T = this.table, tm = T.length - 1;
    const loops = this.active && p < e + h;
    for (let i = 0; i < n; i++) {
      let v = this.at(p);
      if (loops && h > 0 && p >= e - h) {
        const g = T[Math.min(tm, Math.floor((p - (e - h)) / w * tm))], gOut = this.shape === "linear" ? 1 - g : Math.sin((1 - (p - (e - h)) / w) * Math.PI / 2);
        v = gOut * v + g * this.at(p - len);
      }
      out[i] = v;
      p += speed;
      if (loops && p >= e + h) p -= len;
    }
    return p;
  }
};
function discontinuityRatio(x, centres, half = 8) {
  const d = new Float32Array(x.length - 1);
  for (let i = 1; i < x.length; i++) d[i - 1] = Math.abs(x[i] - x[i - 1]);
  const s = Float32Array.from(d).sort(), p99 = s[Math.floor(s.length * 0.99)] || 1e-12;
  let worst = 0;
  for (const c of centres) for (let i = Math.max(0, c - half); i < Math.min(d.length, c + half); i++) worst = Math.max(worst, d[i]);
  return { worstStep: worst, typicalP99: p99, ratio: worst / p99 };
}

// src/engine/library/index.ts
var library_exports = {};
__export(library_exports, {
  DEFAULT_ENTRIES: () => DEFAULT_ENTRIES,
  GenreTaxonomy: () => GenreTaxonomy,
  LIBRARY_SCHEMA_VERSION: () => LIBRARY_SCHEMA_VERSION,
  Library: () => Library,
  LibraryError: () => LibraryError,
  camelotCompatible: () => camelotCompatible,
  camelotSortKey: () => camelotSortKey,
  defaultTaxonomy: () => defaultTaxonomy,
  genreFromAnalysis: () => genreFromAnalysis,
  isManual: () => isManual,
  mergeCues: () => mergeCues,
  parseCamelot: () => parseCamelot,
  trackBpm: () => trackBpm,
  trackCamelot: () => trackCamelot,
  validateCue: () => validateCue,
  validateGenre: () => validateGenre
});

// src/engine/library/types.ts
var LIBRARY_SCHEMA_VERSION = 1;

// src/engine/library/genre.ts
var slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
var GenreTaxonomy = class {
  constructor(entries = DEFAULT_ENTRIES) {
    this.byId = /* @__PURE__ */ new Map();
    this.byAlias = /* @__PURE__ */ new Map();
    for (const e of entries) this.register(e);
  }
  register(e) {
    if (slug(e.id) !== e.id) throw new RangeError(`genre id "${e.id}" must be a lowercase slug`);
    if (this.byId.has(e.id)) throw new RangeError(`genre id "${e.id}" already registered`);
    if (e.parent && !this.byId.has(e.parent)) throw new RangeError(`unknown parent genre "${e.parent}"`);
    this.byId.set(e.id, e);
    this.byAlias.set(e.id, e.id);
    this.byAlias.set(slug(e.name), e.id);
    for (const a of e.aliases ?? []) this.byAlias.set(slug(a), e.id);
  }
  get(id) {
    return this.byId.get(id);
  }
  /** name or alias to a stable id; null when unknown */
  resolve(name) {
    return this.byAlias.get(slug(name)) ?? null;
  }
  score(name, confidence) {
    const id = this.resolve(name), c = Math.max(0, Math.min(1, confidence));
    if (id) return { score: { id, name: this.byId.get(id).name, confidence: c }, inTaxonomy: true };
    return { score: { id: slug(name) || "unknown", name, confidence: c }, inTaxonomy: false };
  }
};
var DEFAULT_ENTRIES = [
  { id: "house", name: "House" },
  { id: "techno", name: "Techno" },
  { id: "trance", name: "Trance" },
  { id: "drum_and_bass", name: "Drum & Bass", aliases: ["dnb", "drum and bass"] },
  { id: "hip_hop", name: "Hip Hop", aliases: ["hip-hop", "rap"] },
  { id: "ambient", name: "Ambient" },
  { id: "downtempo", name: "Downtempo" },
  { id: "electro", name: "Electro" },
  { id: "pop", name: "Pop" },
  { id: "deep_house", name: "Deep House", parent: "house" },
  { id: "progressive_house", name: "Progressive House", parent: "house" },
  { id: "tech_house", name: "Tech House", parent: "house" },
  { id: "melodic_techno", name: "Melodic Techno", parent: "techno" },
  { id: "minimal_techno", name: "Minimal Techno", parent: "techno" },
  { id: "peak_time_techno", name: "Peak Time Techno", parent: "techno" }
];
var defaultTaxonomy = new GenreTaxonomy();
function genreFromAnalysis(o, tax = defaultTaxonomy) {
  const g = o.genre;
  if (!g.value) return null;
  const { score, inTaxonomy } = tax.score(g.value.primary, g.confidence ?? 0);
  const sub = g.value.subGenres.map((n) => tax.score(n, g.confidence ?? 0));
  return { primary: score, secondary: [], subgenre: sub[0]?.score ?? null, characteristics: [], evidence: [...g.value.evidence], classificationVersion: g.value.classifierVersion, inTaxonomy };
}
function validateGenre(g) {
  const e = [], chk = (s, w) => {
    if (!s.id) e.push(`${w}: missing id`);
    if (!(s.confidence >= 0 && s.confidence <= 1)) e.push(`${w}: confidence out of 0..1`);
  };
  chk(g.primary, "primary");
  g.secondary.forEach((s, i) => chk(s, `secondary[${i}]`));
  if (g.subgenre) chk(g.subgenre, "subgenre");
  if (!g.classificationVersion) e.push("missing classificationVersion");
  return e;
}

// src/engine/library/cues.ts
function validateCue(c, t) {
  const e = [];
  if (!c.cueId) e.push("missing cueId");
  if (!Number.isInteger(c.samplePosition) || c.samplePosition < 0) e.push(`${c.cueId}: samplePosition must be a non-negative integer`);
  else if (c.samplePosition >= t.audio.durationSamples) e.push(`${c.cueId}: samplePosition is past the end of the track`);
  if (c.sampleRate !== t.audio.sampleRate) e.push(`${c.cueId}: cue sampleRate ${c.sampleRate} differs from the track's decoded rate ${t.audio.sampleRate} (convert first)`);
  if (c.confidence !== null && !(c.confidence >= 0 && c.confidence <= 1)) e.push(`${c.cueId}: confidence out of 0..1`);
  return e;
}
var isManual = (c) => c.meta?.origin === "manual";
function mergeCues(existing, fresh) {
  const keep = existing.filter(isManual), ids = new Set(keep.map((c) => c.cueId));
  const next = fresh.filter((c) => !ids.has(c.cueId)).map((c) => ({ ...c, meta: { ...c.meta, origin: "auto" } }));
  return [...keep, ...next].sort((a, b) => a.samplePosition - b.samplePosition || a.cueId.localeCompare(b.cueId));
}

// src/engine/library/camelot.ts
function parseCamelot(s) {
  const m = /^(1[0-2]|[1-9])([AB])$/i.exec((s ?? "").trim());
  return m ? { n: +m[1], letter: m[2].toUpperCase() } : null;
}
function camelotCompatible(a, b) {
  const x = parseCamelot(a), y = parseCamelot(b);
  if (!x || !y) return false;
  if (x.n === y.n) return true;
  const d = Math.abs(x.n - y.n);
  return x.letter === y.letter && (d === 1 || d === 11);
}
var camelotSortKey = (s) => {
  const c = parseCamelot(s);
  return c ? c.n * 2 + (c.letter === "B" ? 1 : 0) : 1e9;
};

// src/engine/library/library.ts
var LibraryError = class extends Error {
};
var clone = (v) => JSON.parse(JSON.stringify(v));
function trackBpm(t) {
  return t.analysis?.tempo.value?.bpm ?? null;
}
function trackCamelot(t) {
  return t.analysis?.key.value?.camelot ?? null;
}
var Library = class _Library {
  constructor(now = Date.now) {
    this.now = now;
    this.tracks = /* @__PURE__ */ new Map();
    this.crateSet = /* @__PURE__ */ new Set();
  }
  get size() {
    return this.tracks.size;
  }
  get(id) {
    return this.tracks.get(id);
  }
  must(id) {
    const t = this.tracks.get(id);
    if (!t) throw new LibraryError(`unknown track ${id}`);
    return t;
  }
  touch(t) {
    t.updatedAt = this.now();
  }
  add(n) {
    if (this.tracks.has(n.id)) throw new LibraryError(`track ${n.id} already in the library`);
    if (!Number.isInteger(n.audio.sampleRate) || n.audio.sampleRate <= 0 || !Number.isInteger(n.audio.durationSamples) || n.audio.durationSamples <= 0) throw new LibraryError("audio.sampleRate and audio.durationSamples must be positive integers");
    const t = { id: n.id, schema: LIBRARY_SCHEMA_VERSION, file: { ...n.file }, audio: { ...n.audio }, tags: { ...n.tags ?? {} }, analysis: null, genre: null, gridLockedByUser: false, cues: [], loops: [], crates: [], addedAt: this.now(), updatedAt: this.now() };
    this.tracks.set(t.id, t);
    return t;
  }
  remove(id) {
    if (!this.tracks.delete(id)) throw new LibraryError(`unknown track ${id}`);
  }
  list() {
    return [...this.tracks.values()];
  }
  /** store an analysis result. The beat grid is kept when the user locked it by hand; auto cues are replaced, manual cues kept. */
  setAnalysis(id, a, autoCues = []) {
    const t = this.must(id);
    if (a.trackId !== id) throw new LibraryError(`analysis is for track ${a.trackId}, not ${id}`);
    if (a.sampleRate !== t.audio.sampleRate) throw new LibraryError(`analysis sampleRate ${a.sampleRate} differs from decoded rate ${t.audio.sampleRate}`);
    const errs = autoCues.flatMap((c) => validateCue(c, t));
    if (errs.length) throw new LibraryError("invalid cues: " + errs.join("; "));
    if (t.gridLockedByUser && t.analysis) {
      a = { ...a, tempo: t.analysis.tempo, beatgrid: t.analysis.beatgrid };
    }
    t.analysis = clone(a);
    t.genre = genreFromAnalysis(a);
    t.cues = mergeCues(t.cues, autoCues);
    this.touch(t);
  }
  setGenre(id, g) {
    const e = validateGenre(g);
    if (e.length) throw new LibraryError("invalid genre: " + e.join("; "));
    const t = this.must(id);
    t.genre = clone(g);
    this.touch(t);
  }
  lockGrid(id, locked) {
    const t = this.must(id);
    t.gridLockedByUser = locked;
    this.touch(t);
  }
  /** add or replace a cue by id. Cues set here are manual unless they say otherwise. */
  upsertCue(id, c) {
    const t = this.must(id), e = validateCue(c, t);
    if (e.length) throw new LibraryError("invalid cue: " + e.join("; "));
    const cue = { ...c, meta: { origin: "manual", ...c.meta } };
    t.cues = [...t.cues.filter((x) => x.cueId !== c.cueId), cue].sort((a, b) => a.samplePosition - b.samplePosition || a.cueId.localeCompare(b.cueId));
    this.touch(t);
  }
  removeCue(id, cueId) {
    const t = this.must(id), n = t.cues.length;
    t.cues = t.cues.filter((c) => c.cueId !== cueId);
    if (t.cues.length === n) throw new LibraryError(`no cue ${cueId}`);
    this.touch(t);
  }
  saveLoop(id, l) {
    const t = this.must(id), e = validateLoop(l, t.audio.durationSamples);
    if (l.sampleRate !== t.audio.sampleRate) e.push("loop sampleRate differs from the decoded rate");
    if (e.length) throw new LibraryError("invalid loop: " + e.join("; "));
    t.loops = [...t.loops.filter((x) => x.id !== l.id), { ...l }].sort((a, b) => a.startSample - b.startSample);
    this.touch(t);
  }
  removeLoop(id, loopId) {
    const t = this.must(id), n = t.loops.length;
    t.loops = t.loops.filter((l) => l.id !== loopId);
    if (t.loops.length === n) throw new LibraryError(`no loop ${loopId}`);
    this.touch(t);
  }
  // ---- manual edits the UI calls ----
  /** beat map from the stored grid, or null when the track has none */
  beatMap(id) {
    const t = this.must(id), g = t.analysis?.beatgrid.value;
    if (!g || g.beatsSamples.length < 2) return null;
    return new BeatMap(g.beatsSamples, t.audio.sampleRate);
  }
  /** musical position of a sample on the stored grid; null without a grid. beat counts from bar 1 (0-based), bar from 1. */
  musicalPosition(id, sample) {
    const t = this.must(id), g = t.analysis?.beatgrid.value, m = this.beatMap(id);
    if (!g || !m) return null;
    const first = g.downbeatSamples.length ? m.beatAtSample(g.downbeatSamples[0]) : 0, beat = Math.round((m.beatAtSample(sample) - first) * 1e4) / 1e4;
    return { beatPosition: beat, barPosition: Math.floor(beat / g.beatsPerBar + 1e-9) + 1 };
  }
  restamp(t) {
    for (const c of t.cues) {
      const p = this.musicalPosition(t.id, c.samplePosition);
      if (p) {
        c.beatPosition = p.beatPosition;
        c.barPosition = p.barPosition;
      }
    }
  }
  /** move a cue to an exact sample (optionally snapped to the nearest beat). The cue becomes manual and keeps its id and type. */
  moveCue(id, cueId, sample, opts = {}) {
    const t = this.must(id), i = t.cues.findIndex((c) => c.cueId === cueId);
    if (i < 0) throw new LibraryError(`no cue ${cueId}`);
    const m = this.beatMap(id);
    let pos = Math.round(sample);
    if (opts.snap && m) pos = m.nearestBeatSample(pos);
    const p = this.musicalPosition(id, pos), next = { ...t.cues[i], samplePosition: pos, beatPosition: p?.beatPosition ?? null, barPosition: p?.barPosition ?? null, confidence: null, meta: { ...t.cues[i].meta, origin: "manual" } };
    const e = validateCue(next, t);
    if (e.length) throw new LibraryError("invalid cue: " + e.join("; "));
    t.cues = [...t.cues.slice(0, i), ...t.cues.slice(i + 1), next].sort((a, b) => a.samplePosition - b.samplePosition || a.cueId.localeCompare(b.cueId));
    this.touch(t);
    return next;
  }
  relabelCue(id, cueId, patch) {
    const t = this.must(id), c = t.cues.find((x) => x.cueId === cueId);
    if (!c) throw new LibraryError(`no cue ${cueId}`);
    if (patch.type !== void 0) c.type = patch.type;
    if (patch.label !== void 0) c.meta = { ...c.meta, label: patch.label };
    c.meta = { ...c.meta, origin: "manual" };
    this.touch(t);
    return c;
  }
  /** new cue at an exact sample, e.g. at the playhead. Beat/bar are filled from the grid when there is one. */
  addCueAt(id, cueId, type, sample, opts = {}) {
    const t = this.must(id);
    if (t.cues.some((c2) => c2.cueId === cueId)) throw new LibraryError(`cue ${cueId} already exists`);
    const m = this.beatMap(id);
    let pos = Math.round(sample);
    if (opts.snap && m) pos = m.nearestBeatSample(pos);
    const p = this.musicalPosition(id, pos), c = { cueId, type, samplePosition: pos, sampleRate: t.audio.sampleRate, beatPosition: p?.beatPosition ?? null, barPosition: p?.barPosition ?? null, phrasePosition: null, channelRef: 0, confidence: null, meta: { origin: "manual", ...opts.label ? { label: opts.label } : {} } };
    this.upsertCue(id, c);
    return this.get(id).cues.find((x) => x.cueId === cueId);
  }
  /** Replace the beat grid by hand and lock it. beats = integer samples, strictly increasing. firstDownbeatIndex = which beat is bar 1. Needs an analysed track. Cue beat/bar positions are recomputed; cue samples never move. */
  setGrid(id, beatsSamples, opts = {}) {
    const t = this.must(id);
    if (!t.analysis) throw new LibraryError("analyse the track before editing its grid");
    const bpb = opts.beatsPerBar ?? t.analysis.beatgrid.value?.beatsPerBar ?? 4, fd = opts.firstDownbeatIndex ?? 0;
    if (!Number.isInteger(bpb) || bpb < 1 || bpb > 16) throw new LibraryError("beatsPerBar must be 1..16");
    if (!Number.isInteger(fd) || fd < 0 || fd >= bpb) throw new LibraryError("firstDownbeatIndex must be 0..beatsPerBar-1");
    let m;
    try {
      m = new BeatMap(beatsSamples, t.audio.sampleRate);
    } catch (e) {
      throw new LibraryError("invalid grid: " + e.message);
    }
    if (beatsSamples[beatsSamples.length - 1] >= t.audio.durationSamples + t.audio.sampleRate) throw new LibraryError("grid runs well past the end of the track");
    const iv = beatsSamples.slice(1).map((b, i) => b - beatsSamples[i]).sort((a2, b) => a2 - b), med = iv[iv.length >> 1], variable = (iv[iv.length - 1] - iv[0]) / med > 0.02;
    const down = beatsSamples.filter((_, i) => i >= fd && (i - fd) % bpb === 0);
    const a = t.analysis;
    a.beatgrid = { value: { beatsSamples: [...beatsSamples], downbeatSamples: down, beatsPerBar: bpb, driftMs: null }, confidence: 1, reason: "set by hand" };
    a.tempo = { value: { bpm: 60 * m.sampleRate / med, variable, candidates: [60 * m.sampleRate / med], segments: [] }, confidence: 1, reason: "from the hand-set grid (median beat interval)" };
    t.gridLockedByUser = true;
    this.restamp(t);
    this.touch(t);
  }
  /** shift the whole grid by a whole number of samples (positive = later) and lock it */
  nudgeGrid(id, deltaSamples) {
    const g = this.must(id).analysis?.beatgrid.value;
    if (!g) throw new LibraryError("no grid to nudge");
    if (!Number.isInteger(deltaSamples)) throw new LibraryError("deltaSamples must be an integer");
    const fd = Math.max(0, g.beatsSamples.indexOf(g.downbeatSamples[0] ?? g.beatsSamples[0]));
    this.setGrid(id, g.beatsSamples.map((b) => b + deltaSamples), { beatsPerBar: g.beatsPerBar, firstDownbeatIndex: fd % g.beatsPerBar });
  }
  /** let the next analysis replace the grid again (the current grid stays until then) */
  unlockGrid(id) {
    this.lockGrid(id, false);
  }
  addToCrate(id, crate) {
    const t = this.must(id);
    if (!crate.trim()) throw new LibraryError("crate name is empty");
    this.crateSet.add(crate);
    if (!t.crates.includes(crate)) t.crates.push(crate);
    this.touch(t);
  }
  removeFromCrate(id, crate) {
    const t = this.must(id);
    t.crates = t.crates.filter((c) => c !== crate);
    this.touch(t);
  }
  crates() {
    return [...this.crateSet].sort();
  }
  query(q = {}) {
    const text = q.text?.toLowerCase().trim();
    const bpmOk = (b) => {
      if (q.bpmMin === void 0 && q.bpmMax === void 0) return true;
      if (b === null) return false;
      const inR = (x) => x >= (q.bpmMin ?? -Infinity) && x <= (q.bpmMax ?? Infinity);
      return inR(b) || q.bpmHalfDouble === true && (inR(b * 2) || inR(b / 2));
    };
    const r = this.list().filter((t) => {
      if (q.analysedOnly && !t.analysis) return false;
      if (text && !`${t.tags.title ?? ""} ${t.tags.artist ?? ""} ${t.tags.album ?? ""} ${t.file.name}`.toLowerCase().includes(text)) return false;
      if (!bpmOk(trackBpm(t))) return false;
      if (q.genreId && t.genre?.primary.id !== q.genreId && !t.genre?.secondary.some((s) => s.id === q.genreId)) return false;
      if (q.crate && !t.crates.includes(q.crate)) return false;
      if (q.camelotNear) {
        const k = trackCamelot(t);
        if (!k || !camelotCompatible(q.camelotNear, k)) return false;
      }
      return true;
    });
    const by = q.sort ?? "title", dir = q.descending ? -1 : 1;
    const key = (t) => by === "bpm" ? trackBpm(t) ?? 1e9 : by === "key" ? camelotSortKey(trackCamelot(t)) : by === "added" ? t.addedAt : (t.tags.title ?? t.file.name).toLowerCase();
    return r.sort((a, b) => {
      const x = key(a), y = key(b);
      return (x < y ? -1 : x > y ? 1 : a.id.localeCompare(b.id)) * dir;
    });
  }
  toJSON() {
    return { schema: LIBRARY_SCHEMA_VERSION, savedAt: this.now(), tracks: clone(this.list()), crates: this.crates() };
  }
  /** Strict load: any invalid track throws with every problem listed (no silent dropping). A newer schema is refused, an older one needs a migration. */
  static fromJSON(j, now = Date.now) {
    if (!j || typeof j.schema !== "number" || !Array.isArray(j.tracks)) throw new LibraryError("not a library file");
    if (j.schema > LIBRARY_SCHEMA_VERSION) throw new LibraryError(`library schema ${j.schema} is newer than this app understands (${LIBRARY_SCHEMA_VERSION})`);
    if (j.schema < 1) throw new LibraryError(`no migration from schema ${j.schema}`);
    const lib = new _Library(now), errs = [];
    for (const t of j.tracks) {
      const ce = t.cues.flatMap((c) => validateCue(c, t)), le = t.loops.flatMap((l) => validateLoop(l, t.audio.durationSamples));
      const ge = t.genre ? validateGenre(t.genre) : [], dup = lib.tracks.has(t.id) ? ["duplicate track id"] : [];
      const all = [...ce, ...le, ...ge, ...dup];
      if (all.length) errs.push(`${t.id}: ${all.join("; ")}`);
      lib.tracks.set(t.id, clone(t));
      t.crates.forEach((c) => lib.crateSet.add(c));
    }
    (j.crates ?? []).forEach((c) => lib.crateSet.add(c));
    if (errs.length) throw new LibraryError("library has invalid data:\n" + errs.join("\n"));
    return lib;
  }
};
