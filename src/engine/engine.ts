import { driftInit, driftStep, type DriftState } from './mix/drift';
import { keyDeltaSemis } from './setkey';
import { playStartPos } from './playpos';
import { handoverPlan } from './handover';
import { clampParamTimes } from './safeparam';
import { phrasePoints } from './autocue';
import { syncGridToConstant } from './gridedit';
import { analyseChannels } from './analyzecore';
import { detectBpm, detectKey, downmix, peaks } from '../analysis/analysis';
import { analyseGenre } from './genre';
import { RECORDER_SRC, encodeWav, joinChunks } from './recorder';

/** measured output delay of the HQ Signalsmith stretch path, in seconds of SOURCE audio (wall delay = this / rate; measured 0.170-0.179 s across rates 0.9-1.3) */
const STRETCH_INPUT_LATENCY = 0.175;

export interface TrackMeta {
    id: string; name: string; duration: number; bpm: number; firstBeat: number; key: string; camelot: string;
    title?: string; artist?: string; album?: string; art?: string; // file tags (ID3/FLAC/MP4); art is a ~96px JPEG data URL
    crates?: string[]; // extra crates this track was added to (it also stays in the crate it was imported into)
    bpmConf: number; gridFailed?: boolean; /** the beat analysis ran and found no usable beats */ lufs?: number; /** integrated loudness of the whole track in LUFS (BS.1770 K-weighted); missing on tracks imported before it was measured */ keyConf?: number; /** how sure the key is (0 to 1); missing on tracks imported before it was kept */ hi: Float32Array; // 100 peaks per second
    auto?: { bpm: number; firstBeat: number }; // values from the analyzer, kept so the grid can be reset
    bands?: import('./bands').Bands; // 3-band (low/mid/high) waveform columns, 100 per second, computed at import (not persisted: recomputed when missing)
    phraseOff?: number[]; // phrase cues the DJ hid, by bar number (the cues themselves are recomputed from the beat grid)
    hotcues?: Record<string, number | null>; // hot cues the DJ set (seconds) or cleared (null), by slot 0-3. Saved with the track; slots not listed here get auto cues
    vocal?: import('./vocalout').VocalInfo; // estimate: is there a centred, pitched vocal-range line (null = unsure)
    genre?: import('./genre').Genre; // estimate: the file's genre tag, or rules over tempo / kick pattern / balance. Never exact.
    grid?: import('./beatgrid').BeatGrid; // beatgrid-v1 analysis (Appendix A schema), filled in by the background analyzer
}
export type FxType = 'echo' | 'reverb' | 'flanger' | 'off';

let uid = 0;
export const newId = () => 't' + Date.now().toString(36) + (++uid).toString(36) + Math.random().toString(36).slice(2, 6);


export const SHIFTER_SRC = `
class Shifter extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'p', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }]; }
  constructor() { super(); this.W = 2048; this.L = [new Float32Array(4096), new Float32Array(4096)]; this.w = 0; this.ph = 0; }
  process(inputs, outputs, params) {
    const inp = inputs[0], out = outputs[0]; if (!out || !out.length) return true;
    const p = params.p[0], W = this.W, N = 4096, step = (1 - p) / W;
    const unity = Math.abs(1 - p) < 0.0005;
    for (let i = 0; i < out[0].length; i++) {
      for (let c = 0; c < out.length; c++) { const x = inp && inp[c] ? inp[c][i] : (inp && inp[0] ? inp[0][i] : 0); this.L[c % 2][this.w] = x || 0; }
      let ph = this.ph; const ph2 = (ph + 0.5) % 1;
      const d1 = ph * W, d2 = ph2 * W;
      const g1 = Math.sin(Math.PI * ph) ** 2, g2 = Math.sin(Math.PI * ph2) ** 2;
      for (let c = 0; c < out.length; c++) {
        const buf = this.L[c % 2];
        const rd = (d) => { let r = this.w - d; while (r < 0) r += N; const a = Math.floor(r), f = r - a; return buf[a % N] * (1 - f) + buf[(a + 1) % N] * f; };
        out[c][i] = rd(d1) * g1 + rd(d2) * g2;
      }
      if (unity) { const t = ph < 0.5 ? 0.5 : 0.5; ph += ((0.5 - ph) > 0 ? 1 : -1) * Math.min(Math.abs(0.5 - ph), 0.0002); } else { ph += step; }
      ph -= Math.floor(ph); this.ph = ph; this.w = (this.w + 1) % N;
    }
    return true;
  }
}
registerProcessor('gate-shifter', Shifter);
class Scratch extends AudioWorkletProcessor {
  constructor() { super(); this.L = null; this.R = null; this.s0 = 0; this.pos = 0; this.target = 0; this.on = false; this.g = 0; this.n = 0; this.port.onmessage = (e) => { const m = e.data;
    if (m.t === 'begin') { this.L = m.L; this.R = m.R; this.s0 = m.s0; this.pos = m.pos; this.target = m.pos; this.on = true; }
    else if (m.t === 'win') { this.L = m.L; this.R = m.R; this.s0 = m.s0; }
    else if (m.t === 'target') this.target = m.v; else if (m.t === 'end') this.on = false; }; }
  process(inputs, outputs) {
    const out = outputs[0]; if (!out || !out.length) return true; const o0 = out[0], o1 = out[1] || out[0], n = o0.length;
    if (!this.L || (!this.on && this.g < 0.0005)) { this.g = 0; return true; }
    const len = this.L.length;
    for (let i = 0; i < n; i++) {
      let v = (this.target - this.pos) * 0.0015; if (v > 4) v = 4; else if (v < -4) v = -4; if (!this.on) v = 0;
      this.pos += v; const k = this.pos - this.s0; let l = 0, r = 0;
      if (k >= 0 && k < len - 1) { const a = Math.floor(k), f = k - a; l = this.L[a] * (1 - f) + this.L[a + 1] * f; r = this.R[a] * (1 - f) + this.R[a + 1] * f; }
      const sp = Math.min(1, Math.abs(v) / 0.04); const tg = this.on ? sp : 0; this.g += (tg - this.g) * 0.01;
      o0[i] += l * this.g; o1[i] += r * this.g;
    }
    this.n++; if (this.n % 4 === 0) { const k = this.pos - this.s0; this.port.postMessage({ pos: this.pos, need: k < 22050 || k > len - 22050 }); }
    return true;
  }
}
registerProcessor('gate-scratch', Scratch);
class Limiter extends AudioWorkletProcessor {
  constructor() { super(); this.N = 128; this.D = this.N - 1; this.B = 1024; this.x = [new Float32Array(this.B), new Float32Array(this.B)]; this.q = new Float32Array(this.B).fill(1); this.m = new Float32Array(this.B).fill(1); this.r = new Float32Array(this.B).fill(1); this.i = 0; this.sum = this.N; this.rp = 1; this.ceil = 0.944; this.rel = 1 / (0.15 * sampleRate); }
  process(inputs, outputs) {
    const inp = inputs[0], out = outputs[0]; if (!out || !out.length) return true; const B = this.B, mask = B - 1, N = this.N, D = this.D, n = out[0].length;
    for (let s = 0; s < n; s++) {
      const i = this.i, l = inp && inp[0] ? inp[0][s] : 0, r = inp && inp[1] ? inp[1][s] : l; this.x[0][i & mask] = l; this.x[1][i & mask] = r;
      const pk = Math.max(Math.abs(l), Math.abs(r)); this.q[i & mask] = pk > this.ceil ? this.ceil / pk : 1;
      let mn = 1; for (let k = 0; k < N; k++) { const v = this.q[(i - k) & mask]; if (v < mn) mn = v; }
      this.rp = Math.min(mn, this.rp + this.rel); const old = this.r[(i - N) & mask]; this.r[i & mask] = this.rp; this.sum += this.rp - old;
      const g = this.sum / N, j = (i - D) & mask;
      out[0][s] = this.x[0][j] * g; if (out[1]) out[1][s] = this.x[1][j] * g;
      this.i = i + 1;
    }
    return true;
  }
}
registerProcessor('gate-limiter', Limiter);`;

/** the HQ worklet is served from /public; a variable specifier keeps bundlers and test runners from trying to resolve it at build time */
const STRETCH_URL = '/vendor/SignalsmithStretch.mjs';

export class Engine {
    ctx!: AudioContext;
    master!: GainNode; analyser!: AnalyserNode; sampler!: GainNode;
    decks: Deck[] = [];
    loops: LoopSlot[] = [];
    xf = 0.5;
    ready = false;
    keyLock = true; shifterOk = false; stretchOk = false; stretchState: 'pending' | 'ok' | 'failed' = 'pending'; stretchFn: ((ctx: BaseAudioContext, o?: AudioWorkletNodeOptions) => Promise<any>) | null = null; limiterOk = false; post!: GainNode; comp!: DynamicsCompressorNode;
    jogScale = 0.001; // seconds of audio per jog tick while scratching (adjustable in the MIDI panel)
    // 'hq' = Signalsmith Stretch (high quality), 'classic' = the built-in basic shifter (kept for A/B listening)
    forceEngine: 'hq' | 'classic' = 'hq';
    hqActive(): boolean { return this.forceEngine === 'hq' && this.stretchOk; }
    setForceEngine(m: 'hq' | 'classic') {
        this.forceEngine = m; try { localStorage.setItem('gate31.engine', m); } catch { /* blocked */ }
        for (const d of this.decks) { d.applyShift(); d.syncMode(); } for (const l of this.loops) l.applyShift();
    }
    // listening options for the stretch engine: 'default' is Signalsmith's own preset; smooth/punchy trade tonal smoothness against transient snap
    stretchTone: 'default' | 'smooth' | 'punchy' = 'default';
    setStretchTone(t: 'default' | 'smooth' | 'punchy') {
        this.stretchTone = t; try { localStorage.setItem('gate31.tone', t); } catch { /* blocked */ }
        const cfg = t === 'smooth' ? { blockMs: 50, intervalMs: 12.5 } : t === 'punchy' ? { blockMs: 20, intervalMs: 5 } : { preset: 'default' };
        for (const d of this.decks) { try { d.st?.configure?.(cfg); } catch { /* node not ready */ } }
        for (const l of this.loops) { try { l.st?.configure?.(cfg); } catch { /* node not ready */ } }
    }
    // ---- mix recording (WAV of the master output, saved on this device) ----
    private recNode: AudioWorkletNode | null = null; private recChunks: { l: Float32Array; r: Float32Array }[] = []; recording = false; private recStart = 0;
    /** why the recorder could not be built, so a failed worklet load is reported instead of leaving REC dead */
    recError = '';
    /** the recorder is its own worklet: a shifter that failed to load must not take recording down with it */
    private setupRecorder() {
        if (this.recNode) return;
        try {
            const n = new AudioWorkletNode(this.ctx, 'gate-recorder', { numberOfInputs: 1, numberOfOutputs: 0 });
            n.port.onmessage = (e) => { if (this.recording) this.recChunks.push({ l: e.data.l, r: e.data.r }); };
            this.post.connect(n); this.recNode = n; this.recError = '';
        } catch { this.recNode = null; this.recError = 'the audio worklet that records the master output did not load'; }
    }
    /** why recording is unavailable, in a sentence for the UI; '' when it is available */
    recUnavailable(): string {
        if (this.recNode) return '';
        if (this.recError) return `Recording is off: ${this.recError}. Playback, analysis and the decks are unaffected.`;
        if (!this.ctx || !this.ctx.audioWorklet) return 'Recording is not available in this browser (needs AudioWorklet).';
        return 'Recording is still starting up. Try again in a moment.';
    }
    startRec(): boolean {
        if (!this.ready || !this.recNode || this.recording) return false;
        this.recChunks = []; this.recStart = this.ctx.currentTime; this.recording = true;
        this.recNode.port.postMessage({ on: true }); return true;
    }
    /** stop and return the recorded WAV blob plus its length in seconds */
    stopRec(): { blob: Blob; seconds: number } | null {
        if (!this.recording || !this.recNode) return null;
        this.recNode.port.postMessage({ on: false }); this.recording = false;
        const l = joinChunks(this.recChunks.map((c) => c.l)), r = joinChunks(this.recChunks.map((c) => c.r));
        this.recChunks = []; const seconds = l.length / this.ctx.sampleRate;
        return seconds > 0.2 ? { blob: encodeWav([l, r], this.ctx.sampleRate), seconds } : null;
    }
    recSeconds(): number { return this.recording ? this.ctx.currentTime - this.recStart : 0; }
    makeScratch(): AudioWorkletNode | null { if (!this.shifterOk) return null; try { return new AudioWorkletNode(this.ctx, 'gate-scratch', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] }); } catch { return null; } }
    makeShifter(): AudioWorkletNode | null { if (!this.shifterOk) return null; try { return new AudioWorkletNode(this.ctx, 'gate-shifter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }); } catch { return null; } }
    ratioFor(rate: number) { return this.keyLock ? 1 / rate : 1; }
    /** set key: every deck is pitch-shifted into this Camelot key (tempo untouched). null = off */
    setKey: string | null = null;
    setSetKey(k: string | null) { this.setKey = k; if (!this.ctx) return; for (const d of this.decks) d.applyKeyShift(); }
    needShift(rate: number) { return this.keyLock && this.shifterOk && Math.abs(rate - 1) > 0.002; }
    /** when on, cue points snap to the beat grid */
    quantize = true;
    setQuantize(on: boolean) { this.quantize = on; try { localStorage.setItem('gate31.quantize', on ? '1' : '0'); } catch { /* blocked */ } }
    setKeyLock(on: boolean) { this.keyLock = on; for (const d of this.decks) { d.applyShift(); d.syncMode(); } for (const l of this.loops) l.applyShift(); }
    init() {
        clampParamTimes(); // every path (Studio pair, Studio set, Live): a seek can schedule automation at a negative time, which the browser rejects
        if (this.ready) { if (this.ctx.state !== 'running') void this.ctx.resume(); return; }
        const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
        // 'interactive' (the default) uses the smallest output buffer and is the first to underrun when the main thread is busy (scrolling, big canvases). 'balanced' trades a few ms of latency for headroom; override with localStorage g31-latency = interactive | balanced | playback.
        let hint: AudioContextLatencyCategory = 'balanced'; try { const v = localStorage.getItem('g31-latency'); if (v === 'interactive' || v === 'balanced' || v === 'playback') hint = v; } catch { /* storage blocked */ }
        try { this.ctx = new AC({ latencyHint: hint }); } catch { this.ctx = new AC(); }
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -1; comp.knee.value = 0; comp.ratio.value = 20; comp.attack.value = 0.002; comp.release.value = 0.12; this.comp = comp;
        this.master = this.ctx.createGain(); this.master.gain.value = 0.8;
        this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = 1024;
        this.post = this.ctx.createGain(); this.master.connect(comp); comp.connect(this.post); this.post.connect(this.analyser); this.analyser.connect(this.ctx.destination);
        this.sampler = this.ctx.createGain(); this.sampler.gain.value = 0.9; this.sampler.connect(this.master);
        this.decks = [new Deck(this, 0), new Deck(this, 1)];
        this.loops = Array.from({ length: 8 }, () => new LoopSlot(this));
        // loops with SYNC on keep following the master tempo (not only when SYNC is pressed): re-checked a few times a second
        setInterval(() => { for (const l of this.loops) if (l.match && l.playing) { try { l.refresh(); } catch { /* node not ready */ } } try { this.rideDrift(); } catch { /* no decks yet */ } }, 250);
        const blob = URL.createObjectURL(new Blob([SHIFTER_SRC + RECORDER_SRC], { type: 'application/javascript' }));
        this.ctx.audioWorklet?.addModule(blob).then(() => { this.shifterOk = true; try { const lm = new AudioWorkletNode(this.ctx, 'gate-limiter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }); this.master.disconnect(comp); comp.disconnect(); this.master.connect(lm); lm.connect(this.post); this.limiterOk = true; } catch { /* keeps the native compressor as the safety limiter */ } this.setupRecorder(); for (const d of this.decks) d.initShifter(); }).catch(() => { this.shifterOk = false; this.setupRecorder(); });
        void import(/* webpackIgnore: true */ STRETCH_URL as string).then((m: { default: Engine['stretchFn'] }) => { this.stretchFn = m.default; return Promise.all(this.decks.map((d) => d.initStretch())); }).then(() => { this.stretchOk = this.decks.every((d) => !!d.st); this.stretchState = this.stretchOk ? 'ok' : 'failed'; for (const d of this.decks) { d.applyShift(); d.syncMode(); } for (const l of this.loops) void l.initStretch(); }).catch(() => { this.stretchOk = false; this.stretchState = 'failed'; });
        this.setCrossfader(this.xf);
        this.ready = true;
        try {
            const m = localStorage.getItem('gate31.engine'); if (m === 'hq' || m === 'classic') this.forceEngine = m;
            const t = localStorage.getItem('gate31.tone'); if (t === 'smooth' || t === 'punchy') this.setStretchTone(t);
            this.quantize = localStorage.getItem('gate31.quantize') !== '0';
        } catch { /* blocked */ }
        void this.ctx.resume();
        this.unlockMobileAudio();
    }
    // iOS: Web Audio is muted by the ring/silent switch unless the page uses the "playback" audio session.
    // Safari 16.4+ supports navigator.audioSession; older iOS needs a looping silent <audio> element.
    private unlockMobileAudio() {
        try { const as = (navigator as any).audioSession; if (as) as.type = 'playback'; } catch { /* unsupported */ }
        try {
            const wav = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
            const a = new Audio(wav); a.loop = true; a.setAttribute('playsinline', ''); void a.play().catch(() => undefined);
        } catch { /* unsupported */ }
    }
    onXf: ((x: number) => void) | null = null; /** UI hook: the crossfader was moved by the app, not by the user */
    setCrossfader(x: number) {
        this.xf = x;
        if (!this.ready) return;
        const t = this.ctx.currentTime;
        this.decks[0].xfade.gain.setTargetAtTime(Math.cos(x * Math.PI / 2), t, 0.01);
        this.decks[1].xfade.gain.setTargetAtTime(Math.sin(x * Math.PI / 2), t, 0.01);
    }
    setMaster(v: number) { if (this.ready) this.master.gain.value = v; }

    // ---- Echo-out send (SOP 6.6 "echo-out"): a beat-locked delay fed from one deck's post-fader output, returned to the
    // master bus on its own path. The send has its own gain so the line can be closed while the tail rings on.
    private echoes: (EchoSend | null)[] = [null, null];

    /** Start (or retune) the echo send for deck `di`. Returns null when the audio engine is not up. */
    echoOn(di: 0 | 1, beatSec: number, opts?: { division?: number; feedback?: number; wet?: number }): EchoSend | null {
        if (!this.ready) return null;
        const c = this.ctx, t = c.currentTime, pr = echoParams(beatSec, opts);
        let e = this.echoes[di];
        if (!e) {
            const send = c.createGain(), delay = c.createDelay(4), fb = c.createGain(), wet = c.createGain();
            send.gain.value = 0; fb.gain.value = 0; wet.gain.value = 0;
            this.decks[di].xfade.connect(send); // post-fader: the echo follows the fader and the crossfader
            send.connect(delay); delay.connect(fb); fb.connect(delay); // the repeats
            delay.connect(wet); wet.connect(this.master); // the return, separate from the deck's own path
            e = { send, delay, fb, wet, deck: di, params: { ...pr, send: 0 } }; this.echoes[di] = e;
        }
        e.params = { ...pr, send: 1 };
        e.delay.delayTime.cancelScheduledValues(t); e.delay.delayTime.setValueAtTime(pr.delaySec, t);
        e.fb.gain.cancelScheduledValues(t); e.fb.gain.setValueAtTime(pr.feedback, t);
        e.wet.gain.cancelScheduledValues(t); e.wet.gain.setTargetAtTime(pr.wet, t, 0.02);
        e.send.gain.cancelScheduledValues(t); e.send.gain.setTargetAtTime(1, t, 0.01);
        return e;
    }

    /** Close the send. The repeats keep ringing in the loop and fade at the feedback rate (that is the tail); the return
     *  is muted once the tail is 60 dB down, so nothing is left open on the master. Returns the tail length in seconds. */
    echoOff(di: 0 | 1, tailSeconds?: number): number {
        const e = this.echoes[di]; if (!e || !this.ready) return 0;
        const t = this.ctx.currentTime, p = e.params;
        const repeats = p.feedback > 0 ? Math.log(0.001) / Math.log(p.feedback) : 0;
        const tail = Math.max(0, tailSeconds ?? repeats * p.delaySec);
        e.send.gain.cancelScheduledValues(t); e.send.gain.setTargetAtTime(0, t, 0.005);
        e.params = { ...p, send: 0 };
        e.wet.gain.cancelScheduledValues(t); e.wet.gain.setValueAtTime(p.wet, t); e.wet.gain.setTargetAtTime(0, t + tail, 0.05);
        e.fb.gain.cancelScheduledValues(t); e.fb.gain.setTargetAtTime(0, t + tail, 0.05);
        return tail;
    }

    /** The parameters last set on the echo send, for the UI and for tests (not the ramping values). */
    echoState(di: 0 | 1): { delaySec: number; feedback: number; wet: number; send: number } | null {
        const e = this.echoes[di]; if (!e) return null;
        return { ...e.params };
    }

    /** Live values of the echo nodes (the ramping gains, not the parameters last set): for tests that need to watch the ramps. */
    echoLive(di: 0 | 1): { send: number; wet: number; feedback: number; delaySec: number } | null {
        const e = this.echoes[di]; if (!e) return null;
        return { send: e.send.gain.value, wet: e.wet.gain.value, feedback: e.fb.gain.value, delaySec: e.delay.delayTime.value };
    }

    /** The delay node itself, so a test can tap what the line is actually holding. */
    echoDelayNode(di: 0 | 1): DelayNode | null { return this.echoes[di] ? this.echoes[di]!.delay : null; }
    level(): number {
        if (!this.ready) return 0;
        const a = new Float32Array(this.analyser.fftSize); this.analyser.getFloatTimeDomainData(a);
        let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m;
    }

    async decode(file: File): Promise<AudioBuffer> {
        this.init();
        const buf = await file.arrayBuffer();
        return await new Promise<AudioBuffer>((res, rej) => {
            const p = this.ctx.decodeAudioData(buf, res, rej); if (p && (p as any).catch) (p as any).catch(rej);
        });
    }
    mono(buf: AudioBuffer): Float32Array { const chs: Float32Array[] = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c)); return downmix(chs); }
    analyse(buf: AudioBuffer, name: string): TrackMeta {
        const chs: Float32Array[] = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
        const r = analyseChannels(chs, buf.sampleRate, buf.duration);
        return { id: newId(), name, duration: buf.duration,  lufs: r.lufs, bpm: r.b.bpm, firstBeat: r.b.firstBeat, bpmConf: r.b.confidence, keyConf: r.k.confidence, key: r.k.key, camelot: r.k.camelot, hi: r.hi, bands: r.bands, genre: r.genre || undefined };
    }

    private aw: Worker | null = null; private aseq = 0; private apend = new Map<number, (r: any) => void>();
    /** same result as analyse(), but the heavy work runs in a Web Worker so the screen never freezes (falls back to analyse() without Worker support) */
    async analyseAsync(buf: AudioBuffer, name: string): Promise<TrackMeta> {
        // the channels are copied (a few ms) and sent to the Worker; downmix, tempo, key, genre, peaks and the 3-band columns all run there
        const chs: Float32Array[] = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c).slice());
        const r: any = await new Promise((res) => {
            try {
                if (!this.aw) { this.aw = new Worker(new URL('./analysis.worker.ts', import.meta.url)); this.aw.onmessage = (e) => { const f = this.apend.get(e.data.id); this.apend.delete(e.data.id); f?.(e.data); }; this.aw.onerror = () => { this.aw = null; for (const f of this.apend.values()) f(null); this.apend.clear(); }; }
                const id = ++this.aseq; this.apend.set(id, res); this.aw.postMessage({ id, chs, sr: buf.sampleRate, dur: buf.duration }, chs.map((c) => c.buffer));
            } catch { res(null); }
        });
        if (!r || r.error) return this.analyse(buf, name);
        return { id: newId(), name, duration: buf.duration, lufs: r.lufs, bpm: r.b.bpm, firstBeat: r.b.firstBeat, bpmConf: r.b.confidence, keyConf: r.k.confidence, key: r.k.key, camelot: r.k.camelot, hi: r.hi, bands: r.bands, genre: r.genre || undefined };
    }

    /** tempo of the playing deck (or null) used to match loops */
    lockBpm: number | null = null;
    onMeta: ((m: TrackMeta) => void) | null = null; /** called when a deck edit changes track data that must be saved (hot cues) */
    autoSync: 'off' | 'full' | 'tempo' = 'full'; onAuto: ((m: string) => void) | null = null;
    /** lock the whole set to one tempo: every loaded deck (and sync'd loop) follows it */
    setLock(bpm: number | null) {
        this.lockBpm = bpm ? Math.max(60, Math.min(200, bpm)) : null;
        if (this.lockBpm) for (const d of this.decks) if (d.meta && d.meta.bpm) d.setRate(this.lockBpm / d.meta.bpm);
    }
    /** set BPM of the Studio while it is open: loops with SYNC follow it (null when Studio is closed) */
    studioBpm: number | null = null;
    masterBpm(): number | null { if (this.studioBpm) return this.studioBpm; if (this.lockBpm) return this.lockBpm; const d = this.decks.find((x) => x.playing && x.meta && x.meta.bpm); return d ? d.meta!.bpm * d.rate : null; }
    // ---------- sampler (all synthesized, no copyrighted audio) ----------
    pad(i: number) {
        this.init();
        const c = this.ctx, t = c.currentTime, out = this.sampler;
        const env = (g: GainNode, peak: number, dur: number) => { g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); };
        const noise = (dur: number) => { const b = c.createBuffer(1, Math.floor(c.sampleRate * dur), c.sampleRate), d = b.getChannelData(0); for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1; const s = c.createBufferSource(); s.buffer = b; return s; };
        const osc = (type: OscillatorType, f: number) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; return o; };
        switch (i) {
            case 0: { const o = osc('sine', 160), g = c.createGain(); o.frequency.exponentialRampToValueAtTime(45, t + 0.15); env(g, 1, 0.4); o.connect(g).connect(out); o.start(t); o.stop(t + 0.45); break; } // kick
            case 1: { const n = noise(0.25), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'highpass'; f.frequency.value = 1500; env(g, 0.8, 0.2); n.connect(f).connect(g).connect(out); n.start(t); const o = osc('triangle', 190), g2 = c.createGain(); env(g2, 0.6, 0.12); o.connect(g2).connect(out); o.start(t); o.stop(t + 0.15); break; } // snare
            case 2: { for (let k = 0; k < 3; k++) { const n = noise(0.1), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'bandpass'; f.frequency.value = 1500; const tt = t + k * 0.012; g.gain.setValueAtTime(0.7, tt); g.gain.exponentialRampToValueAtTime(0.001, tt + 0.1); n.connect(f).connect(g).connect(out); n.start(tt); } break; } // clap
            case 3: { const n = noise(0.1), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'highpass'; f.frequency.value = 7000; env(g, 0.5, 0.06); n.connect(f).connect(g).connect(out); n.start(t); break; } // hat
            case 4: { const g = c.createGain(); env(g, 0.35, 0.9); for (const f of [415, 524, 622]) { const o = osc('sawtooth', f); o.connect(g); o.start(t); o.stop(t + 0.95); } g.connect(out); break; } // air horn
            case 5: { const o = osc('sawtooth', 600), g = c.createGain(); o.frequency.linearRampToValueAtTime(1200, t + 0.5); o.frequency.linearRampToValueAtTime(600, t + 1); env(g, 0.25, 1); o.connect(g).connect(out); o.start(t); o.stop(t + 1.05); break; } // siren
            case 6: { const o = osc('square', 2400), g = c.createGain(); o.frequency.exponentialRampToValueAtTime(200, t + 0.25); env(g, 0.3, 0.3); o.connect(g).connect(out); o.start(t); o.stop(t + 0.35); break; } // laser
            default: { const n = noise(2), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(9000, t + 2); g.gain.setValueAtTime(0.01, t); g.gain.exponentialRampToValueAtTime(0.7, t + 1.9); g.gain.linearRampToValueAtTime(0, t + 2); n.connect(f).connect(g).connect(out); n.start(t); break; } // riser
        }
    }

    /** the widest a master-tempo stretch stays transparent: at +-8% the kick still punches and the hats do not flam;
     *  past it the transients smear and the track sounds like it is underwater. A DJ who wants more takes the fader
     *  past it by hand. SYNC will not do it behind his back, and it says the number when it refuses. */
    static readonly MAX_SYNC_STRETCH = 0.08;
    // ---- drift riding: keep a synced pair on the beat through a long mix ----
    /** the pair SYNC put together; riding only corrects that pair, never two tracks a DJ left apart on purpose */
    armed: { master: number; follower: number } | null = null;
    riding = false;
    private driftState: DriftState = driftInit();
    private driftBase = 1;
    private driftApplied = 0;
    /** how many times a pair drifted past the point where a rate trim cannot save it and had to be re-phased */
    driftRephases = 0;
    armDrift(follower: Deck, master?: Deck) {
        const i = this.decks.indexOf(follower), j = master ? this.decks.indexOf(master) : 1 - i;
        if (i < 0 || j < 0 || i === j) return;
        this.armed = { master: j, follower: i }; this.driftState = driftInit(); this.driftBase = follower.rate; this.driftApplied = 0;
    }
    /** a hand on the pitch fader, a new track, or a tempo-only sync all end the ride */
    disarmDrift() { this.releaseDrift(this.armed?.follower ?? 1); this.armed = null; }
    /** put the follower back on its synced rate and forget the correction */
    releaseDrift(follower = 1) {
        const f = this.decks[follower];
        if (f && Math.abs(this.driftApplied) > 1e-9) { this.riding = true; try { f.setRate(this.driftBase); } finally { this.riding = false; } }
        this.driftState = driftInit(); this.driftApplied = 0;
    }
    /** Ride the drift between two playing decks. SYNC matches the tempo once; two tracks whose detected BPM is a
     *  hair off, or a grid a few milliseconds out, still walk apart over eight bars. Every tick the measured phase
     *  error goes through the same PI controller the mix planner uses (src/engine/mix/drift.ts): a trim of at most
     *  0.5% of the rate, which nobody hears, instead of a seek, which everybody does. Past 40 ms the controller says
     *  a trim cannot save it, so the pair is re-phased once and the trim starts again. */
    rideDrift(master = this.armed?.master, follower = this.armed?.follower): DriftState['status'] | 'idle' {
        const m = master === undefined ? null : this.decks[master], f = follower === undefined ? null : this.decks[follower];
        if (!m || !f || !m.playing || !f.playing || !m.meta || !f.meta) { if (follower !== undefined) this.releaseDrift(follower); return 'idle'; }
        const st = driftStep(this.driftState, f.phaseError(m) * 1000);
        this.driftState = st;
        if (st.status === 'lost') {                       // too far for a trim: re-phase, then start the trim again
            const r = f.syncPhase(m); this.driftRephases++;
            this.driftState = driftInit(); this.driftApplied = 0;
            this.riding = true; try { f.setRate(this.driftBase); } finally { this.riding = false; }
            return r ? 'lost' : this.driftState.status;
        }
        if (Math.abs(st.trim - this.driftApplied) > 1e-6) {
            this.driftApplied = st.trim;
            this.riding = true; try { f.setRate(this.driftBase * (1 + st.trim)); } finally { this.riding = false; }
        }
        return st.status;
    }
}

/** The echo send for one deck: the send into the line, the delay, its feedback and the return level.
 *  `send` exists so the line can be closed without killing the tail: the repeats ring on in the loop and fade at
 *  the feedback rate, which is what an echo-out sounds like. */
export interface EchoSend { send: GainNode; delay: DelayNode; fb: GainNode; wet: GainNode; deck: 0 | 1; params: { delaySec: number; feedback: number; wet: number; send: number } }

/** Delay, feedback and return level for an echo at `beatSec` per beat. Pure so it can be tested without audio.
 *  The repeat lands on a musical division of the beat (default a half beat), the feedback stays under 0.85 so the tail
 *  always decays, and the delay is never shorter than 10 ms (a delay of 0 is a comb filter, not an echo). */
export function echoParams(beatSec: number, opts?: { division?: number; feedback?: number; wet?: number }): { delaySec: number; feedback: number; wet: number } {
    const div = Math.max(1, Math.min(8, opts?.division ?? 2));
    const delaySec = Math.max(0.01, (beatSec > 0 ? beatSec : 0.5) / div);
    const feedback = Math.max(0, Math.min(0.85, opts?.feedback ?? 0.45));
    const wet = Math.max(0, Math.min(1, opts?.wet ?? 0.7));
    return { delaySec, feedback, wet };
}

export class Deck {
    buffer: AudioBuffer | null = null; meta: TrackMeta | null = null;
    rate = 1; playing = false; anchorPos = 0; anchorTime = 0;
    loop: { on: boolean; start: number; end: number } = { on: false, start: 0, end: 0 };
    cues: (number | null)[] = [null, null, null, null];
    manualCues: boolean[] = [false, false, false, false]; // slots the DJ touched; auto cue points never overwrite these
    autoCues: boolean[] = [false, false, false, false]; // slots currently holding an auto-placed point
    cue = 0;
    src: AudioBufferSourceNode | null = null;
    low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode; filt: BiquadFilterNode;
    vol: GainNode; xfade: GainNode; analyser: AnalyserNode;
    dry: GainNode; wet: GainNode; fxIn: GainNode;
    /** insert point for transition plugins (Live firing): pass-through between the deck FX and the channel fader */
    plIn: GainNode; plOut: GainNode;
    delay: DelayNode; fb: GainNode; echoWet: GainNode; verb: ConvolverNode; verbWet: GainNode;
    flDelay: DelayNode; flLfo: OscillatorNode; flDepth: GainNode; flWet: GainNode; flFb: GainNode;
    fx: FxType = 'echo'; fxAmt = 0;
    kill = { low: false, mid: false, high: false };
    eq = { low: 0, mid: 0, high: 0 };
    onEnd?: () => void;
    constructor(public e: Engine, public idx: number) {
        const c = e.ctx;
        this.trimG = c.createGain(); this.kd = c.createGain(); this.kw = c.createGain(); this.kw.gain.value = 0;
        this.low = c.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 250;
        this.mid = c.createBiquadFilter(); this.mid.type = 'peaking'; this.mid.frequency.value = 1200; this.mid.Q.value = 0.7;
        this.high = c.createBiquadFilter(); this.high.type = 'highshelf'; this.high.frequency.value = 4000;
        this.filt = c.createBiquadFilter(); this.filt.type = 'allpass'; this.filt.frequency.value = 1000;
        this.fxIn = c.createGain(); this.dry = c.createGain(); this.wet = c.createGain();
        this.vol = c.createGain(); this.vol.gain.value = 0.9; this.xfade = c.createGain(); this.analyser = c.createAnalyser(); this.analyser.fftSize = 512;
        this.kd.connect(this.trimG); this.kw.connect(this.trimG); this.trimG.connect(this.low);
        this.low.connect(this.mid); this.mid.connect(this.high); this.high.connect(this.fxIn);
        this.plIn = c.createGain(); this.plOut = c.createGain(); this.plIn.connect(this.plOut); this.plOut.connect(this.vol);
        this.fxIn.connect(this.dry); this.dry.connect(this.plIn); this.wet.connect(this.plIn);
        // echo
        this.delay = c.createDelay(2); this.fb = c.createGain(); this.fb.gain.value = 0.45; this.echoWet = c.createGain(); this.echoWet.gain.value = 0;
        this.fxIn.connect(this.delay); this.delay.connect(this.fb); this.fb.connect(this.delay); this.delay.connect(this.echoWet); this.echoWet.connect(this.wet);
        // reverb (synthetic impulse)
        this.verb = c.createConvolver(); const len = Math.floor(c.sampleRate * 2.2), ir = c.createBuffer(2, len, c.sampleRate);
        for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
        this.verb.buffer = ir; this.verbWet = c.createGain(); this.verbWet.gain.value = 0;
        this.fxIn.connect(this.verb); this.verb.connect(this.verbWet); this.verbWet.connect(this.wet);
        // flanger
        this.flDelay = c.createDelay(0.05); this.flDelay.delayTime.value = 0.004; this.flLfo = c.createOscillator(); this.flLfo.frequency.value = 0.25;
        this.flDepth = c.createGain(); this.flDepth.gain.value = 0.003; this.flWet = c.createGain(); this.flWet.gain.value = 0; this.flFb = c.createGain(); this.flFb.gain.value = 0.5;
        this.flLfo.connect(this.flDepth); this.flDepth.connect(this.flDelay.delayTime); this.flLfo.start();
        this.fxIn.connect(this.flDelay); this.flDelay.connect(this.flFb); this.flFb.connect(this.flDelay); this.flDelay.connect(this.flWet); this.flWet.connect(this.wet);
        this.filtIn = false; this.vol.connect(this.xfade); this.vol.connect(this.analyser); this.xfade.connect(e.master);
        this.setFx(this.fx, 0);
    }
    get trackRate() { return this.rate; }
    get bpmNow() { return this.meta && this.meta.bpm ? this.meta.bpm * this.rate : 0; }
    pos(): number {
        if (!this.buffer) return 0;
        if (!this.playing) return this.anchorPos;
        if (this.braking) { const b = this.braking, tau = Math.min(this.e.ctx.currentTime - b.t0, b.dur); return Math.min(this.buffer.duration, b.p0 + b.r0 * (tau - tau * tau / (2 * b.dur))); }
        if (this.e.ctx.currentTime < this.anchorTime) return this.anchorPos; // latency-shifted start has not sounded yet
        let p = this.anchorPos + (this.e.ctx.currentTime - this.anchorTime) * this.rate;
        if (this.loop.on && p >= this.loop.end) { const L = this.loop.end - this.loop.start; p = this.loop.start + ((p - this.loop.start) % L); }
        return Math.min(p, this.buffer.duration);
    }
    private reanchor() { this.anchorPos = this.pos(); this.anchorTime = this.e.ctx.currentTime; }
    load(buf: AudioBuffer, meta: TrackMeta) {
        this.stopSrc(); this.playing = false; this.buffer = buf; this.loadStretch(); this.meta = meta; this.anchorPos = 0; this.cue = meta.firstBeat;
        this.loop = { on: false, start: 0, end: 0 }; this.cues = [null, null, null, null]; this.manualCues = [false, false, false, false]; this.autoCues = [false, false, false, false]; this.restoreCues(); this.setRate(1); if (this.e.lockBpm && meta.bpm) this.setRate(this.e.lockBpm / meta.bpm); this.updateFx();
    }
    /** hot cues saved on the track (only slots the DJ touched; auto cues are recomputed) */
    private restoreCues() { const h = this.meta?.hotcues; if (!h) return; for (let i = 0; i < 4; i++) { const v = h[String(i)]; if (v === undefined) continue; this.manualCues[i] = true; this.cues[i] = typeof v === 'number' && isFinite(v) && this.buffer && v >= 0 && v <= this.buffer.duration ? v : null; } }
    /** automatic phrase cues (first downbeat, then every 8 bars) minus the ones the DJ hid; empty when the grid is not trusted */
    phraseCues(): { bar: number; t: number }[] { const m = this.meta; if (!m) return []; const all = phrasePoints(m) || [], off = m.phraseOff || []; return all.filter((c) => !off.includes(c.bar)); }
    phraseHiddenCount(): number { return (this.meta?.phraseOff || []).length; }
    phraseHide(bar: number) { const m = this.meta; if (!m) return; m.phraseOff = [...new Set([...(m.phraseOff || []), bar])]; this.e.onMeta?.(m); }
    phraseRestore() { const m = this.meta; if (!m || !m.phraseOff?.length) return; m.phraseOff = []; this.e.onMeta?.(m); }
    private saveCue(i: number) { const m = this.meta; if (!m) return; m.hotcues = { ...(m.hotcues || {}), [String(i)]: this.cues[i] }; this.e.onMeta?.(m); }
    private stopSrc() { if (this.braking) { this.braking = null; if (this.brakeT) { clearTimeout(this.brakeT); this.brakeT = null; } } if (this.stActive) { this.stActive = false; if (this.stEnd) { clearTimeout(this.stEnd); this.stEnd = null; } try { this.st.stop(); } catch { /* */ } if (this.stG) { const g = this.stG.gain; try { g.cancelScheduledValues(this.e.ctx.currentTime); g.setValueAtTime(1, this.e.ctx.currentTime); } catch { /* */ } } } if (this.src) { this.src.onended = null; try { this.src.stop(); } catch { /* */ } this.src.disconnect(); this.src = null; } }
    // ---- Phase 2: grid corrections (saved with the track; the analyzer's own values are kept for Reset)
    private taps: number[] = [];
    editGrid(op: 'half' | 'double' | 'bar' | 'first' | 'shift-' | 'shift+' | 'tap' | 'reset'): string {
        const m = this.meta; if (!m || !this.buffer) return 'Load a track first.';
        if (!m.auto) m.auto = { bpm: m.bpm, firstBeat: m.firstBeat };
        const was = { bpm: m.bpm, firstBeat: m.firstBeat }; let note = '';
        if (op === 'half') { m.bpm = Math.max(40, m.bpm / 2); note = 'BPM halved'; }
        else if (op === 'double') { m.bpm = Math.min(300, m.bpm * 2); note = 'BPM doubled'; }
        else if (op === 'bar') { if (m.bpm > 0) m.firstBeat += 60 / m.bpm; note = 'bar line moved one beat later (the 1 is now on the next beat)'; }
        else if (op === 'first') { m.firstBeat = this.pos(); note = 'first beat set at the playhead'; }
        else if (op === 'shift-' || op === 'shift+') { m.firstBeat += op === 'shift+' ? 0.005 : -0.005; note = 'grid moved 5 ms'; }
        else if (op === 'tap') {
            const t = performance.now(); if (this.taps.length && t - this.taps[this.taps.length - 1] > 2000) this.taps = []; this.taps.push(t); if (this.taps.length > 8) this.taps.shift();
            if (this.taps.length < 4) return `Tap ${this.taps.length}/4 ...`;
            const iv = (this.taps[this.taps.length - 1] - this.taps[0]) / (this.taps.length - 1) / 1000; m.bpm = Math.round(600 / iv) / 10; m.firstBeat = this.pos(); note = `tapped ${m.bpm} BPM, first beat at the playhead`;
        }
        else if (op === 'reset') { m.bpm = m.auto.bpm; m.firstBeat = m.auto.firstBeat; note = 'grid reset to the analyzer values'; }
        syncGridToConstant(m, op, was);
        if (this.e.lockBpm && m.bpm) this.setRate(this.e.lockBpm / m.bpm);
        this.updateFx(); return note;
    }
    shifter: AudioWorkletNode | null = null; trimG!: GainNode; kd!: GainNode; kw!: GainNode; trimDb = 0;
    setTrim(db: number) { this.trimDb = db; this.trimG.gain.setTargetAtTime(Math.pow(10, db / 20), this.e.ctx.currentTime, 0.01); }
    private touched = false; private pend = 0; private pt: ReturnType<typeof setTimeout> | null = null; private bt: ReturnType<typeof setTimeout> | null = null;
    st: any = null; stActive = false; private stEnd: ReturnType<typeof setTimeout> | null = null; private stLoaded: AudioBuffer | null = null; stG: GainNode | null = null;
    /** high quality time-stretch / key-lock engine (Signalsmith Stretch, MIT) */
    async initStretch() { if (this.st || !this.e.stretchFn) return; this.st = await this.e.stretchFn(this.e.ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }); this.stG = this.e.ctx.createGain(); this.st.connect(this.stG); this.stG.connect(this.trimG); this.loadStretch(); }
    loadStretch() { if (!this.st || this.stLoaded === this.buffer) return; void this.st.dropBuffers(); this.stLoaded = this.buffer; const b = this.buffer; if (!b) return; const L = b.getChannelData(0).slice(), R = (b.numberOfChannels > 1 ? b.getChannelData(1) : b.getChannelData(0)).slice(); void this.st.addBuffers([L, R], [L.buffer, R.buffer]); }
    /** semitones to shift this deck's track into the set key (0 when off or key unknown) */
    keySemis(): number { if (!this.e.setKey || !this.meta) return 0; return keyDeltaSemis(this.meta.camelot, this.e.setKey) ?? 0; }
    /** pitch ratio for the classic fallback shifter: set-key shift on top of tempo compensation */
    private shiftRatio(): number { const s = this.keySemis(); if (!this.e.keyLock && s === 0) return 1; return Math.pow(2, s / 12) / this.rate; }
    /** true when playback goes through the stretch engine (key lock on and tempo is not 100%, or a set-key shift is active) */
    useStretch(): boolean { return !this.braking && !!this.st && this.e.hqActive() && this.stLoaded === this.buffer && ((this.e.keyLock && Math.abs(this.rate - 1) > 0.002) || this.keySemis() !== 0); }
    /** switch between the plain player and the stretch engine at the same playhead when the situation changes */
    syncMode() {
        if (!this.playing || this.scratching || this.useStretch() === this.stActive) return;
        if (!this.buffer) return;
        const now = this.e.ctx.currentTime, p = this.pos();
        if (this.useStretch()) {
            // plain/classic -> stretch: the stretch output starts STRETCH_INPUT_LATENCY of source audio late;
            // start it that far ahead and keep the old source running until its output arrives (seamless handover)
            const Lw = STRETCH_INPUT_LATENCY / this.rate, old = this.src; this.src = null;
            if (old) { old.onended = () => { try { old.disconnect(); } catch { /* */ } }; try { old.stop(now + Lw + 0.005); } catch { /* */ } }
            this.anchorPos = Math.min(p + STRETCH_INPUT_LATENCY, this.buffer.duration - 0.01);
            this.startSrc();
        } else {
            // stretch -> plain: pos() is audible-true (stretch latency is absorbed at start), so restart the plain path exactly at pos()
            try { this.st.stop(); } catch { /* */ }
            this.stActive = false; if (this.stEnd) { clearTimeout(this.stEnd); this.stEnd = null; }
            this.anchorPos = p; this.anchorTime = now;
            this.startSrc();
        }
    }
    private stSemis() { return this.keySemis(); } // 0 = stretch changes tempo only (key lock); nonzero = set-key shift, tempo untouched
    private armEnd() { if (this.stEnd) clearTimeout(this.stEnd); if (!this.stActive || !this.buffer) return; const left = (this.loop.on ? 1e9 : (this.buffer.duration - this.pos()) / this.rate); if (left > 1e6) return; this.stEnd = setTimeout(() => { this.stEnd = null; if (this.stActive && this.playing) { this.stopSrc(); this.playing = false; this.anchorPos = this.buffer ? this.buffer.duration : 0; this.onEnd?.(); } }, left * 1000 + 60); }
    scratchNode: AudioWorkletNode | null = null; scratching = false; private wasPlaying = false; private sTarget = 0; private sPos = 0;
    private sendWin(centre: number, type: 'begin' | 'win') {
        const b = this.buffer!, sr = b.sampleRate, s0 = Math.max(0, Math.floor(centre) - 3 * sr), s1 = Math.min(b.length, Math.floor(centre) + 3 * sr);
        const L = b.getChannelData(0).slice(s0, s1), R = (b.numberOfChannels > 1 ? b.getChannelData(1) : b.getChannelData(0)).slice(s0, s1);
        this.scratchNode!.port.postMessage({ t: type, L, R, s0, pos: centre }, [L.buffer, R.buffer]);
    }
    /** platter touch: the track stops under the hand, moving the wheel scrubs at wheel speed, release resumes at the normal tempo */
    setTouch(on: boolean) {
        this.touched = on;
        if (on && !this.scratching) {
            if (!this.buffer || !this.scratchNode) return; // no worklet (old browser): jog falls back to stepping the position
            this.reanchor(); this.wasPlaying = this.playing; this.playing = false; this.stopSrc(); this.preview = false;
            this.scratching = true; this.sTarget = this.anchorPos; this.sPos = this.anchorPos; const sr = this.buffer.sampleRate; this.sendWin(this.anchorPos * sr, 'begin');
        } else if (!on && this.scratching) {
            this.scratching = false; this.scratchNode?.port.postMessage({ t: 'end' });
            this.anchorPos = Math.max(0, Math.min(this.sPos, this.buffer!.duration - 0.01)); if (this.wasPlaying) this.play(false);
        }
    }
    /** jog wheel: d = signed tick count. Touched: scratch. Not touched and playing (or side wheel): short pitch bend that returns by itself. Stopped: step the position. */
    jog(d: number, side = false) {
        if (!this.buffer || !d) return;
        if (this.scratching) { if (side) return; this.sTarget = Math.max(0, Math.min(this.buffer.duration - 0.01, this.sTarget + d * this.e.jogScale)); this.scratchNode!.port.postMessage({ t: 'target', v: this.sTarget * this.buffer.sampleRate }); return; }
        if (!this.playing || (this.touched && !side)) { this.pend += d; if (!this.pt) this.pt = setTimeout(() => { this.pt = null; const x = this.pend; this.pend = 0; this.seek(this.pos() + x * this.e.jogScale); }, 25); return; }
        const r = this.rate * (1 + Math.max(-12, Math.min(12, d)) * 0.012);
        if (this.src) this.src.playbackRate.setValueAtTime(r, this.e.ctx.currentTime); else if (this.stActive) this.st.schedule({ output: this.e.ctx.currentTime, rate: r });
        if (this.bt) clearTimeout(this.bt);
        this.bt = setTimeout(() => { this.bt = null; if (this.src) this.src.playbackRate.setValueAtTime(this.rate, this.e.ctx.currentTime); else if (this.stActive) this.st.schedule({ output: this.e.ctx.currentTime, rate: this.rate }); }, 70);
    }
    initShifter() { if (this.shifter) return; const n = this.e.makeShifter(); if (!n) return; n.connect(this.kw); this.shifter = n; const sn = this.e.makeScratch(); if (sn) { sn.connect(this.trimG); sn.port.onmessage = (m) => { const d = m.data; this.sPos = d.pos / (this.buffer?.sampleRate || 44100); if (this.scratching) { this.anchorPos = this.sPos; if (d.need && this.buffer) this.sendWin(d.pos, 'win'); } }; this.scratchNode = sn; } this.applyShift(); if (this.playing) { this.reanchor(); this.stopSrc(); this.startSrc(); } }
    applyShift() { const t = this.e.ctx.currentTime, p = this.shifter?.parameters.get('p'); const r = this.shiftRatio(); if (p) p.setValueAtTime(r, t); const w = this.shifter && !this.e.hqActive() && Math.abs(r - 1) > 0.002 ? 1 : 0; this.kw.gain.setTargetAtTime(w, t, 0.015); this.kd.gain.setTargetAtTime(1 - w, t, 0.015); }
    /** re-apply the set-key shift: switch engines if needed, else reschedule with the new semitones */
    applyKeyShift() { this.applyShift(); if (this.playing && !this.scratching) { if (this.useStretch() !== this.stActive) this.syncMode(); else if (this.stActive) { this.st.schedule({ output: this.e.ctx.currentTime, rate: this.rate, semitones: this.stSemis() }); this.armEnd(); } } }
    private startSrc() {
        if (!this.buffer) return;
        if (this.useStretch()) {
            // The stretch engine emits its first sample STRETCH_INPUT_LATENCY of source audio after schedule(), so scheduling
            // it at the press alone put the sound 150-160 ms late (measured, tests/browser/play-latency.py). Start the plain
            // player on the same buffer at the same position NOW so the press is heard at once, and hand over to the stretch
            // engine when its output arrives: the plain player's position at that moment is exactly the stretch input, so the
            // join is seamless and the playhead (anchorTime/anchorPos below) stays audible-true throughout.
            const now = this.e.ctx.currentTime, Lw = STRETCH_INPUT_LATENCY / this.rate;
            // Where the stretch starts and when the plain player hands over (see ./handover.ts for why it is planned this way)
            const ho = handoverPlan(now, Lw, this.rate, this.anchorPos, this.buffer.duration);
            const o: Record<string, unknown> = { output: ho.outAt, active: true, input: ho.input, rate: this.rate, semitones: this.stSemis(), tonalityHz: 14000, loopStart: 0, loopEnd: 0 };
            if (this.loop.on) { o.loopStart = this.loop.start; o.loopEnd = this.loop.end; }
            const pre = this.e.ctx.createBufferSource(); pre.buffer = this.buffer; pre.playbackRate.value = this.rate;
            const preG = this.e.ctx.createGain();
            pre.connect(preG); preG.connect(this.kd);
            pre.start(now, Math.min(this.anchorPos, this.buffer.duration - 0.001));
            // The stretch path is held silent by stG while it ramps, the plain player covers that ramp at full level, and
            // the hand-over is a 4 ms crossfade once the stretch is at full level (short enough not to comb).
            preG.gain.setValueAtTime(1, ho.handOver);
            preG.gain.linearRampToValueAtTime(0, ho.fadeEnd);
            try { pre.stop(ho.fadeEnd + 0.004); } catch { /* */ }
            if (this.stG) {
                const g = this.stG.gain;
                g.cancelScheduledValues(now); g.setValueAtTime(0, now);
                g.setValueAtTime(0, ho.handOver); g.linearRampToValueAtTime(1, ho.fadeEnd);
            }
            (this as unknown as Record<string, unknown>).__preGain = preG; // test hook: lets a harness silence the hand-over path
            this.st.schedule(o); this.stActive = true;
            this.anchorTime = now;
            this.armEnd();
            const old = this.src; this.src = null;
            if (old && old !== pre) { old.onended = null; try { old.stop(now + 0.002); } catch { /* */ } }
            this.src = pre;
            pre.onended = () => { if (this.src === pre) { this.src = null; try { pre.disconnect(); preG.disconnect(); } catch { /* */ } } };
            return;
        }
        const s = this.e.ctx.createBufferSource(); s.buffer = this.buffer; s.playbackRate.value = this.rate;
        if (this.loop.on) { s.loop = true; s.loopStart = this.loop.start; s.loopEnd = this.loop.end; }
        // same trick for the classic key-lock shifter: its ~1024-sample latency is absorbed into the start time
        const lat = this.shifter && !this.e.hqActive() && Math.abs(this.shiftRatio() - 1) > 0.002 ? 1024 / this.e.ctx.sampleRate : 0;
        s.connect(this.kd); if (this.shifter && !this.e.hqActive()) s.connect(this.shifter); s.start(this.e.ctx.currentTime + lat, Math.min(this.anchorPos, this.buffer.duration - 0.001));
        this.anchorTime = this.e.ctx.currentTime + lat;
        s.onended = () => { if (this.src === s && this.playing) { this.playing = false; this.anchorPos = this.buffer ? this.buffer.duration : 0; this.src = null; this.onEnd?.(); } };
        this.src = s;
    }
    play(auto = true) { if (!this.buffer || this.playing) return; { const back = this.slipTake(); if (back !== null) this.anchorPos = back; } this.anchorPos = playStartPos(this.anchorPos, this.buffer.duration); if (auto) this.autoStart(); this.playing = true; this.startSrc(); }
    /** Auto-sync at the moment a deck starts: match the tempo and/or snap to the beat of the deck that is already playing, from any point of the track */
    autoStart() {
        const e = this.e; if (e.autoSync === 'off' || e.lockBpm || !this.meta || !this.meta.bpm) return;
        const o = e.decks.find((x) => x !== this); if (!o || !o.playing || o.scratching || !o.meta || !o.meta.bpm) return;
        const msg = e.autoSync === 'full' ? this.sync(o) : this.syncTempo(o);
        e.onAuto?.(msg || `Auto-sync: matched to ${(o.meta.bpm * o.rate).toFixed(1)} BPM${e.autoSync === 'full' ? ' and snapped to the beat' : ''}`);
    }
    pause() { if (!this.playing) return; this.slipAt = null; this.anchorPos = this.pos(); this.playing = false; this.stopSrc(); }
    toggle() { if (this.braking) { this.cancelBrake(); return; } this.playing ? this.pause() : this.play(); }
    seek(t: number) {
        if (!this.buffer) return; this.slipAt = null; t = Math.max(0, Math.min(t, this.buffer.duration - 0.01));
        this.anchorPos = t; if (this.playing) { this.stopSrc(); this.startSrc(); }
    }
    // CUE: playing -> jump to cue & pause. Paused -> if at cue, preview while held; otherwise set cue here.
    cueDown() {
        if (!this.buffer) return;
        if (this.playing) { this.pause(); this.anchorPos = this.cue; return; }
        if (Math.abs(this.anchorPos - this.cue) > 0.02) this.cue = this.snapBeat(this.anchorPos); else { this.preview = true; this.play(false); }
    }
    preview = false;
    cueUp() { if (this.preview) { this.preview = false; this.pause(); this.anchorPos = this.cue; } }
    setRate(r: number) { if (!this.e.riding) this.e.disarmDrift?.();
        r = Math.max(0.5, Math.min(1.5, r)); if (this.braking) { this.rate = r; return; } // takes effect after the brake
        if (Math.abs(r - this.rate) < 1e-9) return; // avoid a pointless stretch reschedule (each one restarts the latency pipeline)
        if (this.playing) this.reanchor(); this.rate = r;
        if (this.src) this.src.playbackRate.setTargetAtTime(r, this.e.ctx.currentTime, 0.03); this.applyShift(); this.updateFx();
        if (this.playing && !this.scratching) { if (this.useStretch() !== this.stActive) this.syncMode(); else if (this.stActive) { this.st.schedule({ output: this.e.ctx.currentTime, rate: r, semitones: this.stSemis() }); this.armEnd(); } }
    }
    beatLen(): number { return this.meta && this.meta.bpm ? 60 / this.meta.bpm : 0; }
    phase(p = this.pos()): number {
        const b = this.beatLen(); if (!b || !this.meta) return 0;
        const ev = this.meta.grid?.beat_events, vr = !!this.meta.grid?.tempo.variable;
        if (vr && ev && ev.length >= 2 && p >= ev[0].time_seconds && p < ev[ev.length - 1].time_seconds) {
            let lo = 0, hi = ev.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ev[m].time_seconds <= p) lo = m; else hi = m; }
            const a = ev[lo].time_seconds, c = ev[hi].time_seconds; return c > a ? (p - a) / (c - a) : 0;
        }
        const x = (p - (ev && ev.length ? ev[0].time_seconds : this.meta.firstBeat)) / b; return x - Math.floor(x);
    }
    /** jump n beats (negative = back) on the beat grid; the beat phase is kept. Returns '' or the reason nothing moved. */
    jumpBeats(n: number): string {
        const b = this.beatLen(); if (!b || !this.buffer) return 'Beat jump needs a loaded track with a detected BPM';
        const t = this.pos() + n * b;
        if (t < 0) return 'Beat jump would go before the start of the track'; if (t > this.buffer.duration - 0.1) return 'Beat jump would go past the end of the track';
        if (this.playing && this.stActive && !this.scratching) {
            // key-lock (stretch) path: re-schedule the stretch engine in place. The old audio keeps playing until the new position arrives
            // (no stop, no gap), and the target is aimed one stretch latency ahead so the beats land exactly where the grid says.
            const to = Math.min(t + STRETCH_INPUT_LATENCY, this.buffer.duration - 0.05);
            this.anchorPos = to; this.startSrc(); return '';
        }
        this.seek(t); return '';
    }
    /** snap a time to the nearest beat when quantize is on */
    snapBeat(t: number): number { if (!this.e.quantize || !this.meta || !this.beatLen()) return t; const b = this.beatLen(), fb = this.meta.firstBeat; return Math.max(0, Math.min(this.buffer ? this.buffer.duration : t, fb + Math.round((t - fb) / b) * b)); }
    // ---- SLIP: while a loop (or brake) holds the sound, a hidden playhead keeps running; releasing returns to where the track would have been ----
    slip = false; private slipAt: { pos: number; time: number; rate: number } | null = null;
    get slipping() { return !!this.slipAt; }
    setSlip(on: boolean) { this.slip = on; if (!on) this.slipAt = null; }
    slipBegin() { if (this.slip && !this.slipAt && this.playing) this.slipAt = { pos: this.pos(), time: this.e.ctx.currentTime, rate: this.rate }; }
    /** where the track would be now; clears the slip. null when not slipping. Aimed one stretch latency ahead on the key-lock path so the beats land true. */
    slipTake(): number | null {
        const a = this.slipAt; if (!a || !this.buffer) { this.slipAt = null; return null; } this.slipAt = null;
        const t = a.pos + (this.e.ctx.currentTime - a.time) * a.rate;
        return Math.min(this.buffer.duration - 0.05, t + (this.useStretch() ? STRETCH_INPUT_LATENCY : 0));
    }
    // ---- BRAKE: vinyl-style stop. Pitch and tempo fall together to a standstill over `sec` seconds, then the deck pauses. ----
    braking: { t0: number; dur: number; r0: number; p0: number } | null = null; private brakeT: ReturnType<typeof setTimeout> | null = null;
    brake(sec: number) {
        if (!this.buffer || !this.playing || this.braking || this.scratching) return;
        this.slipBegin();
        const now = this.e.ctx.currentTime, p0 = this.pos(), r0 = this.rate, dur = Math.max(0.2, Math.min(6, sec));
        const wasStretch = this.stActive;
        this.braking = { t0: now, dur, r0, p0 };
        if (wasStretch) this.syncMode(); // braking is set, so useStretch() is false: key-lock engine -> plain player at the same playhead
        const r = this.src?.playbackRate; if (!r) { this.braking = null; return; }
        r.cancelScheduledValues(now); r.setValueAtTime(r0, now); r.linearRampToValueAtTime(0, now + dur);
        // the classic shifter keeps its ratio, so pitch falls with the speed (same as a platter)
        this.brakeT = setTimeout(() => { this.brakeT = null; if (!this.braking) return; const end = this.pos(); this.braking = null; this.stopSrc(); this.playing = false; this.anchorPos = end; this.onBrakeEnd?.(); }, dur * 1000 + 30);
    }
    onBrakeEnd?: () => void;
    /** PLAY pressed during a brake: back to full speed from where the platter is (after slip: from where the track would be) */
    cancelBrake() {
        if (!this.braking) return; const at = this.pos(), slipBack = this.slipTake(); this.stopSrc(); this.anchorPos = slipBack ?? at; this.startSrc();
    }
    setLoop(beats: number | null) {
        const b = this.beatLen(); if (!this.buffer) return;
        if (beats === null || !b) { if (this.loop.on) { this.reanchor(); this.loop.on = false; const back = this.slipTake(); if (back !== null) this.anchorPos = back; if (this.playing) { this.stopSrc(); this.startSrc(); } } return; }
        const p = this.pos(), m = this.meta!, snap = Math.round((p - m.firstBeat) / b), s = Math.max(0, m.firstBeat + snap * b);
        if (!this.loop.on) this.slipBegin();
        this.reanchor(); this.loop = { on: true, start: s, end: s + beats * b };
        if (this.playing) { if (this.anchorPos > this.loop.end) this.anchorPos = s; this.stopSrc(); this.startSrc(); }
    }
    hotCue(i: number, clear = false) {
        if (!this.buffer) return;
        if (clear) { this.manualCues[i] = true; this.autoCues[i] = false; this.cues[i] = null; this.saveCue(i); return; } // a cleared slot stays manual: auto never refills it
        const c = this.cues[i];
        if (c === null) { this.manualCues[i] = true; this.autoCues[i] = false; this.cues[i] = this.snapBeat(this.pos()); this.saveCue(i); } // a manually set slot is manual
        else this.seek(c); // jumping to an existing cue keeps its auto/manual flag
        if (c !== null && !this.playing) this.play();
    }
    // SYNC: match tempo and align beat phase to another deck
    syncTempo(o: Deck): string {
        if (!this.meta || !o.meta || !this.meta.bpm || !o.meta.bpm) return 'Both decks need a detected BPM';
        const target = o.meta.bpm * o.rate; let r = target / this.meta.bpm;
        if (r > 1.4) r /= 2; else if (r < 0.7) r *= 2; // half/double-time match
        if (Math.abs(r - 1) > Engine.MAX_SYNC_STRETCH + 1e-9) {
            const pct = (r - 1) * 100, lim = Engine.MAX_SYNC_STRETCH * 100;
            return `Matching ${target.toFixed(1)} BPM needs ${pct > 0 ? '+' : ''}${pct.toFixed(1)}% on this deck, past the ±${lim.toFixed(0)}% a stretch stays clean. Move the tempo by hand if you want it.`;
        }
        const c = Math.max(0.5, Math.min(1.5, r)); this.setRate(c);
        return Math.abs(c - r) > 1e-6 ? 'Target tempo is outside the pitch range' : '';
    }
    /** beat phase difference to another deck in seconds of this deck's own time, -half..+half beat (0 = aligned). Drift monitor reads this. */
    phaseError(o: Deck): number { if (!this.meta || !o.meta || !this.beatLen()) return 0; let d = o.phase() - this.phase(); d -= Math.round(d); return d * this.beatLen(); }
    syncPhase(o: Deck): string {
        if (!this.meta || !o.meta || !this.meta.bpm || !o.meta.bpm) return 'Both decks need a detected BPM';
        const e = this.phaseError(o); if (Math.abs(e) < 0.002) return '';
        // the seek restarts playback through a path whose output starts late; aim that far ahead so the beats land aligned
        const antic = this.useStretch() ? STRETCH_INPUT_LATENCY : (this.shifter && !this.e.hqActive() && Math.abs(this.shiftRatio() - 1) > 0.002 ? 1024 / this.e.ctx.sampleRate * this.rate : 0);
        let t = this.pos() + e + antic; const b = this.beatLen(), dur = this.buffer ? this.buffer.duration : 0;
        if (b && dur) { // near the track edge the exact target can fall outside the track; shift it by whole beats (phase stays aligned)
            while (t < 0) t += b; while (t > dur - 0.05) t -= b;
            if (t < 0 || t > dur - 0.05) return 'Too close to the track edge to align the beat';
        }
        this.seek(t); return '';
    }
    sync(o: Deck): string { const m = this.syncTempo(o); if (m === 'Both decks need a detected BPM') return m; const p = this.syncPhase(o); if (!m && !p) this.e.armDrift(this, o); return m || p; }
    setEq(band: 'low' | 'mid' | 'high', db: number) {
        this.eq[band] = db; const n = this[band]; n.gain.setTargetAtTime(this.kill[band] ? -40 : db, this.e.ctx.currentTime, 0.01);
    }
    setKill(band: 'low' | 'mid' | 'high', on: boolean) { this.kill[band] = on; this.setEq(band, this.eq[band]); }
    private filtIn = true;
    /** the filter is taken out of the signal path when the knob is centred (even an allpass shifts phase) */
    private filtRoute(on: boolean) { if (on === this.filtIn) return; this.filtIn = on; if (on) { this.high.disconnect(this.fxIn); this.high.connect(this.filt); this.filt.connect(this.fxIn); } else { this.high.disconnect(this.filt); this.filt.disconnect(this.fxIn); this.high.connect(this.fxIn); } }
    setFilter(v: number) { // -1..1 ; <0 low-pass, >0 high-pass
        const t = this.e.ctx.currentTime;
        if (Math.abs(v) < 0.03) { this.filt.type = 'allpass'; this.filtRoute(false); return; }
        this.filtRoute(true);
        if (v < 0) { this.filt.type = 'lowpass'; this.filt.frequency.setTargetAtTime(20000 * Math.pow(0.0125, -v), t, 0.02); }
        else { this.filt.type = 'highpass'; this.filt.frequency.setTargetAtTime(20 * Math.pow(250, v), t, 0.02); }
        this.filt.Q.value = 2;
    }
    setVol(v: number) { this.vol.gain.setTargetAtTime(v, this.e.ctx.currentTime, 0.01); }
    setFx(t: FxType, amt: number) { this.fx = t; this.fxAmt = amt; this.updateFx(); }
    updateFx() {
        const c = this.e.ctx.currentTime, a = this.fxAmt, bl = this.beatLen() ? this.beatLen() / (this.rate || 1) : 0.45;
        this.echoWet.gain.setTargetAtTime(this.fx === 'echo' ? a * 0.9 : 0, c, 0.02);
        this.verbWet.gain.setTargetAtTime(this.fx === 'reverb' ? a * 1.2 : 0, c, 0.02);
        this.flWet.gain.setTargetAtTime(this.fx === 'flanger' ? a * 0.8 : 0, c, 0.02);
        this.delay.delayTime.setTargetAtTime(Math.min(1.9, bl * 0.75), c, 0.05);
    }
    level(): number { const a = new Float32Array(this.analyser.fftSize); this.analyser.getFloatTimeDomainData(a); let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m; }
}

// ---------- built-in demo tracks (synthesized) so the app can be tried with no files ----------
export function makeDemo(ctx: AudioContext, kind: 'house' | 'techno'): AudioBuffer {
    const sr = ctx.sampleRate, secs = 72, bpm = kind === 'house' ? 124 : 130, beat = 60 / bpm;
    const n = Math.floor(sr * secs), x = new Float32Array(n), first = kind === 'house' ? 0.25 : 0.1;
    const chord = kind === 'house' ? [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 207.65, 246.94]] : [[146.83, 174.61, 220], [146.83, 174.61, 220], [130.81, 155.56, 196], [116.54, 146.83, 174.61]];
    const bassN = kind === 'house' ? [55, 43.65, 49, 41.2] : [36.71, 36.71, 32.7, 29.14];
    let seed = kind === 'house' ? 7 : 13; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
    const total = Math.floor((secs - first) / beat);
    for (let b = 0; b < total; b++) {
        const t0 = first + b * beat, i0 = Math.floor(t0 * sr), bar = Math.floor(b / 4) % 4, section = Math.floor(b / 32); // 8 bars each
        const hasKick = !(b >= 16 && b < 24 && section === 0 && false);
        if (hasKick) for (let i = 0; i < sr * 0.35 && i0 + i < n; i++) { const t = i / sr; x[i0 + i] += 0.9 * Math.sin(2 * Math.PI * (48 * t + 14 * (1 - Math.exp(-t * 28)) * 0 + 110 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 11); }
        // off-beat hat + bass + clap
        const h0 = i0 + Math.floor(beat / 2 * sr);
        for (let i = 0; i < sr * 0.05 && h0 + i < n; i++) x[h0 + i] += 0.12 * rnd() * Math.exp(-i / (sr * 0.012));
        if (b % 2 === 1) for (let i = 0; i < sr * 0.12 && i0 + i < n; i++) x[i0 + i] += 0.22 * rnd() * Math.exp(-i / (sr * 0.03));
        const bf = bassN[bar];
        for (let i = 0; i < beat * sr * 0.45 && h0 + i < n; i++) { const t = i / sr; x[h0 + i] += 0.35 * Math.sin(2 * Math.PI * bf * t) * Math.exp(-t * 7); }
        if (b % 4 === 0 && section >= 0) { const ch = chord[bar]; const len = Math.floor(beat * 4 * sr * (kind === 'house' ? 0.9 : 0.5)); for (let i = 0; i < len && i0 + i < n; i++) { const t = i / sr, e = Math.min(1, t * 30) * Math.exp(-t * (kind === 'house' ? 1.2 : 5)); let s = 0; for (const f of ch) s += Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(2 * Math.PI * f * 2 * t); x[i0 + i] += 0.07 * s * e; } }
    }
    let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(x[i])); const g = 0.9 / (m || 1);
    const buf = ctx.createBuffer(2, n, sr); const l = buf.getChannelData(0), r = buf.getChannelData(1);
    for (let i = 0; i < n; i++) { l[i] = x[i] * g; r[i] = x[i] * g; }
    return buf;
}

/** One loop slot: any uploaded audio, looped seamlessly; many slots can play at once. */
export class LoopSlot {
    name = ''; buf: AudioBuffer | null = null; bpm = 0; bars = 1; playing = false; armed = false; vol = 0.8; match = false;
    startAt = 0; lastDelay = 0;
    private src: AudioBufferSourceNode | null = null; private gain: GainNode | null = null;
    constructor(private e: Engine) {}
    load(buf: AudioBuffer, name: string, bpm: number) {
        this.stop(); this.buf = buf; this.name = name;
        // guess bar count from detected tempo, snap to 1/2/4/8/16, then derive exact loop tempo from it
        const guess = bpm > 0 ? (buf.duration * bpm) / 240 : 1; const opts = [1, 2, 4, 8, 16];
        this.bars = opts.reduce((a, b) => (Math.abs(b - guess) < Math.abs(a - guess) ? b : a), 1); this.syncBpm(); this.match = true; void this.initStretch();
    }
    syncBpm() { this.bpm = this.buf ? (this.bars * 240) / this.buf.duration : 0; }
    setBars(n: number) { this.bars = n; this.syncBpm(); this.refresh(); }
    clear() { this.stop(); this.buf = null; this.stLoaded = null; this.name = ""; this.bpm = 0; }
    rate(): number { const m = this.e.masterBpm(); return this.match && m && this.bpm ? Math.min(2, Math.max(0.5, m / this.bpm)) : 1; }
    /** seconds (audio clock) until the next bar line of the playing deck; 0 when nothing to sync to */
    delayToBar(): number {
        const d = this.e.decks.find((x) => x.playing && x.meta && x.meta.bpm); if (!d || !this.match) return 0;
        const bl = d.beatLen(), idx = (d.pos() - d.meta!.firstBeat) / bl, next = Math.ceil(idx / 4 - 1e-6) * 4;
        return Math.max(0, ((next - idx) * bl) / d.rate);
    }
    st: any = null; private stLoaded: AudioBuffer | null = null; stOn = false; private curRate = 1;
    /** per-slot Signalsmith Stretch node, created when a loop is loaded */
    async initStretch() {
        if (!this.buf || !this.e.stretchFn) return; const b = this.buf;
        if (!this.st) { this.st = await this.e.stretchFn(this.e.ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] }); }
        if (this.buf !== b || this.stLoaded === b) return; void this.st.dropBuffers(); this.stLoaded = b;
        const L = b.getChannelData(0).slice(), R = (b.numberOfChannels > 1 ? b.getChannelData(1) : b.getChannelData(0)).slice(); await this.st.addBuffers([L, R], [L.buffer, R.buffer]);
        if (this.playing) this.applyShift();
    }
    useStretch(): boolean { return !!this.st && this.e.hqActive() && this.e.keyLock && !!this.buf && this.stLoaded === this.buf && Math.abs(this.curRate - 1) > 0.002; }
    private stopNodes() {
        if (this.stOn) { try { this.st.stop(); } catch { /* */ } try { this.st.disconnect(); } catch { /* */ } this.stOn = false; }
        if (this.src) { try { this.src.stop(); } catch { /* already stopped */ } this.src.disconnect(); this.src = null; }
        this.shift?.disconnect(); this.shift = null; this.dg = null; this.wg = null;
    }
    /** start sound from loop position pos (seconds) at audio time when */
    private begin(pos: number, when: number) {
        const c = this.e.ctx, g = this.gain!, b = this.buf!;
        if (this.useStretch()) {
            this.st.connect(g); this.st.schedule({ output: when, active: true, input: pos, rate: this.curRate, semitones: 0, tonalityHz: 14000, loopStart: 0, loopEnd: b.duration }); this.stOn = true; return;
        }
        const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = this.curRate;
        const dg = c.createGain(); s.connect(dg); dg.connect(g); this.dg = dg; this.wg = null;
        if (!this.e.hqActive()) { const sh = this.e.makeShifter(); this.shift = sh; if (sh) { sh.parameters.get('p')!.value = this.e.ratioFor(this.curRate); const wg = c.createGain(); s.connect(sh); sh.connect(wg); wg.connect(g); this.wg = wg; } }
        s.start(when, pos); this.src = s; this.applyShift();
    }
    private posNow(): number {
        if (!this.buf) return 0; const c = this.e.ctx; if (c.currentTime < this.startAt) return 0;
        const from = Math.max(this.rateAt, this.startAt); const sec = this.posAtRate + (c.currentTime - from) * this.curRate; return ((sec % this.buf.duration) + this.buf.duration) % this.buf.duration;
    }
    start() {
        if (!this.buf || this.playing) return; this.e.init();
        const c = this.e.ctx, g = c.createGain(); g.gain.value = this.vol; g.connect(this.e.sampler); this.gain = g; this.curRate = this.rate();
        const delay = this.delayToBar(); this.lastDelay = delay; this.startAt = c.currentTime + delay; this.playing = true;
        this.rateAt = c.currentTime; this.posAtRate = 0; this.begin(0, this.startAt);
        if (delay > 0.02) { this.armed = true; setTimeout(() => { this.armed = false; }, delay * 1000); }
    }
    private rateAt = 0; private posAtRate = 0;
    shift: AudioWorkletNode | null = null; dg: GainNode | null = null; wg: GainNode | null = null;
    applyShift() {
        if (!this.playing || !this.buf) return; const c = this.e.ctx;
        if (this.useStretch() !== this.stOn) { const armed = c.currentTime < this.startAt, pos = this.posNow(); this.posAtRate = pos; this.rateAt = Math.max(c.currentTime, this.startAt); this.stopNodes(); this.begin(pos, armed ? this.startAt : c.currentTime); return; }
        if (this.stOn) return; const t = c.currentTime, p = this.shift?.parameters.get('p'); if (p) p.setValueAtTime(this.e.ratioFor(this.curRate), t);
        const w = this.shift && !this.e.hqActive() && this.e.needShift(this.curRate) ? 1 : 0; this.wg?.gain.setTargetAtTime(w, t, 0.015); this.dg?.gain.setTargetAtTime(1 - w, t, 0.015);
    }
    /** position inside the loop as 0..1 (0 while armed) */
    progress(): number { if (!this.playing || !this.buf) return 0; return this.posNow() / this.buf.duration; }
    /** keep the loop locked to the master tempo */
    refresh() {
        if (!this.playing || !this.buf) return; const r = this.rate(); if (Math.abs(this.curRate - r) < 1e-4) return;
        const c = this.e.ctx, armed = c.currentTime < this.startAt, pos = this.posNow();
        this.posAtRate = pos; this.rateAt = Math.max(c.currentTime, this.startAt); this.curRate = r;
        if (this.stOn && this.useStretch()) { this.st.schedule({ output: armed ? this.startAt : c.currentTime, active: true, input: pos, rate: r, semitones: 0, tonalityHz: 14000, loopStart: 0, loopEnd: this.buf.duration }); return; }
        if (this.src && !this.stOn && !this.useStretch()) { this.src.playbackRate.value = r; this.applyShift(); return; }
        this.applyShift();
    }
    stop() { this.stopNodes(); this.gain?.disconnect(); this.gain = null; this.playing = false; this.armed = false; }
    toggle() { if (this.playing) this.stop(); else this.start(); }
    setVol(v: number) { this.vol = v; if (this.gain) this.gain.gain.value = v; }
    setMatch(m: boolean) { this.match = m; this.refresh(); }
}

