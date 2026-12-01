"use strict";
(() => {
  var __create = Object.create;
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getProtoOf = Object.getPrototypeOf;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };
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
  var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
    // If the importer is in node compatibility mode or this is not an ESM
    // file that has been converted to a CommonJS file using a Babel-
    // compatible transform (i.e. "__esModule" has not been set), then set
    // "default" to the CommonJS "module.exports" for node compatibility.
    isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
    mod
  ));

  // src/engine/cues.js
  var require_cues = __commonJS({
    "src/engine/cues.js"(exports, module) {
      "use strict";
      function makeCue2({ cueId, type, samplePosition, sampleRate, beatPosition = null, barPosition = null, phrasePosition = null, channelRef = 0, confidence = null, meta = {} }) {
        if (!Number.isInteger(samplePosition) || samplePosition < 0) throw new RangeError("samplePosition must be a non-negative integer");
        if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new RangeError("sampleRate must be a positive integer");
        return Object.freeze({ cueId, type, samplePosition, sampleRate, beatPosition, barPosition, phrasePosition, channelRef, confidence, meta });
      }
      function convertSamples3(pos, fromRate, toRate) {
        const n = BigInt(pos) * BigInt(toRate), d = BigInt(fromRate);
        return Number((2n * n + d) / (2n * d));
      }
      function framesUntilCue(cue, playheadSourceSample, speed, outRate) {
        const srcDelta = cue.samplePosition - playheadSourceSample;
        return Math.round(srcDelta / cue.sampleRate / speed * outRate);
      }
      module.exports = { makeCue: makeCue2, convertSamples: convertSamples3, framesUntilCue };
    }
  });

  // vendor/g31-loops-library.js
  var require_g31_loops_library = __commonJS({
    "vendor/g31-loops-library.js"(exports, module) {
      "use strict";
      var __defProp2 = Object.defineProperty;
      var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
      var __getOwnPropNames2 = Object.getOwnPropertyNames;
      var __hasOwnProp2 = Object.prototype.hasOwnProperty;
      var __export2 = (target, all) => {
        for (var name in all)
          __defProp2(target, name, { get: all[name], enumerable: true });
      };
      var __copyProps2 = (to, from, except, desc) => {
        if (from && typeof from === "object" || typeof from === "function") {
          for (let key of __getOwnPropNames2(from))
            if (!__hasOwnProp2.call(to, key) && key !== except)
              __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
        }
        return to;
      };
      var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
      var bundle_entry_exports = {};
      __export2(bundle_entry_exports, {
        library: () => library_exports,
        loops: () => loops_exports2
      });
      module.exports = __toCommonJS(bundle_entry_exports);
      var loops_exports2 = {};
      __export2(loops_exports2, {
        BEAT_LOOP_LENGTHS: () => BEAT_LOOP_LENGTHS2,
        BeatMap: () => BeatMap2,
        DEFAULT_XFADE_SAMPLES: () => DEFAULT_XFADE_SAMPLES,
        LoopPlayer: () => LoopPlayer2,
        LoopXfadeRenderer: () => LoopXfadeRenderer,
        MAX_SEGMENTS: () => MAX_SEGMENTS2,
        MIN_LOOP_SAMPLES: () => MIN_LOOP_SAMPLES2,
        convertLoop: () => convertLoop2,
        discontinuityRatio: () => discontinuityRatio,
        doubleLoop: () => doubleLoop2,
        halveLoop: () => halveLoop2,
        makeBeatLoop: () => makeBeatLoop2,
        makeManualLoop: () => makeManualLoop2,
        moveLoop: () => moveLoop2,
        validateLoop: () => validateLoop2
      });
      var BeatMap2 = class {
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
      var BEAT_LOOP_LENGTHS2 = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32];
      var MIN_LOOP_SAMPLES2 = 16;
      function validateLoop2(l, durationSamples) {
        const e = [];
        if (!Number.isInteger(l.startSample) || l.startSample < 0) e.push("startSample must be a non-negative integer");
        if (!Number.isInteger(l.endSample)) e.push("endSample must be an integer");
        if (!Number.isInteger(l.sampleRate) || l.sampleRate <= 0) e.push("sampleRate must be a positive integer");
        if (e.length) return e;
        if (l.endSample - l.startSample < MIN_LOOP_SAMPLES2) e.push(`loop shorter than ${MIN_LOOP_SAMPLES2} samples`);
        if (durationSamples !== void 0 && l.endSample > durationSamples) e.push("loop ends after the end of the track");
        return e;
      }
      function mk2(id, s, en, sr, beats, origin, dur) {
        const l = { id, startSample: s, endSample: en, sampleRate: sr, beats, origin };
        const err = validateLoop2(l, dur);
        if (err.length) throw new RangeError(`invalid loop: ${err.join("; ")}`);
        return l;
      }
      function makeBeatLoop2(id, map, anchorSample, beats, opts = {}) {
        if (!(beats > 0)) throw new RangeError("beats must be positive");
        const snap = opts.snap !== false;
        const start = snap ? map.nearestBeatSample(anchorSample) : anchorSample;
        const startBeat = map.beatAtSample(start);
        return mk2(id, start, map.sampleAtBeat(startBeat + beats), map.sampleRate, beats, "beat", opts.durationSamples);
      }
      function makeManualLoop2(id, inSample, outSample, sampleRate, opts = {}) {
        let a = inSample, b = outSample;
        if (opts.map && opts.snap) {
          a = opts.map.nearestBeatSample(a);
          b = opts.map.nearestBeatSample(b);
        }
        return mk2(id, a, b, sampleRate, null, "manual", opts.durationSamples);
      }
      var lenOf2 = (l) => l.endSample - l.startSample;
      function halveLoop2(l, map) {
        if (l.beats !== null && map) return makeBeatLoop2(l.id, map, l.startSample, l.beats / 2, { snap: false });
        return mk2(l.id, l.startSample, l.startSample + Math.floor(lenOf2(l) / 2), l.sampleRate, l.beats === null ? null : l.beats / 2, l.origin);
      }
      function doubleLoop2(l, map, durationSamples) {
        if (l.beats !== null && map) return makeBeatLoop2(l.id, map, l.startSample, l.beats * 2, { snap: false, durationSamples });
        return mk2(l.id, l.startSample, l.startSample + lenOf2(l) * 2, l.sampleRate, l.beats === null ? null : l.beats * 2, l.origin, durationSamples);
      }
      function moveLoop2(l, dir, map, durationSamples) {
        if (l.beats !== null && map) return makeBeatLoop2(l.id, map, map.sampleAtBeat(map.beatAtSample(l.startSample) + dir * l.beats), l.beats, { snap: false, durationSamples });
        const d = lenOf2(l) * dir;
        return mk2(l.id, l.startSample + d, l.endSample + d, l.sampleRate, l.beats, l.origin, durationSamples);
      }
      function convertLoop2(l, toRate) {
        const c = (p) => {
          const n = BigInt(p) * BigInt(toRate), d = BigInt(l.sampleRate);
          return Number((2n * n + d) / (2n * d));
        };
        return mk2(l.id, c(l.startSample), c(l.endSample), toRate, l.beats, l.origin);
      }
      var MAX_SEGMENTS2 = 64;
      var LoopPlayer2 = class {
        constructor() {
          this.outFrame = new Int32Array(MAX_SEGMENTS2);
          this.frames = new Int32Array(MAX_SEGMENTS2);
          this.srcStart = new Float64Array(MAX_SEGMENTS2);
          this.slipPos = 0;
          this.start = 0;
          this.end = 0;
          this.active = false;
          this.slip = false;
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
            if (seg < MAX_SEGMENTS2) {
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
      var DEFAULT_XFADE_SAMPLES = 64;
      var LoopXfadeRenderer = class {
        constructor(src, shape = "linear", xfadeSamples = DEFAULT_XFADE_SAMPLES, tableSize = 1024) {
          this.src = src;
          this.shape = shape;
          this.xfadeSamples = xfadeSamples;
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
          const e = this.end, h2 = this.h, len = this.len, w = 2 * h2, T = this.table, tm = T.length - 1;
          const loops = this.active && p < e + h2;
          for (let i = 0; i < n; i++) {
            let v = this.at(p);
            if (loops && h2 > 0 && p >= e - h2) {
              const g = T[Math.min(tm, Math.floor((p - (e - h2)) / w * tm))], gOut = this.shape === "linear" ? 1 - g : Math.sin((1 - (p - (e - h2)) / w) * Math.PI / 2);
              v = gOut * v + g * this.at(p - len);
            }
            out[i] = v;
            p += speed;
            if (loops && p >= e + h2) p -= len;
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
      var library_exports = {};
      __export2(library_exports, {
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
      var LIBRARY_SCHEMA_VERSION = 1;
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
          const t = this.must(id), e = validateLoop2(l, t.audio.durationSamples);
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
          return new BeatMap2(g.beatsSamples, t.audio.sampleRate);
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
            m = new BeatMap2(beatsSamples, t.audio.sampleRate);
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
            const ce = t.cues.flatMap((c) => validateCue(c, t)), le = t.loops.flatMap((l) => validateLoop2(l, t.audio.durationSamples));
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
    }
  });

  // src/loop-ui.js
  var require_loop_ui = __commonJS({
    "src/loop-ui.js"(exports, module) {
      "use strict";
      function createLoopController2(opts) {
        const { loops, deck, getPlayheadSample, getBeatMap, durationSamples, sampleRate, onState } = opts;
        const st = { loop: null, active: false, slip: false, snap: true, loopIn: null, error: "", xfade: opts.xfade === void 0 ? 64 : opts.xfade, shape: opts.shape || "linear", seq: 0 };
        const emit = () => {
          if (onState) onState(Object.assign({}, st, { loop: st.loop && Object.assign({}, st.loop) }));
        };
        const fail = (msg) => {
          st.error = msg;
          emit();
          return false;
        };
        function apply(loop) {
          st.loop = loop;
          st.active = true;
          st.error = "";
          deck.setLoop(loop, { xfade: st.xfade, shape: st.shape, slip: st.slip });
          emit();
          return true;
        }
        const map = () => getBeatMap && getBeatMap();
        const A = {
          in() {
            let p = Math.round(getPlayheadSample());
            const m = map();
            if (st.snap && m) p = m.nearestBeatSample(p);
            st.loopIn = p;
            st.error = "";
            emit();
            return true;
          },
          out() {
            if (st.loopIn === null) return fail("Set loop-in first.");
            let p = Math.round(getPlayheadSample());
            const m = map();
            if (st.snap && m) p = m.nearestBeatSample(p);
            try {
              return apply(loops.makeManualLoop("loop" + ++st.seq, st.loopIn, p, sampleRate, { durationSamples }));
            } catch (e) {
              return fail(e.message);
            }
          },
          beat(n) {
            const m = map();
            if (!m) return fail("No beat grid for this track yet, so a beat loop is not possible.");
            try {
              return apply(loops.makeBeatLoop("loop" + ++st.seq, m, Math.round(getPlayheadSample()), n, { snap: st.snap, durationSamples }));
            } catch (e) {
              return fail(e.message);
            }
          },
          half() {
            if (!st.loop) return fail("No loop.");
            try {
              return apply(loops.halveLoop(st.loop, map() || void 0));
            } catch (e) {
              return fail(e.message);
            }
          },
          double() {
            if (!st.loop) return fail("No loop.");
            try {
              return apply(loops.doubleLoop(st.loop, map() || void 0, durationSamples));
            } catch (e) {
              return fail(e.message);
            }
          },
          move(dir) {
            if (!st.loop) return fail("No loop.");
            try {
              return apply(loops.moveLoop(st.loop, dir, map() || void 0, durationSamples));
            } catch (e) {
              return fail(e.message);
            }
          },
          exit() {
            if (!st.active) return false;
            deck.loopOff();
            st.active = false;
            st.error = "";
            emit();
            return true;
          },
          reloop() {
            if (!st.loop) return fail("No loop to return to.");
            deck.reloop();
            st.active = true;
            st.error = "";
            emit();
            return true;
          },
          slip() {
            st.slip = !st.slip;
            if (st.active && st.loop) apply(st.loop);
            else emit();
            return st.slip;
          },
          snap() {
            st.snap = !st.snap;
            emit();
            return st.snap;
          }
        };
        function run2(action) {
          const [name, arg] = String(action).split(":");
          if (name === "beat") {
            const n = Number(arg);
            if (!loops.BEAT_LOOP_LENGTHS.includes(n)) return fail("Unknown beat loop length " + arg);
            return A.beat(n);
          }
          if (name === "move") {
            const d = Number(arg);
            if (d !== 1 && d !== -1) return fail("move needs :1 or :-1");
            return A.move(d);
          }
          if (typeof A[name] !== "function" || name === "beat" || name === "move") return fail("Unknown loop action " + action);
          return A[name]();
        }
        return { run: run2, state: () => Object.assign({}, st), BUTTONS: ["in", "out", "beat:0.25", "beat:0.5", "beat:1", "beat:2", "beat:4", "beat:8", "beat:16", "beat:32", "half", "double", "move:-1", "move:1", "exit", "reloop", "slip", "snap"] };
      }
      function bindLoopUI(root, ctl, onState) {
        root.querySelectorAll("[data-loop]").forEach((el) => el.addEventListener("click", () => ctl.run(el.getAttribute("data-loop"))));
        return (s) => {
          root.querySelectorAll('[data-loop^="beat:"]').forEach((el) => el.classList.toggle("on", !!(s.active && s.loop && s.loop.beats === Number(el.getAttribute("data-loop").slice(5)))));
          if (onState) onState(s);
        };
      }
      if (typeof module !== "undefined") module.exports = { createLoopController: createLoopController2, bindLoopUI };
      else (typeof window !== "undefined" ? window : globalThis).G31LoopUI = { createLoopController: createLoopController2, bindLoopUI };
    }
  });

  // src/ui/transition.js
  var require_transition = __commonJS({
    "src/ui/transition.js"(exports, module) {
      "use strict";
      var { convertSamples: convertSamples3 } = require_cues();
      var DB = (db) => Math.pow(10, db / 20);
      function buildTransition2(st, sch, plan2, deckRate, minLeadSec = 0.3) {
        if (Math.abs(sch.rateB - plan2.sync.bpmA / plan2.sync.bpmB) > 1e-6) return { ok: false, reason: `B tempo is folded (${plan2.sync.foldedB}-time); the app does not run folded transitions yet` };
        if (!st.playing[0]) return { ok: false, reason: "Deck A is not playing: start A first, the transition is timed against its playhead" };
        const conv = (s) => convertSamples3(s, sch.sampleRate, deckRate);
        const startA = conv(sch.startSampleA), startB = conv(sch.startSampleB);
        const perFrame = st.speed[0] * deckRate / st.sr;
        const until = (startA - st.pos[0]) / perFrame;
        if (until < minLeadSec * st.sr) {
          return { ok: false, reason: `Deck A is already ${((st.pos[0] - startA) / deckRate).toFixed(1)} s past the 64-bar window start (window starts at ${(startA / deckRate).toFixed(1)} s of A and needs 64 bars after it). Move A before ${(startA / deckRate - minLeadSec).toFixed(1)} s`, startSecA: startA / deckRate };
        }
        const F = st.frame + Math.ceil(until);
        const frameOf = (sampleA) => Math.round(F + (conv(sampleA) - startA) / perFrame);
        const lanes = { A: { low: [[], []], mid: [[], []], high: [[], []], gain: [[], []] }, B: { low: [[], []], mid: [[], []], high: [[], []], gain: [[], []] } };
        for (const p of sch.points) {
          const f = frameOf(p.sampleA);
          for (const [k, eq, g] of [["A", p.state.eqA, p.state.gainA], ["B", p.state.eqB, p.state.gainB]]) {
            for (const band of ["low", "mid", "high"]) {
              lanes[k][band][0].push(f);
              lanes[k][band][1].push(DB(eq[band]));
            }
            lanes[k].gain[0].push(f);
            lanes[k].gain[1].push(g);
          }
        }
        return { ok: true, startFrame: F, endFrame: frameOf(sch.startSampleA + sch.windowSamplesA), startSampleA: startA, startSampleB: conv(sch.startSampleB), rateB: sch.rateB, bpmA: plan2.sync.bpmA, bpmB: plan2.sync.bpmB, lanes, secondsUntil: until / st.sr };
      }
      module.exports = { buildTransition: buildTransition2 };
    }
  });

  // src/lib/mix/types.ts
  var MIX_BARS = 64;
  var BEATS_PER_BAR = 4;
  var MIX_BEATS = MIX_BARS * BEATS_PER_BAR;
  var CUT_DB = -60;

  // src/lib/mix/curves.ts
  var ss = (t) => {
    const u = Math.max(0, Math.min(1, t));
    return u * u * (3 - 2 * u);
  };
  var per = (f) => Array.from({ length: MIX_BEATS + 1 }, (_, b) => ({ beat: b, v: Math.round(f(b) * 1e3) / 1e3 }));
  var DEFAULT_CUT_ENDS = [112, 176, 240];
  var RAMP_BEATS = 16;
  function cutStarts(ends = DEFAULT_CUT_ENDS, ramp = RAMP_BEATS) {
    return ends.map((e) => e - ramp);
  }
  function validateTiming(ends, ramp) {
    if (ends.length !== 3) return "three cuts are needed (one per band)";
    if (!(ramp >= BEATS_PER_BAR)) return "a cut ramp must be at least one bar";
    for (let i = 0; i < 3; i++) {
      if (ends[i] % BEATS_PER_BAR !== 0 || ramp % BEATS_PER_BAR !== 0) return "cuts must start and end on bar lines";
      if (ends[i] - ramp < 0 || ends[i] > MIX_BEATS) return "cut outside the 64 bars";
      if (i && ends[i] - ramp < ends[i - 1]) return "cuts overlap: one band leaves at a time";
    }
    return null;
  }
  function peelCurves(order, ends = DEFAULT_CUT_ENDS, ramp = RAMP_BEATS) {
    const err = validateTiming(ends, ramp);
    if (err) throw new Error(err);
    if (new Set(order).size !== 3) throw new Error("order must list low, mid, high once each");
    const lane = (band) => {
      const i = order.indexOf(band), e = ends[i], s = e - ramp;
      return per((b) => CUT_DB * ss((b - s) / ramp));
    };
    const flatDb = () => ({ low: per(() => 0), mid: per(() => 0), high: per(() => 0) });
    return { gainA: per(() => 1), gainB: per(() => 1), eqA: { low: lane("low"), mid: lane("mid"), high: lane("high") }, eqB: flatDb() };
  }
  var MAX_LIFT_DB = 6;
  var smooth = (v, w) => v.map((_, i) => {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - w); k <= Math.min(v.length - 1, i + w); k++) {
      s += v[k];
      c++;
    }
    return s / c;
  });
  function compensate(c, A, B, maxLiftDb = MAX_LIFT_DB, C) {
    const eqB = { low: [], mid: [], high: [] };
    for (const band of ["low", "mid", "high"]) {
      const a = smooth(A[band], 8), b = smooth(B[band], 8), x = C ? smooth(C[band], 8) : null;
      eqB[band] = Array.from({ length: MIX_BEATS + 1 }, (_, i) => {
        const k = Math.min(i, MIX_BEATS - 1), gA = Math.pow(10, c.eqA[band][i].v / 10), cr = x ? x[k] : 0, target = a[k] + b[k] + 2 * cr, need2 = b[k] > 1e-12 ? (target - a[k] * gA - 2 * cr * Math.sqrt(gA)) / b[k] : 1;
        return { beat: i, v: Math.round(Math.max(0, Math.min(maxLiftDb, 10 * Math.log10(Math.max(need2, 1)))) * 1e3) / 1e3 };
      });
    }
    return { ...c, eqB };
  }

  // src/lib/mix/level.ts
  var pw = (db) => Math.pow(10, db / 10);
  var lerp = (pts, b) => {
    if (b <= pts[0].beat) return pts[0].v;
    for (let i = 1; i < pts.length; i++) if (b <= pts[i].beat) {
      const p = pts[i - 1], q = pts[i], u = q.beat === p.beat ? 1 : (b - p.beat) / (q.beat - p.beat);
      return p.v + (q.v - p.v) * u;
    }
    return pts[pts.length - 1].v;
  };
  function predictedLevel(c, A, B) {
    const out = [];
    for (let b = 0; b < MIX_BEATS; b++) {
      const m = b + 0.5, gA = lerp(c.gainA, m) ** 2, gB = lerp(c.gainB, m) ** 2;
      out.push(gA * (A.low[b] * pw(lerp(c.eqA.low, m)) + A.mid[b] * pw(lerp(c.eqA.mid, m)) + A.high[b] * pw(lerp(c.eqA.high, m))) + gB * (B.low[b] * pw(lerp(c.eqB.low, m)) + B.mid[b] * pw(lerp(c.eqB.mid, m)) + B.high[b] * pw(lerp(c.eqB.high, m))));
    }
    return out;
  }
  function worstDipDb(level) {
    const bar = (b0) => level.slice(b0, b0 + 4).reduce((s, v) => s + v, 0) / 4;
    let ref = 0;
    for (let b = 0; b < 16; b += 4) ref += bar(b) / 4;
    ref = ref || 1e-12;
    let worst = 0;
    for (let b = 0; b + 4 <= level.length; b += 2) worst = Math.min(worst, 10 * Math.log10((bar(b) + 1e-12) / ref));
    return worst;
  }
  function split(x, sr, pos, n) {
    const aL = 1 - Math.exp(-2 * Math.PI * 575 / sr), aH = 1 - Math.exp(-2 * Math.PI * Math.min(4e3, sr * 0.45) / sr), low = new Float32Array(n), mid = new Float32Array(n), high = new Float32Array(n);
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, h1 = 0, h2 = 0;
    for (let i = 0; i < n; i++) {
      const p = pos(i), j = Math.floor(p), f = p - j, s = j >= 0 && j + 1 < x.length ? x[j] * (1 - f) + x[j + 1] * f : 0;
      l1 += aL * (s - l1);
      l2 += aL * (l1 - l2);
      l3 += aL * (l2 - l3);
      l4 += aL * (l3 - l4);
      h1 += aH * (s - h1);
      h2 += aH * (h1 - h2);
      low[i] = l4;
      high[i] = s - h2;
      mid[i] = s - l4 - (s - h2);
    }
    return { low, mid, high };
  }
  function pairBands(xA, xB, sampleRate, startA, startB, rateB, samplesPerBeat) {
    const n = Math.round(MIX_BEATS * samplesPerBeat), a = split(xA, sampleRate, (i) => startA + i, n), b = split(xB, sampleRate, (i) => startB + i * rateB, n);
    const A = { low: [], mid: [], high: [] }, B = { low: [], mid: [], high: [] }, C = { low: [], mid: [], high: [] };
    for (let k = 0; k < MIX_BEATS; k++) {
      const i0 = Math.floor(k * samplesPerBeat), i1 = Math.min(n, Math.floor((k + 1) * samplesPerBeat)), c = Math.max(1, i1 - i0);
      for (const band of ["low", "mid", "high"]) {
        let sa = 0, sb = 0, sc = 0;
        const u = a[band], v = b[band];
        for (let i = i0; i < i1; i++) {
          sa += u[i] * u[i];
          sb += v[i] * v[i];
          sc += u[i] * v[i];
        }
        A[band].push(sa / c);
        B[band].push(sb / c);
        C[band].push(sc / c);
      }
    }
    return { A, B, C };
  }
  function predictedLevelX(c, A, B, C) {
    const out = [];
    for (let b = 0; b < MIX_BEATS; b++) {
      const m = b + 0.5, gA = lerp(c.gainA, m), gB = lerp(c.gainB, m);
      let p = 0;
      for (const band of ["low", "mid", "high"]) {
        const ea = Math.pow(10, lerp(c.eqA[band], m) / 20), eb = Math.pow(10, lerp(c.eqB[band], m) / 20);
        p += gA * gA * ea * ea * A[band][b] + gB * gB * eb * eb * B[band][b] + 2 * gA * gB * ea * eb * C[band][b];
      }
      out.push(p);
    }
    return out;
  }

  // src/lib/mix/sync.ts
  var MIN_CONFIDENCE = 0.5;
  function foldRatio(bpmA, bpmB) {
    let r = bpmA / bpmB, fold = "none";
    while (r > 1.5) {
      r /= 2;
      fold = "half";
    }
    while (r < 0.75) {
      r *= 2;
      fold = "double";
    }
    return { rate: r, fold };
  }
  var inSpans = (spans, a, b) => spans.some((s) => s.from <= a && s.to >= b);
  function grab(o, name) {
    if (!o.tempo.value) return { ok: false, reason: `${name}: no tempo (${o.tempo.reason ?? "unknown"})` };
    if (!o.beatgrid.value) return { ok: false, reason: `${name}: no beat grid (${o.beatgrid.reason ?? "unknown"})` };
    const conf = Math.min(o.tempo.confidence ?? 0, o.beatgrid.confidence ?? 0);
    if (conf < MIN_CONFIDENCE) return { ok: false, reason: `${name}: grid confidence ${conf.toFixed(2)} is below ${MIN_CONFIDENCE}; not mixing on a guess` };
    if (o.tempo.value.variable) return { ok: false, reason: `${name}: variable tempo, fixed 64-bar mix not attempted` };
    if (o.beatgrid.value.beatsPerBar !== 4) return { ok: false, reason: `${name}: meter is ${o.beatgrid.value.beatsPerBar}/4, only 4/4 is supported` };
    return { beats: o.beatgrid.value.beatsSamples, downs: o.beatgrid.value.downbeatSamples, bpm: o.tempo.value.bpm, sr: o.sampleRate, conf, spans: o.mixRegions.value?.drumSpansSec ?? null, dur: o.durationSec };
  }
  var beatIdx = (g, s) => g.beats.indexOf(s);
  function planSync(A, B) {
    const a = grab(A, "track A"), b = grab(B, "track B");
    if ("ok" in a) return a;
    if ("ok" in b) return b;
    const { rate, fold } = foldRatio(a.bpm, b.bpm);
    const beatsNeeded = MIX_BEATS + 1;
    const aCand = [];
    for (let i = 0; i < a.downs.length; i += 4) {
      const k = beatIdx(a, a.downs[i]);
      if (k >= 0 && k + beatsNeeded <= a.beats.length) aCand.push(k);
    }
    if (!aCand.length) return { ok: false, reason: "track A has no downbeat with 64 bars of measured grid after it" };
    const onDrums = (g, k) => g.spans ? inSpans(g.spans, g.beats[k] / g.sr, g.beats[k + MIX_BEATS] / g.sr) : null;
    const pickA = [...aCand].reverse().find((k) => onDrums(a, k) === true) ?? (a.spans ? null : aCand[aCand.length - 1]);
    if (pickA == null) return { ok: false, reason: "no 64-bar window in track A sits inside its drum-backed spans (golden rule)" };
    const bCand = [];
    for (let i = 0; i < b.downs.length; i += 4) {
      const k = beatIdx(b, b.downs[i]);
      if (k >= 0 && k + beatsNeeded <= b.beats.length) bCand.push(k);
    }
    const pickB = bCand.find((k) => onDrums(b, k) === true) ?? (b.spans ? null : bCand[0]);
    if (pickB == null) return { ok: false, reason: "no 64-bar window in track B sits inside its drum-backed spans (golden rule)" };
    const tA0 = a.beats[pickA] / a.sr, tB0 = b.beats[pickB] / b.sr;
    let mx = 0, sum = 0;
    for (let j = 0; j < MIX_BEATS; j++) {
      const ta = a.beats[pickA + j] / a.sr - tA0, tb = (b.beats[pickB + j] / b.sr - tB0) / rate;
      const e = Math.abs(ta - tb) * 1e3;
      mx = Math.max(mx, e);
      sum += e;
    }
    return { rateB: rate, bpmA: a.bpm, bpmB: b.bpm, foldedB: fold, startSampleA: a.beats[pickA], startSampleB: b.beats[pickB], sampleRate: a.sr, startBarA: Math.round(pickA / BEATS_PER_BAR), startBarB: Math.round(pickB / BEATS_PER_BAR), maxBeatErrorMs: mx, meanBeatErrorMs: sum / MIX_BEATS, windowOnDrumsA: onDrums(a, pickA), windowOnDrumsB: onDrums(b, pickB) };
  }

  // src/lib/mix/render.ts
  function evaluateMix(c, beat) {
    const b = Math.max(0, Math.min(MIX_BEATS, beat)), e = (l) => ({ low: lerp(l.low, b), mid: lerp(l.mid, b), high: lerp(l.high, b) });
    return { gainA: lerp(c.gainA, b), gainB: lerp(c.gainB, b), eqA: e(c.eqA), eqB: e(c.eqB) };
  }
  function toSchedule(p, step = 4) {
    const spb = 60 / p.sync.bpmA * p.sync.sampleRate, pts = [];
    for (let b = 0; b <= MIX_BEATS; b += step) pts.push({ sampleA: Math.round(p.sync.startSampleA + b * spb), state: evaluateMix(p.curves, b) });
    return { sampleRate: p.sync.sampleRate, startSampleA: p.sync.startSampleA, startSampleB: p.sync.startSampleB, rateB: p.sync.rateB, samplesPerBeatA: spb, windowSamplesA: Math.round(MIX_BEATS * spb), points: pts };
  }
  var readLin = (x, pos) => {
    const i = Math.floor(pos);
    if (i < 0 || i + 1 >= x.length) return 0;
    const f = pos - i;
    return x[i] * (1 - f) + x[i + 1] * f;
  };
  var Bands = class {
    l1 = 0;
    l2 = 0;
    l3 = 0;
    l4 = 0;
    h1 = 0;
    h2 = 0;
    aL;
    aH;
    constructor(sr) {
      this.aL = 1 - Math.exp(-2 * Math.PI * 575 / sr);
      this.aH = 1 - Math.exp(-2 * Math.PI * Math.min(4e3, sr * 0.45) / sr);
    }
    run(s, gl, gm, gh) {
      this.l1 += this.aL * (s - this.l1);
      this.l2 += this.aL * (this.l1 - this.l2);
      this.l3 += this.aL * (this.l2 - this.l3);
      this.l4 += this.aL * (this.l3 - this.l4);
      this.h1 += this.aH * (s - this.h1);
      this.h2 += this.aH * (this.h1 - this.h2);
      const low = this.l4, high = s - this.h2, mid = s - low - high;
      return low * gl + mid * gm + high * gh;
    }
  };
  var lin = (db) => Math.pow(10, db / 20);
  function renderWindow(p, A, B) {
    const sr = p.sync.sampleRate, spb = 60 / p.sync.bpmA * sr, n = Math.round(MIX_BEATS * spb), out = new Float32Array(n), ba = new Bands(sr), bb = new Bands(sr);
    for (let i = 0; i < n; i++) {
      if (i % 64 === 0 || i === 0) {
      }
      const beat = i / spb, s = evaluateMix(p.curves, beat);
      const a = ba.run(A[p.sync.startSampleA + i] ?? 0, lin(s.eqA.low), lin(s.eqA.mid), lin(s.eqA.high)) * s.gainA;
      const b = bb.run(readLin(B, p.sync.startSampleB + i * p.sync.rateB), lin(s.eqB.low), lin(s.eqB.mid), lin(s.eqB.high)) * s.gainB;
      out[i] = a + b;
    }
    return out;
  }
  function renderedWorstDipDb(out, samplesPerBeat) {
    const bar = (k) => {
      let s = 0;
      const i0 = Math.round(k * 4 * samplesPerBeat), i1 = Math.min(out.length, Math.round((k + 1) * 4 * samplesPerBeat));
      for (let i = i0; i < i1; i++) s += out[i] * out[i];
      return s / Math.max(1, i1 - i0);
    };
    const ref = (bar(0) + bar(1) + bar(2) + bar(3)) / 4 + 1e-12;
    let w = 0;
    for (let k = 4; k < 64; k++) w = Math.min(w, 10 * Math.log10((bar(k) + 1e-12) / ref));
    return w;
  }

  // src/lib/mix/compat.ts
  function camelotScore(a, b) {
    const p = (s) => {
      const m = /^(\d{1,2})([AB])$/.exec(s.trim().toUpperCase());
      return m ? { n: +m[1], l: m[2] } : null;
    };
    const x = p(a), y = p(b);
    if (!x || !y || x.n < 1 || x.n > 12 || y.n < 1 || y.n > 12) return null;
    const d = Math.min((x.n - y.n + 12) % 12, (y.n - x.n + 12) % 12), same = x.l === y.l;
    if (d === 0 && same) return { score: 1, why: `same key ${a}` };
    if (d === 0) return { score: 0.9, why: `relative keys ${a} / ${b}` };
    if (d === 1 && same) return { score: 0.9, why: `neighbours on the Camelot wheel ${a} / ${b}` };
    if (d === 2 && same) return { score: 0.6, why: `two steps apart ${a} / ${b}` };
    if (d === 1) return { score: 0.4, why: `one step and the other mode ${a} / ${b}` };
    return { score: 0.1, why: `keys clash ${a} / ${b}` };
  }
  function energyScore(a, b) {
    const la = a.energy.value?.lufs, lb = b.energy.value?.lufs;
    if (la == null || lb == null) return { score: null, confidence: null, why: "loudness not measured on both tracks" };
    const gap = Math.abs(la - lb);
    return { score: Math.max(0, 1 - gap / 6), confidence: Math.min(a.energy.confidence ?? 0.6, b.energy.confidence ?? 0.6), why: `loudness gap ${gap.toFixed(1)} LU` };
  }
  function compatibility(a, b) {
    const notes = [];
    let key;
    if (a.key.value && b.key.value) {
      const k = camelotScore(a.key.value.camelot, b.key.value.camelot);
      key = k ? { score: k.score, confidence: Math.min(a.key.confidence ?? 0.6, b.key.confidence ?? 0.6), why: k.why } : { score: null, confidence: null, why: "Camelot code not readable" };
    } else key = { score: null, confidence: null, why: "key not measured on both tracks" };
    const energy = energyScore(a, b), parts = [key, energy].filter((p) => p.score != null);
    if (key.score != null && key.score < 0.5) notes.push("key clash: 64 bars of both tracks together will sound off, shift one key or pick another pair");
    if (energy.score != null && energy.score < 0.5) notes.push("large loudness gap between the tracks");
    if (!parts.length) notes.push("no key or energy data: compatibility unknown, not assumed good");
    return { key, energy, score: parts.length ? parts.reduce((s, p) => s + p.score, 0) / parts.length : null, confidence: parts.length ? Math.min(...parts.map((p) => p.confidence)) : null, notes };
  }

  // src/lib/mix/plan.ts
  var MAX_BEAT_ERROR_MS = 10;
  function extras(A, B, sync, order) {
    const compat = compatibility(A, B), li = order.indexOf("low"), beat = DEFAULT_CUT_ENDS[li] - RAMP_BEATS / 2, spb = 60 / sync.bpmA * sync.sampleRate;
    const confidence = Math.min(A.tempo.confidence ?? 0, A.beatgrid.confidence ?? 0, B.tempo.confidence ?? 0, B.beatgrid.confidence ?? 0);
    const explanation = [`64 bars, both tracks together, A leaves ${order.join(" then ")} by EQ cuts only`, `bass swap at bar ${beat / 4 + 1} (beat ${beat}) of the window`, `tempo: B at ${sync.rateB.toFixed(4)}x to match ${sync.bpmA.toFixed(2)} BPM, measured beat error max ${sync.maxBeatErrorMs.toFixed(2)} ms`, `key: ${compat.key.why}`, `energy: ${compat.energy.why}`, ...compat.notes];
    return { compat, confidence, bassSwap: { beat, bar: beat / 4 + 1, sampleA: Math.round(sync.startSampleA + beat * spb) }, explanation };
  }
  var ORDERS = [["high", "mid", "low"], ["mid", "high", "low"], ["high", "low", "mid"], ["mid", "low", "high"], ["low", "high", "mid"], ["low", "mid", "high"]];
  function chooseOrder(A, B, C) {
    let best = { order: ORDERS[0], dipDb: -Infinity };
    for (const o of ORDERS) {
      const cv = compensate(peelCurves(o), A, B, void 0, C), d = worstDipDb(C ? predictedLevelX(cv, A, B, C) : predictedLevel(cv, A, B));
      if (d > best.dipDb + 1e-9) best = { order: o, dipDb: d };
    }
    return best;
  }
  function planMix64(A, B, bands) {
    const sync = planSync(A, B);
    if ("ok" in sync) return sync;
    if (sync.maxBeatErrorMs > MAX_BEAT_ERROR_MS) return { ok: false, reason: `measured beat error over the 64 bars is ${sync.maxBeatErrorMs.toFixed(1)} ms (limit ${MAX_BEAT_ERROR_MS} ms): the grids do not stay locked, not mixing` };
    const warnings = [];
    if (sync.foldedB !== "none") warnings.push(`B tempo folded by ${sync.foldedB}-time to ${sync.rateB.toFixed(3)}x`);
    if (Math.abs(sync.rateB - 1) > 0.08) warnings.push(`B is stretched ${((sync.rateB - 1) * 100).toFixed(1)}%: key-lock quality matters, check by ear`);
    let order = ORDERS[0], dip = null;
    if (bands) {
      const c = chooseOrder(bands.A, bands.B);
      order = c.order;
      dip = worstDipDb(predictedLevel(compensate(peelCurves(order), bands.A, bands.B), bands.A, bands.B));
      if (dip < -3) warnings.push(`predicted level dip ${dip.toFixed(1)} dB (model, not a render): check by ear`);
    } else warnings.push("no band energies given: leaving order is the default (highs, mids, bass last), level dip not predicted");
    const ex = extras(A, B, sync, order);
    if (ex.compat.notes.some((n) => /clash/.test(n))) warnings.push("key clash between the tracks");
    return { ok: true, sync, curves: bands ? compensate(peelCurves(order), bands.A, bands.B) : peelCurves(order), order, cutStartBeats: cutStarts(), cutEndBeats: DEFAULT_CUT_ENDS, predictedWorstDipDb: dip, warnings, ...ex };
  }
  var MAX_DIP_DB = 3;
  var LIFT_RATIO = Math.pow(10, MAX_LIFT_DB / 10);
  function lackingBands(A, B) {
    const m = (v) => v.reduce((s, q) => s + q, 0) / v.length;
    return ["low", "mid", "high"].filter((b) => m(A[b]) > 1e-9 && m(B[b]) * LIFT_RATIO < m(A[b]) * 0.5 * 1);
  }
  function planMix64FromAudio(A, B, xA, xB) {
    const base = planSync(A, B);
    if ("ok" in base) return base;
    const sr = base.sampleRate, spb = 60 / base.bpmA * sr, pb = pairBands(xA, xB, sr, base.startSampleA, base.startSampleB, base.rateB, spb), bands = { A: pb.A, B: pb.B };
    const first = planMix64(A, B, bands);
    if (!first.ok) return first;
    let best = null;
    for (const o of ORDERS) {
      const p = { ...first, order: o, curves: compensate(peelCurves(o), bands.A, bands.B, void 0, pb.C) };
      const d = renderedWorstDipDb(renderWindow(p, xA, xB), spb);
      if (!best || d > best.dip + 1e-9) best = { order: o, dip: d };
    }
    const lacking = lackingBands(bands.A, bands.B), b = best;
    if (b.dip < -MAX_DIP_DB) return { ok: false, reason: `best of 6 leaving orders still dips ${b.dip.toFixed(1)} dB in the rendered output (limit ${MAX_DIP_DB} dB)${lacking.length ? "; track B lacks: " + lacking.join(", ") : ""}` };
    const warnings = [...first.warnings.filter((w) => !/level dip/.test(w))];
    if (lacking.length) warnings.push("track B is thin in: " + lacking.join(", ") + "; those bands of A leave last");
    return { ...first, order: b.order, curves: compensate(peelCurves(b.order), bands.A, bands.B, void 0, pb.C), predictedWorstDipDb: b.dip, warnings, ...extras(A, B, base, b.order) };
  }

  // src/lib/mix/drift.ts
  var DEFAULT_DRIFT = { kp: 12e-5, ki: 3e-5, maxTrim: 5e-3, slew: 4e-4, deadbandMs: 0.15, lostMs: 40 };
  var driftInit = () => ({ integral: 0, trim: 0, status: "locked" });
  function driftStep(s, errMs, cfg = DEFAULT_DRIFT) {
    if (!Number.isFinite(errMs)) return { ...s, status: "lost" };
    if (Math.abs(errMs) >= cfg.lostMs) return { integral: 0, trim: 0, status: "lost" };
    const e = Math.abs(errMs) < cfg.deadbandMs ? 0 : errMs;
    let integral = s.integral + e;
    const raw = cfg.kp * e + cfg.ki * integral;
    let trim = Math.max(s.trim - cfg.slew, Math.min(s.trim + cfg.slew, raw));
    const lim = Math.max(-cfg.maxTrim, Math.min(cfg.maxTrim, trim)), sat = lim !== trim;
    trim = lim;
    if (sat || raw !== trim) integral = s.integral;
    return { integral, trim, status: sat ? "saturated" : e === 0 && Math.abs(trim) < 1e-6 ? "locked" : "correcting" };
  }

  // src/lib/loops/index.ts
  var loops_exports = {};
  __export(loops_exports, {
    BEAT_LOOP_LENGTHS: () => BEAT_LOOP_LENGTHS,
    BeatMap: () => BeatMap,
    LoopPlayer: () => LoopPlayer,
    MAX_SEGMENTS: () => MAX_SEGMENTS,
    MIN_LOOP_SAMPLES: () => MIN_LOOP_SAMPLES,
    convertLoop: () => convertLoop,
    doubleLoop: () => doubleLoop,
    halveLoop: () => halveLoop,
    makeBeatLoop: () => makeBeatLoop,
    makeManualLoop: () => makeManualLoop,
    moveLoop: () => moveLoop,
    validateLoop: () => validateLoop
  });

  // src/lib/loops/beatmap.ts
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
    sampleRate;
    beats;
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

  // src/lib/loops/loop.ts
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

  // src/lib/loops/loopplayer.ts
  var MAX_SEGMENTS = 64;
  var LoopPlayer = class {
    /** segment i: output frames [outFrame[i], outFrame[i]+frames[i]) read source at srcStart[i] + k*speed */
    outFrame = new Int32Array(MAX_SEGMENTS);
    frames = new Int32Array(MAX_SEGMENTS);
    srcStart = new Float64Array(MAX_SEGMENTS);
    /** where the track would be if the loop had never engaged (slip / loop roll) */
    slipPos = 0;
    start = 0;
    end = 0;
    active = false;
    slip = false;
    /** the result object is reused */
    result = { segments: 0, overflow: false, wraps: 0 };
    totalWraps = 0;
    overflowBlocks = 0;
    badSpeedBlocks = 0;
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

  // src/ui/ui.js
  var import_cues = __toESM(require_cues());
  var import_g31_loops_library = __toESM(require_g31_loops_library());

  // src/lib/panels/model.ts
  var pct = (c) => c == null ? "no confidence value" : `${Math.round(c * 100)}%`;
  var missing = (p, what) => p.value ? null : `${what}: not available${p.reason ? ", " + p.reason : ""}`;
  function genreView(o) {
    const g = o.genre, v = g.value;
    if (!v) return { primary: null, confidence: "", secondary: "", subgenres: "", characteristics: "", evidence: [], version: null, note: missing(g, "Genre") };
    return {
      primary: v.primary,
      confidence: pct(g.confidence),
      version: v.classifierVersion,
      evidence: v.evidence,
      secondary: "not available: the classifier returns one genre per track, no secondary genres yet",
      subgenres: v.subGenres.length ? v.subGenres.join(", ") : "none found",
      characteristics: "not available: no characteristics are computed yet",
      note: v.source === "tag" ? "taken from the file tag, not from the audio" : "estimated from the audio, never exact"
    };
  }
  function gridView(o) {
    const b = o.beatgrid.value;
    if (!b) return { status: "unavailable", lines: [missing(o.beatgrid, "Beat grid")] };
    const c = o.beatgrid.confidence, drift2 = b.driftMs, lines = [`${b.beatsSamples.length} beats, ${b.downbeatSamples.length} bars, ${b.beatsPerBar} beats per bar`, `confidence ${pct(c)}`, drift2 == null ? "drift not measured" : `drift ${drift2.toFixed(1)} ms from a constant tempo`];
    if (o.tempo.value?.variable) lines.push("tempo varies: the grid follows the track");
    lines.push(...o.notes);
    const weak = (c ?? 0) < 0.6 || drift2 != null && drift2 > 10 || o.notes.length > 0;
    return { status: weak ? "weak" : "valid", lines };
  }
  function convertSamples(pos, fromRate, toRate) {
    const n = BigInt(pos) * BigInt(toRate), d = BigInt(fromRate);
    return Number((2n * n + d) / (2n * d));
  }
  function cueRow(c, playbackRate = c.sampleRate) {
    const at = playbackRate === c.sampleRate ? c.samplePosition : convertSamples(c.samplePosition, c.sampleRate, playbackRate);
    const sec2 = c.samplePosition / c.sampleRate, m = Math.floor(sec2 / 60);
    return `${c.cueId} (${c.type}): sample ${c.samplePosition} at ${c.sampleRate} Hz${playbackRate !== c.sampleRate ? `, ${at} at ${playbackRate} Hz` : ""}, ${m}:${(sec2 - m * 60).toFixed(3).padStart(6, "0")}, ${c.beatPosition == null ? "beat ?" : "beat " + c.beatPosition}, ${c.barPosition == null ? "bar ?" : "bar " + c.barPosition}, ${c.phrasePosition == null ? "phrase ?" : "phrase " + c.phrasePosition}, ${pct(c.confidence)}`;
  }
  function latencyView(s) {
    const base = s.measuredEndToEndMs !== null ? s.measuredEndToEndMs : s.deviceReportedMs + s.processingMs, comp = base + s.userOffsetMs;
    const status = s.measuredEndToEndMs !== null ? "calibrated (measured)" : "estimated only (not calibrated)";
    const buf = s.bufferFrames ? `${s.bufferFrames} frames, ${(s.bufferFrames / s.sampleRate * 1e3).toFixed(1)} ms` : "not exposed by this browser";
    const f1 = (v) => v.toFixed(1) + " ms";
    return { compensationMs: comp, status, rows: [
      ["Audio device", s.deviceLabel || s.deviceId || "default output"],
      ["Sample rate", `${s.sampleRate} Hz`],
      ["Buffer size", buf],
      ["Device-reported latency", f1(s.deviceReportedMs)],
      ["Estimated processing latency", f1(s.processingMs)],
      ["Measured end-to-end latency", s.measuredEndToEndMs === null ? "not measured" : f1(s.measuredEndToEndMs)],
      ["Your calibration offset", f1(s.userOffsetMs)],
      ["Estimated output latency used for compensation", f1(comp)],
      ["Processing load", s.loadPct == null ? "not measured" : s.loadPct.toFixed(0) + "%"],
      ["Underruns", s.underruns == null ? "not counted in this build" : String(s.underruns)],
      ["Overruns", s.overruns == null ? "not counted in this build" : String(s.overruns)],
      ["Calibration status", status]
    ] };
  }
  function snapshotFromContext(ctx2, deviceLabel = null, userOffsetMs = 0) {
    return { deviceId: null, deviceLabel, sampleRate: ctx2?.sampleRate ?? 0, bufferFrames: null, deviceReportedMs: ((ctx2?.baseLatency ?? 0) + (ctx2?.outputLatency ?? 0)) * 1e3, processingMs: 0, measuredEndToEndMs: null, userOffsetMs, underruns: null, overruns: null, loadPct: null };
  }
  var yn = (v) => v === null ? "unknown" : v ? "yes" : "no";
  function mixPlanView(p, nameA = "outgoing", nameB = "incoming") {
    const s = p.sync, sc = (x) => x === null ? "not scored" : x.toFixed(2);
    return { warnings: p.warnings, fields: [
      ["From deck", nameA],
      ["To deck", nameB],
      ["Start cue", `bar ${s.startBarA} of ${nameA}, bar ${s.startBarB} of ${nameB}`],
      ["Duration", "64 bars"],
      ["Tempo", `${s.bpmA.toFixed(2)} and ${s.bpmB.toFixed(2)} BPM, ${nameB} at ${s.rateB.toFixed(4)}x`],
      ["Measured beat error", `max ${s.maxBeatErrorMs.toFixed(1)} ms, mean ${s.meanBeatErrorMs.toFixed(1)} ms over the window`],
      ["Window on drums", `${nameA}: ${yn(s.windowOnDrumsA)}, ${nameB}: ${yn(s.windowOnDrumsB)}`],
      ["EQ strategy", `${nameA} leaves ${p.order.join(", then ")} by EQ cuts only; volume stays flat`],
      ["Bass swap", `bar ${p.bassSwap.bar} (beat ${p.bassSwap.beat}), ${nameA} sample ${p.bassSwap.sampleA}`],
      ["Key", `${sc(p.compat.key.score)}: ${p.compat.key.why}`],
      ["Energy", `${sc(p.compat.energy.score)}: ${p.compat.energy.why}`],
      ["Predicted worst level dip", p.predictedWorstDipDb === null ? "not predicted (no audio given)" : `${p.predictedWorstDipDb.toFixed(1)} dB`],
      ["Confidence", `${pct(p.confidence)} (weakest tempo or beat grid of the two)`],
      ["Why", p.explanation.join("; ")]
    ] };
  }

  // src/lib/panels/editModel.ts
  var run = (ok, f) => {
    try {
      f();
      return { ok: true, message: ok };
    } catch (e) {
      return { ok: false, message: String(e?.message || e) };
    }
  };
  var need = (lib, id) => {
    const t = lib.get(id);
    if (!t) throw new Error(`unknown track ${id}`);
    return t;
  };
  var msToSamples = (ms, sampleRate) => Math.round(ms * sampleRate / 1e3);
  function nextCueId(cues) {
    let n = 1;
    const used = new Set(cues.map((c) => c.cueId));
    while (used.has("manual_" + n)) n++;
    return "manual_" + n;
  }
  var CUE_TYPES = ["mix-in", "phrase", "drop", "breakdown", "transition", "mix-out", "user"];
  function addCueAtPlayhead(lib, id, playheadSample, type = "user", snap = true) {
    return run("Cue added" + (snap ? " on the nearest beat" : ""), () => {
      const t = need(lib, id);
      lib.addCueAt(id, nextCueId(t.cues), type, playheadSample, { snap });
    });
  }
  function moveCueByMs(lib, id, cueId, deltaMs) {
    return run(`Cue moved ${deltaMs > 0 ? "+" : ""}${deltaMs} ms, kept on re-analysis`, () => {
      const t = need(lib, id), c = t.cues.find((x) => x.cueId === cueId);
      if (!c) throw new Error(`no cue ${cueId}`);
      lib.moveCue(id, cueId, c.samplePosition + msToSamples(deltaMs, t.audio.sampleRate), { snap: false });
    });
  }
  function moveCueByBeats(lib, id, cueId, beats) {
    return run(`Cue moved ${beats > 0 ? "+" : ""}${beats} beat${Math.abs(beats) === 1 ? "" : "s"}`, () => {
      const t = need(lib, id), c = t.cues.find((x) => x.cueId === cueId), g = t.analysis?.beatgrid.value;
      if (!c) throw new Error(`no cue ${cueId}`);
      if (!g || g.beatsSamples.length < 2) throw new Error("no beat grid to move along");
      let i = 0, best = Infinity;
      g.beatsSamples.forEach((b, k) => {
        const d = Math.abs(b - c.samplePosition);
        if (d < best) {
          best = d;
          i = k;
        }
      });
      const j = i + beats;
      if (j < 0 || j >= g.beatsSamples.length) throw new Error("that is outside the beat grid");
      lib.moveCue(id, cueId, g.beatsSamples[j], { snap: false });
    });
  }
  var relabelCue = (lib, id, cueId, patch) => run("Cue updated", () => {
    lib.relabelCue(id, cueId, patch);
  });
  var removeCue = (lib, id, cueId) => run("Cue removed", () => {
    lib.removeCue(id, cueId);
  });
  function nudgeGridMs(lib, id, deltaMs) {
    return run(`Grid moved ${deltaMs > 0 ? "+" : ""}${deltaMs} ms and locked`, () => {
      const t = need(lib, id);
      lib.nudgeGrid(id, msToSamples(deltaMs, t.audio.sampleRate));
    });
  }
  function setDownbeatAt(lib, id, playheadSample) {
    return run("Bar 1 set at the nearest beat, grid locked", () => {
      const t = need(lib, id), g = t.analysis?.beatgrid.value;
      if (!g || !g.beatsSamples.length) throw new Error("no beat grid");
      let i = 0, best = Infinity;
      g.beatsSamples.forEach((b, k) => {
        const d = Math.abs(b - playheadSample);
        if (d < best) {
          best = d;
          i = k;
        }
      });
      lib.setGrid(id, g.beatsSamples, { beatsPerBar: g.beatsPerBar, firstDownbeatIndex: i % g.beatsPerBar });
    });
  }
  var setBeatsPerBar = (lib, id, bpb) => run(`${bpb} beats per bar, grid locked`, () => {
    const g = need(lib, id).analysis?.beatgrid.value;
    if (!g) throw new Error("no beat grid");
    lib.setGrid(id, g.beatsSamples, { beatsPerBar: bpb, firstDownbeatIndex: 0 });
  });
  var unlockGrid = (lib, id) => run("Grid unlocked: the next analysis may replace it", () => {
    lib.unlockGrid(id);
  });
  function gridLockText(t) {
    return t.gridLockedByUser ? "Grid locked by you: re-analysis keeps it." : "Grid from the analyzer: re-analysis may replace it.";
  }

  // src/ui/trackpanels.js
  var h = (tag, props = {}, kids = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "text") e.textContent = v;
      else if (k === "onclick" || k === "onchange") e[k] = v;
      else e.setAttribute(k, v);
    }
    for (const c of [].concat(kids)) if (c) e.append(c);
    return e;
  };
  var rows = (r) => h("dl", { class: "pdl" }, r.flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })]));
  var sec = (title, ...kids) => h("section", { class: "panel" }, [h("h5", { text: title }), ...kids]);
  var btn = (label, fn, aria) => h("button", Object.assign({ type: "button", class: "tiny", text: label, onclick: fn }, aria ? { "aria-label": aria } : {}));
  function renderDeckPanels(root, { lib, d, playheadLibSample, onChange }) {
    root.replaceChildren();
    const t = d.libId && lib.get(d.libId);
    if (!t) {
      root.append(h("p", { class: "dim", text: "No track in the library yet." }));
      return;
    }
    const o = t.analysis || d.analysis;
    let msg = null;
    const go = (r) => {
      msg = r;
      if (r.ok) onChange();
      else renderDeckPanels(root, { lib, d, playheadLibSample, onChange });
    };
    const status = () => msg && h("p", { class: "dim", role: "status", text: (msg.ok ? "" : "Not done: ") + msg.message });
    if (o) {
      const g = genreView(o);
      root.append(sec("GENRE", g.primary === null ? h("p", { class: "dim", text: g.note }) : rows([["Primary", `${g.primary} (${g.confidence})`], ["Secondary", g.secondary], ["Subgenres", g.subgenres], ["Characteristics", g.characteristics], ["Evidence", g.evidence.join("; ")], ["Note", g.note || ""]])));
      const gv = gridView(o);
      root.append(sec("BEAT GRID: " + gv.status.toUpperCase(), h("ul", {}, gv.lines.map((l) => h("li", { text: l })))));
    } else root.append(sec("GENRE AND BEAT GRID", h("p", { class: "dim", text: "Not analysed." })));
    const snap = h("input", { type: "checkbox", id: "snap" + d.i });
    snap.checked = d.snapCue !== false;
    snap.onchange = () => {
      d.snapCue = snap.checked;
    };
    root.append(sec(
      "EDIT CUES",
      h("div", { class: "row" }, [btn("ADD CUE AT PLAYHEAD", () => go(addCueAtPlayhead(lib, d.libId, playheadLibSample(), "user", snap.checked))), h("label", {}, [snap, " snap to beat"])]),
      t.cues.length === 0 ? h("p", { class: "dim", text: "No cues yet." }) : h("ul", {}, t.cues.map((c) => {
        const typeSel = h("select", { "aria-label": `Type of ${c.cueId}` }, [.../* @__PURE__ */ new Set([c.type, ...CUE_TYPES])].map((x) => h("option", { text: x })));
        typeSel.value = c.type;
        typeSel.onchange = () => go(relabelCue(lib, d.libId, c.cueId, { type: typeSel.value }));
        return h("li", {}, [
          h("span", { text: cueRow({ ...c, phrasePosition: null }) + (c.meta && c.meta.origin === "manual" ? " (yours)" : "") }),
          btn("-1 beat", () => go(moveCueByBeats(lib, d.libId, c.cueId, -1)), `Move ${c.cueId} one beat earlier`),
          btn("+1 beat", () => go(moveCueByBeats(lib, d.libId, c.cueId, 1)), `Move ${c.cueId} one beat later`),
          btn("-1 ms", () => go(moveCueByMs(lib, d.libId, c.cueId, -1)), `Move ${c.cueId} 1 ms earlier`),
          btn("+1 ms", () => go(moveCueByMs(lib, d.libId, c.cueId, 1)), `Move ${c.cueId} 1 ms later`),
          typeSel,
          btn("DELETE", () => go(removeCue(lib, d.libId, c.cueId)), `Delete ${c.cueId}`)
        ]);
      })),
      status()
    ));
    root.append(sec(
      "EDIT BEAT GRID",
      h("p", { class: "dim", text: gridLockText(t) }),
      h("div", { class: "row" }, [
        ...[-10, -1, 1, 10].map((x) => btn((x > 0 ? "+" : "") + x + " ms", () => go(nudgeGridMs(lib, d.libId, x)), `Move the grid ${x} ms`)),
        btn("BAR 1 AT PLAYHEAD", () => go(setDownbeatAt(lib, d.libId, playheadLibSample()))),
        ...[3, 4, 6].map((n) => btn(n + "/4", () => go(setBeatsPerBar(lib, d.libId, n)))),
        (() => {
          const b = btn("UNLOCK", () => go(unlockGrid(lib, d.libId)));
          b.disabled = !t.gridLockedByUser;
          return b;
        })()
      ]),
      status()
    ));
  }
  function renderLatency(root, ctx2, extra) {
    const s = Object.assign(snapshotFromContext(ctx2), { bufferFrames: 128, underruns: extra.gaps, userOffsetMs: 0 });
    const v = latencyView(s);
    root.replaceChildren(sec("AUDIO LATENCY", rows(v.rows), h("p", { class: "dim", text: `Status: ${v.status}. Underruns are gaps in the audio clock seen by the engine (dropped blocks); slow-but-on-time callbacks are not counted.` })));
    return v;
  }
  function renderMixPlan(root, plan2, nameA, nameB) {
    if (!plan2.ok) {
      root.replaceChildren(sec("MIX PLAN", h("p", { text: "Refused: " + plan2.reason })));
      return;
    }
    const v = mixPlanView(plan2, nameA, nameB);
    root.replaceChildren(sec("MIX PLAN", rows(v.fields), ...v.warnings.map((w) => h("p", { class: "dim", role: "status", text: w }))));
  }

  // src/ui/ui.js
  var import_loop_ui = __toESM(require_loop_ui());
  var import_transition = __toESM(require_transition());
  var ANALYSIS_SR = 22050;
  var $ = (id) => document.getElementById(id);
  var E2E = new URLSearchParams(location.search).has("e2e");
  var L = null;
  var saveTimer = null;
  var lastGaps = 0;
  var ctx;
  var mixer;
  var analyzer = null;
  var drift = driftInit();
  var lastDriftAt = 0;
  var pending = false;
  var lastState = null;
  var e2eSeconds = 0;
  var decks = [0, 1].map((i) => ({ i, name: ["A", "B"][i], mono: null, rate: 0, analysis: null, report: "", map: null, cues: [null, null, null, null], loop: null, file: null, peaks: null }));
  var log = (m) => {
    $("log").textContent = m;
  };
  async function loadAnalyzer() {
    const src = await window.g31.analyzerSource();
    if (!src) return null;
    const mod = { exports: {} };
    new Function("module", "exports", src)(mod, mod.exports);
    return mod.exports;
  }
  async function startAudio() {
    ctx = E2E ? new OfflineAudioContext(2, Math.ceil(48e3 * e2eSeconds), 48e3) : new AudioContext({ latencyHint: "interactive" });
    if (!E2E) {
      ctx.resume().catch(() => {
      });
      ctx.onstatechange = () => updateLatency();
    }
    mixer = new G31Mixer(ctx);
    await mixer.init("engine/mixer-worklet.js");
    mixer.setSplit(false);
    analyzer = await loadAnalyzer();
    updateLatency();
  }
  function updateLatency() {
    if (!ctx) return;
    renderLatency($("lat"), ctx, { gaps: lastGaps });
  }
  var fmt = (s) => {
    const m = Math.floor(s / 60);
    return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
  };
  var libSaveNow = async () => {
    if (!L) return;
    const r = await window.g31.libSave(L.toJSON());
    if (!r.ok) log("Library not saved: " + r.reason);
  };
  var libCommit = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(libSaveNow, 150);
  };
  function cuesFromLib(d) {
    d.cues = [null, null, null, null];
    const t = L && L.get(d.libId);
    if (!t) return;
    for (const c of t.cues) {
      const n = /^hc(\d)$/.exec(c.cueId);
      if (n && +n[1] >= 1 && +n[1] <= 4) d.cues[+n[1] - 1] = Object.assign({}, c, { samplePosition: (0, import_cues.convertSamples)(c.samplePosition, c.sampleRate, d.rate), sampleRate: d.rate });
    }
  }
  function afterEdit(d) {
    const t = L.get(d.libId);
    cuesFromLib(d);
    if (t && t.analysis && d.analysis) {
      d.analysis.beatgrid = JSON.parse(JSON.stringify(t.analysis.beatgrid));
      const g = d.analysis.beatgrid.value;
      if (g && g.beatsSamples.length >= 2) d.map = new BeatMap(g.beatsSamples.map((x) => (0, import_cues.convertSamples)(x, ANALYSIS_SR, d.rate)), d.rate);
    }
    libCommit();
    render(d.i);
    showPanels(d);
  }
  function showPanels(d) {
    renderDeckPanels($("tp" + d.i), { lib: L, d, playheadLibSample: () => Math.max(0, Math.min(d.m22.length - 1, (0, import_cues.convertSamples)(Math.round(d.pos || 0), d.rate, ANALYSIS_SR))), onChange: () => afterEdit(d) });
  }
  async function loadDeck(i, file) {
    const d = decks[i];
    log(`Deck ${d.name}: decoding ${file.name} ...`);
    const bytes = file.bytes;
    d.libId = `${file.name}:${bytes.byteLength}`;
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const dec = await ctx.decodeAudioData(ab);
    d.rate = dec.sampleRate;
    d.file = { name: file.name, size: bytes.byteLength };
    const ch = dec.numberOfChannels, mono = new Float32Array(dec.length);
    for (let c = 0; c < ch; c++) {
      const x = dec.getChannelData(c);
      for (let k = 0; k < mono.length; k++) mono[k] += x[k] / ch;
    }
    d.mono = mono;
    d.duration = dec.duration;
    const off = new OfflineAudioContext(1, Math.ceil(dec.duration * ANALYSIS_SR), ANALYSIS_SR), src = off.createBufferSource();
    src.buffer = dec;
    src.connect(off.destination);
    src.start();
    const m22 = (await off.startRendering()).getChannelData(0);
    d.m22 = m22;
    d.analysis = null;
    d.map = null;
    d.report = "Analyzer not available.";
    if (analyzer && analyzer.analyzeFile) {
      const t0 = performance.now();
      d.analysis = await analyzer.analyzeFile(m22, ANALYSIS_SR, file.name);
      d.report = analyzer.generateAnalysisReport(d.analysis) + `
(analysis ${(performance.now() - t0).toFixed(0)} ms)`;
      const g = d.analysis.beatgrid && d.analysis.beatgrid.value;
      if (g && g.beatsSamples.length >= 2) d.map = new BeatMap(g.beatsSamples.map((s) => (0, import_cues.convertSamples)(s, ANALYSIS_SR, d.rate)), d.rate);
    }
    const bpm = d.analysis && d.analysis.tempo.value ? d.analysis.tempo.value.bpm : 120, first = d.map ? d.map.beats[0] : 0;
    mixer.load(i, mono, d.rate, bpm, first);
    if (!L.get(d.libId)) L.add({ id: d.libId, file: { path: file.path || file.name, name: file.name, sizeBytes: bytes.byteLength, mtimeMs: 0 }, audio: { sampleRate: ANALYSIS_SR, durationSamples: m22.length, channels: 1 }, tags: { title: file.name } });
    if (d.analysis) {
      try {
        d.analysis.trackId = d.libId;
        L.setAnalysis(d.libId, JSON.parse(JSON.stringify(d.analysis)));
      } catch (e) {
        log("Library did not store the analysis: " + e.message);
      }
    }
    cuesFromLib(d);
    libCommit();
    d.loop = null;
    setupLoops(d);
    d.pos = 0;
    computePeaks(d);
    render(i);
    showPanels(d);
    await mixer.sync();
    log(`Deck ${d.name}: loaded ${file.name} (${fmt(d.duration)}, ${d.rate} Hz)`);
  }
  function setupLoops(d) {
    const i = d.i, deck = { setLoop: (l) => mixer.setLoop(i, true, l.startSample, l.endSample), loopOff: () => mixer.setLoop(i, false), reloop: () => {
      const l = d.loopCtl.state().loop;
      if (l) {
        mixer.seek(i, l.startSample);
        mixer.setLoop(i, true, l.startSample, l.endSample);
      }
    } };
    d.loopCtl = (0, import_loop_ui.createLoopController)({
      loops: loops_exports,
      deck,
      getPlayheadSample: () => d.pos || 0,
      getBeatMap: () => d.map,
      durationSamples: d.mono.length,
      sampleRate: d.rate,
      xfade: 0,
      onState: (st) => {
        d.loop = st.active ? st.loop : null;
        $("loopmsg" + i).textContent = st.error || "";
        document.querySelectorAll(`#deck${i} [data-loop^="beat:"]`).forEach((el) => el.classList.toggle("on", !!(st.active && st.loop && st.loop.beats === Number(el.dataset.loop.slice(5)))));
        const sn = document.querySelector(`#deck${i} [data-loop="snap"]`);
        if (sn) sn.textContent = "snap " + (st.snap ? "on" : "off");
        render(i);
      }
    });
  }
  function computePeaks(d) {
    const W = 1e3, step = Math.max(1, Math.floor(d.mono.length / W));
    d.peaks = new Float32Array(W * 2);
    for (let x = 0; x < W; x++) {
      let mn = 0, mx = 0;
      for (let k = x * step; k < (x + 1) * step && k < d.mono.length; k++) {
        const v = d.mono[k];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      d.peaks[2 * x] = mn;
      d.peaks[2 * x + 1] = mx;
    }
  }
  function render(i) {
    const d = decks[i], c = $("wave" + i), g = c.getContext("2d"), W = c.width, H = c.height;
    g.fillStyle = "#0d0f12";
    g.fillRect(0, 0, W, H);
    if (!d.peaks) {
      $("info" + i).textContent = "No file";
      return;
    }
    const len = d.mono.length, X = (s) => s / len * W;
    if (d.loop) {
      g.fillStyle = "rgba(255,170,0,0.25)";
      g.fillRect(X(d.loop.startSample), 0, X(d.loop.endSample) - X(d.loop.startSample), H);
    }
    g.fillStyle = "#4da3ff";
    for (let x = 0; x < W; x++) {
      const k = Math.floor(x / W * 1e3);
      g.fillRect(x, H / 2 + d.peaks[2 * k] * H / 2, 1, Math.max(1, (d.peaks[2 * k + 1] - d.peaks[2 * k]) * H / 2));
    }
    if (d.map) {
      g.fillStyle = "rgba(255,255,255,0.18)";
      const b = d.map.beats;
      for (let k = 0; k < b.length; k += 4) g.fillRect(X(b[k]), 0, 1, H);
    }
    d.cues.forEach((q, n) => {
      if (q) {
        g.fillStyle = "#ff5a5a";
        g.fillRect(X(q.samplePosition), 0, 2, H);
        g.fillText(String(n + 1), X(q.samplePosition) + 3, 10);
      }
    });
    if (d.window) {
      g.strokeStyle = "#7fe08a";
      g.strokeRect(X(d.window[0]), 1, X(d.window[1]) - X(d.window[0]), H - 2);
    }
    g.fillStyle = "#fff";
    g.fillRect(X(d.pos || 0), 0, 2, H);
    $("info" + i).textContent = `${d.file.name}  ${fmt((d.pos || 0) / d.rate)} / ${fmt(d.duration)}  ${d.playing ? "PLAYING" : "stopped"}${d.loop ? "  LOOP " + d.loop.beats + " beats" : ""}`;
    $("report" + i).textContent = d.report;
    d.cues.forEach((q, n) => {
      const b = $(`cue${i}_${n}`);
      b.textContent = q ? `${n + 1}  ${fmt(q.samplePosition / d.rate)}` : `${n + 1}  set`;
      b.classList.toggle("set", !!q);
    });
  }
  async function poll() {
    if (pending || !mixer || E2E) return;
    pending = true;
    try {
      const st = await mixer.state();
      lastState = st;
      if (st.gaps !== lastGaps) {
        lastGaps = st.gaps;
        updateLatency();
      }
      for (const d of decks) {
        d.pos = st.pos[d.i];
        d.playing = st.playing[d.i];
        render(d.i);
      }
      if (st.pendingStart >= 0 || st.playing[0] && st.playing[1]) showSync(st);
    } finally {
      pending = false;
    }
  }
  function showSync(st) {
    const bm = decks[0].analysis && decks[0].analysis.tempo.value ? 6e4 / decks[0].analysis.tempo.value.bpm : 500, now = performance.now();
    if (st.playing[0] && st.playing[1] && now - lastDriftAt >= bm) {
      lastDriftAt = now;
      drift = driftStep(drift, st.errBeats * bm);
    }
    $("sync2") && ($("sync2").textContent = `drift monitor (v4, observing only, the worklet loop does the correcting): ${drift.status}, trim ${(drift.trim * 100).toFixed(3)} %`);
    const bpmMs = decks[0].analysis && decks[0].analysis.tempo.value ? 6e4 / decks[0].analysis.tempo.value.bpm : 500;
    $("sync").textContent = `sync: phase error ${(st.errBeats * bpmMs).toFixed(2)} ms, B speed ${st.speed[1].toFixed(4)}${st.pendingStart >= 0 ? ", B start scheduled" : ""}`;
  }
  function transport(i) {
    const d = decks[i];
    if (!d.mono) return;
    if (d.playing) {
      mixer.post({ type: "pause", deck: i });
      mixer.cancel();
      $("tstatus").textContent = "Transition cancelled (a deck was paused)";
    } else mixer.play(i, 1, void 0);
    d.playing = !d.playing;
    render(i);
  }
  function cueBtn(i, n, clear) {
    const d = decks[i];
    if (!d.mono) return;
    const id = "hc" + (n + 1), t = L.get(d.libId), has = t.cues.some((c) => c.cueId === id);
    if (clear) {
      if (has) L.removeCue(d.libId, id);
      afterEdit(d);
      return;
    }
    if (d.cues[n]) {
      mixer.seek(i, d.cues[n].samplePosition);
      d.pos = d.cues[n].samplePosition;
      render(i);
      return;
    }
    let p = Math.round(d.pos || 0);
    if (d.map && $("quant").checked) p = d.map.nearestBeatSample(p);
    try {
      L.addCueAt(d.libId, id, "user", Math.min(d.m22.length - 1, (0, import_cues.convertSamples)(p, d.rate, ANALYSIS_SR)), { snap: false, label: "hot cue " + (n + 1) });
    } catch (e) {
      log("Cue not set: " + e.message);
      return;
    }
    afterEdit(d);
  }
  function loopBtn(i, a) {
    const d = decks[i];
    if (d.loopCtl) d.loopCtl.run(a);
  }
  function seekClick(i, ev) {
    const d = decks[i];
    if (!d.mono) return;
    const r = ev.target.getBoundingClientRect(), p = Math.round((ev.clientX - r.left) / r.width * d.mono.length);
    mixer.seek(i, p);
    d.pos = p;
    render(i);
  }
  function plan() {
    const [A, B] = decks;
    if (!A.analysis || !B.analysis) return { ok: false, reason: "Load and analyse both decks first" };
    return planMix64FromAudio(A.analysis, B.analysis, A.m22, B.m22);
  }
  function showPlanner(p) {
    renderMixPlan($("planner"), p, decks[0].file && decks[0].file.name, decks[1].file && decks[1].file.name);
  }
  async function transition() {
    $("tstatus").textContent = "Planning (rendering six leaving orders) ...";
    await new Promise((r) => setTimeout(r, 30));
    const p = plan();
    showPlanner(p);
    const ts = $("tstatus");
    if (!p.ok) {
      ts.textContent = "Transition refused: " + p.reason;
      return { ok: false, reason: p.reason };
    }
    const sch = toSchedule(p), st = await mixer.state();
    const t = (0, import_transition.buildTransition)(st, sch, p, decks[0].rate);
    if (!t.ok) {
      ts.textContent = "Transition refused: " + t.reason;
      return t;
    }
    mixer.setGrid(0, p.sync.bpmA, t.startSampleA);
    mixer.setGrid(1, p.sync.bpmB, t.startSampleB);
    for (const [k, deck] of [["A", 0], ["B", 1]]) for (const lane of ["low", "mid", "high", "gain"]) mixer.setLane(deck, lane, t.lanes[k][lane][0], t.lanes[k][lane][1]);
    mixer.startAt(1, t.startFrame, t.startSampleB, t.rateB);
    mixer.setSync(true, 0);
    decks[0].window = [t.startSampleA, t.startSampleA + sch.windowSamplesA * decks[0].rate / sch.sampleRate];
    render(0);
    ts.textContent = `Transition scheduled: starts in ${t.secondsUntil.toFixed(1)} s (A ${fmt(t.startSampleA / decks[0].rate)}), 64 bars, B at ${t.rateB.toFixed(4)}x, A leaves by EQ cuts in order ${p.order.join(" > ")}. Warnings: ${p.warnings.join(" | ") || "none"}. Mix sync error over the window (from grids): max ${p.sync.maxBeatErrorMs.toFixed(2)} ms.`;
    return { ok: true, t, p };
  }
  async function openDialog(i) {
    const f = await window.g31.openAudio();
    if (f) await loadDeck(i, f);
  }
  async function init() {
    document.querySelectorAll("[data-act]").forEach((b) => {
      const [a, i, n] = b.dataset.act.split(":");
      b.onclick = () => {
        if (a === "open") openDialog(+i);
        else if (a === "play") transport(+i);
        else if (a === "cue") cueBtn(+i, +n);
        else if (a === "tr") transition();
      };
      b.oncontextmenu = (e) => {
        e.preventDefault();
        if (a === "cue") cueBtn(+i, +n, true);
      };
    });
    document.querySelectorAll("[data-loop]").forEach((el) => {
      el.onclick = () => loopBtn(+el.closest(".deck").id.slice(4), el.dataset.loop);
    });
    const li = await window.g31.libInfo();
    try {
      L = li.json ? import_g31_loops_library.library.Library.fromJSON(li.json) : new import_g31_loops_library.library.Library();
    } catch (e) {
      L = new import_g31_loops_library.library.Library();
      li.error = "library in memory only: " + e.message;
    }
    $("libmsg").textContent = `Library: ${li.source}, ${li.size} tracks${li.error ? ", ERROR: " + li.error : ""}${li.recovered && li.recovered.length ? " | RECOVERED: " + li.recovered.map((r) => r.reason + " (kept as " + r.movedTo + ")").join("; ") : ""}`;
    [0, 1].forEach((i) => {
      $("wave" + i).onclick = (e) => seekClick(i, e);
    });
    if (!E2E) {
      await startAudio();
      setInterval(poll, 50);
    }
  }
  window.__g31 = { showPlanner, getLib: () => L, afterEdit, showPanels, libSaveNow, decks, loadDeck, transition, plan, startAudio, setE2eSeconds: (s) => {
    e2eSeconds = s;
  }, getCtx: () => ctx, getMixer: () => mixer, render, cueBtn, loopBtn, E2E };
  window.__ready = init();
})();
