// Transition plugin audio. One code path for Studio preview, offline export and (through firePlugin) Live.
// Each plugin is inserted into a deck's output path (Tap) or the mix bus. Times are AudioContext seconds, lengths in master beats.
import type { PluginCurve, PluginId, PluginInstance, PluginTarget } from './plugins';
import { FLAT_Q, BASS_SHELF_HZ } from '../knowledge/eqmoves';
import { PLUGIN_DEFS, filterEndHz } from './plugins';
import { makeIR } from './fx';

/** what runPlugin needs from a deck path: Studio uses Tap, Live uses LiveTap */
export interface TapLike { insert(input: AudioNode, output: AudioNode): void; send(input: AudioNode, output: AudioNode): void; sendFrom(src: AudioNode, input: AudioNode, output: AudioNode): void; readonly context: BaseAudioContext }
/** a signal path "src -> dest" that plugins can be spliced into, in order */
export class Tap implements TapLike {
    private head: AudioNode;
    constructor(private ctx: BaseAudioContext, src: AudioNode, private dest: AudioNode) { this.head = src; src.disconnect(); src.connect(dest); }
    /** serial insert: head -> input ... output -> dest */
    insert(input: AudioNode, output: AudioNode) { this.head.disconnect(this.dest); this.head.connect(input); output.connect(this.dest); this.head = output; }
    /** parallel send: head -> input ... output -> dest (head keeps going to dest) */
    send(input: AudioNode, output: AudioNode) { this.head.connect(input); output.connect(this.dest); }
    /** parallel send from another node (e.g. the deck before its fader) */
    sendFrom(src: AudioNode, input: AudioNode, output: AudioNode) { src.connect(input); output.connect(this.dest); }
    get context() { return this.ctx; }
}
/** aPre: the outgoing deck before its fader, so echo and reverb tails keep the full level while the deck fades */
export interface PluginPorts { a: TapLike; b: TapLike; aPre?: AudioNode; bPre?: AudioNode }
/** extra delay (samples) a feedback loop adds on top of the DelayNode's delayTime. Chrome adds one render quantum (128); the spec only requires a minimum, so WebKit may differ.
 *  It is measured once per sample rate with a tiny offline render and cached; until then the Chrome value is used. */
const loopExtra = new Map<number, number>();
let calibrating = new Map<number, Promise<number>>();
export const loopCalibrated = (rate: number) => loopExtra.has(rate);
export function calibrateLoop(rate: number): Promise<number> {
    const c = calibrating.get(rate); if (c) return c;
    const p = (async () => {
        try {
            const O = (globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext }).OfflineAudioContext; if (!O) throw new Error('no offline');
            const D = 300, ctx = new O(1, 4096, rate), buf = ctx.createBuffer(1, 8, rate); buf.getChannelData(0)[0] = 1;
            const src = ctx.createBufferSource(); src.buffer = buf;
            const d = ctx.createDelay(1); d.delayTime.value = D / rate; const fb = ctx.createGain(); fb.gain.value = 0.9;
            src.connect(d); d.connect(fb); fb.connect(d); d.connect(ctx.destination); src.start(0);
            const x = (await ctx.startRendering()).getChannelData(0), pk: number[] = [];
            for (let i = 0; i < x.length && pk.length < 2; i++) if (Math.abs(x[i]) > 0.3 && (!pk.length || i - pk[pk.length - 1] > 20)) pk.push(i);
            if (pk.length < 2) throw new Error('no echo');
            const extra = pk[1] - pk[0] - D; if (extra < 0 || extra > 1024) throw new Error('odd');
            loopExtra.set(rate, extra); return extra;
        } catch { loopExtra.set(rate, 128); return 128; }
    })();
    calibrating.set(rate, p); return p;
}
if (typeof window !== 'undefined') { calibrateLoop(44100); calibrateLoop(48000); }
const loopDelay = (ctx: BaseAudioContext, t: number) => { const q = (loopExtra.get(ctx.sampleRate) ?? 128) / ctx.sampleRate; return Math.max(128 / ctx.sampleRate, t - q); };

export interface PluginRun { target?: PluginTarget; plugin: PluginId; startT: number; lengthBeats: number; amount: number; main: number; curve: PluginCurve; beat: number; mode?: 'lp' | 'hp'; /** Echo Out checks (spec.echoChecks): echo high-passed so bass stays out of the tail, and engaged one beat before the dry deck starts to fade so there is audio to repeat */ echoChecks?: boolean }

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
/** curve shape: u 0..1 -> 0..1 */
export function shape(curve: PluginCurve, u: number, beats = 4): number {
    u = clamp(u);
    if (curve === 'ease') return u * u * (3 - 2 * u);
    if (curve === 'step') { const n = Math.max(2, Math.round(beats)); return Math.floor(u * n) / (n - 1 || 1) > 1 ? 1 : Math.min(1, Math.floor(u * n) / (n - 1)); }
    return u;
}
/** automate a param along a curve with N breakpoints. map(shaped 0..1) -> param value. Exponential-safe (values must be > 0 for exp) */
function sweep(p: AudioParam, t0: number, dur: number, curve: PluginCurve, beats: number, map: (s: number) => number) {
    const N = 48; p.setValueAtTime(map(0), t0);
    for (let i = 1; i <= N; i++) p.linearRampToValueAtTime(map(shape(curve, i / N, beats)), t0 + dur * i / N);
}

/** run-time stop list, so a stopped mix silences plugin tails */
export interface PluginHandle { stop(): void }

export function runPlugin(ctx: BaseAudioContext, ports: PluginPorts, r: PluginRun): PluginHandle {
    const T0 = Math.max(0, r.startT), len = Math.max(0.05, r.lengthBeats * r.beat), T1 = T0 + len;
    const amt = clamp(r.amount / 100), main = clamp(r.main / 100);
    // target: which deck this effect acts on (A = outgoing, B = incoming). Default A, as before. Bass Swap always works on both decks.
    const side = r.target === 'B' ? ports.b : ports.a, pre = r.target === 'B' ? ports.bPre : ports.aPre;
    const nodes: AudioNode[] = []; const srcs: AudioScheduledSourceNode[] = [];
    const keep = <N extends AudioNode>(n: N): N => { nodes.push(n); return n; };

    if (r.plugin === 'filterSweep' && r.mode === 'hp') {
        // guide 4.2: outgoing deck high-pass rises from 20 Hz to 150-500 Hz (main), the kick and bass thin out and B can bring its own low end. Log sweep, low resonance.
        const f = keep(ctx.createBiquadFilter()); f.type = 'highpass'; f.Q.value = FLAT_Q;
        const f2 = keep(ctx.createBiquadFilter()); f2.type = 'highpass'; f2.Q.value = FLAT_Q; f.connect(f2);
        const endHz = 150 + 350 * main * (0.35 + amt * 0.65);
        for (const x of [f, f2]) { x.frequency.setValueAtTime(20, 0); x.frequency.setValueAtTime(20, T0); sweep(x.frequency, T0, len, r.curve, r.lengthBeats, (u) => 20 * Math.pow(endHz / 20, u)); }
        ports.a.insert(f, f2);
    } else if (r.plugin === 'filterSweep') {
        // outgoing deck low-pass closes from open to the cutoff, resonance rises with amount; stays closed while the deck leaves
        const f = keep(ctx.createBiquadFilter()); f.type = 'lowpass'; f.Q.value = FLAT_Q + amt * 0.5;  // dB; capped so the cascade peaks near +3 dB
        const f2 = keep(ctx.createBiquadFilter()); f2.type = 'lowpass'; f2.Q.value = FLAT_Q; f.connect(f2);
        const endHz = filterEndHz(main, amt);
        f.frequency.setValueAtTime(20000, 0); f.frequency.setValueAtTime(20000, T0);
        f2.frequency.setValueAtTime(20000, 0); f2.frequency.setValueAtTime(20000, T0);
        sweep(f.frequency, T0, len, r.curve, r.lengthBeats, (s) => 20000 * Math.pow(endHz / 20000, s));
        sweep(f2.frequency, T0, len, r.curve, r.lengthBeats, (s) => 20000 * Math.pow(endHz / 20000, s));
        side.insert(f, f2);
    } else if (r.plugin === 'bassSwap') {
        // A's low end leaves and B's low end arrives at the swap point (main = where inside the length)
        const cut = -10 - amt * 34, sw = T0 + len * main, ramp = Math.min(8 * r.beat, Math.max(0.12, len * 0.4)), r0 = Math.max(T0, sw - ramp / 2); // gradual: up to two bars wide, centred on the swap (was a 0.12 s step)
        const la = keep(ctx.createBiquadFilter()); la.type = 'lowshelf'; la.frequency.value = BASS_SHELF_HZ; la.gain.setValueAtTime(0, 0); la.gain.setValueAtTime(0, r0); la.gain.linearRampToValueAtTime(cut, r0 + ramp);
        const lb = keep(ctx.createBiquadFilter()); lb.type = 'lowshelf'; lb.frequency.value = BASS_SHELF_HZ; lb.gain.setValueAtTime(0, 0); lb.gain.setValueAtTime(0, Math.max(0, T0 - ramp)); lb.gain.linearRampToValueAtTime(cut, T0); lb.gain.setValueAtTime(cut, r0); lb.gain.linearRampToValueAtTime(0, r0 + ramp);
        ports.a.insert(la, la); ports.b.insert(lb, lb);
    } else if (r.plugin === 'echoOut') {
        // outgoing deck feeds a beat-synced echo, the dry deck fades out, the repeats ring out after it
        const div = main < 0.34 ? 2 : main < 0.67 ? 1 : 0.5, time = clamp(div * r.beat, 0.05, 3.9);
        const d = keep(ctx.createDelay(4)); d.delayTime.value = loopDelay(ctx, time);
        const fb = keep(ctx.createGain()); const fbv = 0.35 + amt * 0.4; fb.gain.setValueAtTime(0, 0); fb.gain.setValueAtTime(fbv, T0);
        const tail = Math.min(12, 4 * time * 4); fb.gain.setValueAtTime(fbv, T1 + tail * 0.5); fb.gain.linearRampToValueAtTime(0, T1 + tail);
        const E0 = r.echoChecks ? Math.max(0, T0 - r.beat) : T0; // engage a beat early with the checks on
        const send = keep(ctx.createGain()); send.gain.setValueAtTime(0, 0); send.gain.setValueAtTime(0, E0); send.gain.linearRampToValueAtTime(0.9, E0 + Math.min(2 * r.beat, Math.max(0.05, len * 0.5))); send.gain.setValueAtTime(0.9, T1); send.gain.linearRampToValueAtTime(0, T1 + Math.min(2 * r.beat, 1));
        const wet = keep(ctx.createGain()); wet.gain.value = 0.55 + amt * 0.4;
        const lp = keep(ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 5200;
        if (r.echoChecks) { const hpf = keep(ctx.createBiquadFilter()); hpf.type = 'highpass'; hpf.frequency.value = 200; send.connect(hpf); hpf.connect(d); } else send.connect(d);
        d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet);
        if (pre) side.sendFrom(pre, send, wet); else side.send(send, wet);
        const dry = keep(ctx.createGain()); dry.gain.setValueAtTime(1, 0); dry.gain.setValueAtTime(1, T0);
        sweep(dry.gain, T0, len, r.curve, r.lengthBeats, (s) => 1 - s);
        side.insert(dry, dry);
    } else if (r.plugin === 'delayThrow') {
        // ONE hit (the first beat of the length) is sent into a long feedback echo; the echoes ring in the space after it and fade out by the end of the length.
        // The send window is short and clickless; the dry deck dips a little during it so the thrown hit stands out. High-pass and low-pass in the loop keep the repeats out of the low end.
        const time = clamp((main < 0.34 ? 1 : main < 0.67 ? 0.75 : 0.5) * r.beat, 0.05, 3.9), hit = Math.min(len, r.beat), fbv = 0.5 + amt * 0.3;
        const d = keep(ctx.createDelay(4)); d.delayTime.value = loopDelay(ctx, time);
        const hp = keep(ctx.createBiquadFilter()); hp.type = 'highpass'; hp.frequency.value = 220; const lp = keep(ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 4800;
        const fb = keep(ctx.createGain()); fb.gain.setValueAtTime(0, 0); fb.gain.setValueAtTime(fbv, Math.max(0, T0 - 0.01)); fb.gain.setValueAtTime(fbv, T0 + Math.max(0.05, len - 2 * r.beat)); fb.gain.linearRampToValueAtTime(0, T1 + 0.05);
        const send = keep(ctx.createGain()); send.gain.setValueAtTime(0, 0); send.gain.setValueAtTime(0, T0); send.gain.linearRampToValueAtTime(0.9, T0 + 0.004); send.gain.setValueAtTime(0.9, T0 + hit - 0.004); send.gain.linearRampToValueAtTime(0, T0 + hit);
        const wet = keep(ctx.createGain()); wet.gain.value = 0.6 + amt * 0.5;
        send.connect(d); d.connect(hp); hp.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet);
        if (pre) side.sendFrom(pre, send, wet); else side.send(send, wet);
        const dry = keep(ctx.createGain()); dry.gain.setValueAtTime(1, 0); dry.gain.setValueAtTime(1, T0); dry.gain.linearRampToValueAtTime(1 - amt * 0.5, T0 + 0.06); dry.gain.setValueAtTime(1 - amt * 0.5, T0 + hit); dry.gain.linearRampToValueAtTime(1, T0 + hit + 0.4);
        side.insert(dry, dry);
    } else if (r.plugin === 'freezeReverb') {
        // the last half beat before the start is captured into a reverb and then held: the reverb output feeds two long damped loops (loop gain just under 1) while the input is closed.
        // Gates ramp in a few ms (no clicks); the held pad rises, sits, and fades out over the last quarter of the length. The dry deck sinks while it is held.
        const size = 0.8 + main * 3.2, cap = Math.min(len * 0.5, r.beat * 0.5), conv = keep(ctx.createConvolver()); conv.buffer = makeIR(ctx, size);
        const inG = keep(ctx.createGain()); inG.gain.setValueAtTime(0, 0); inG.gain.setValueAtTime(0, Math.max(0, T0 - cap)); inG.gain.linearRampToValueAtTime(1, Math.max(0, T0 - cap) + 0.005); inG.gain.setValueAtTime(1, T0 - 0.005); inG.gain.linearRampToValueAtTime(0, T0);
        const mix = keep(ctx.createGain()); const loops: AudioNode[] = [];
        for (const dt of [0.173, 0.251]) { const dl = keep(ctx.createDelay(1)); dl.delayTime.value = loopDelay(ctx, dt); const dp = keep(ctx.createBiquadFilter()); dp.type = 'lowpass'; dp.frequency.value = 3800; const g = keep(ctx.createGain()); g.gain.value = 0.996; mix.connect(dl); dl.connect(dp); dp.connect(g); g.connect(dl); loops.push(dp); }
        const hold = keep(ctx.createGain()); hold.gain.setValueAtTime(0, 0); hold.gain.setValueAtTime(0, T0); hold.gain.linearRampToValueAtTime(0.5 + amt * 0.9, T0 + Math.min(0.15, len * 0.2)); hold.gain.setValueAtTime(0.5 + amt * 0.9, T0 + len * 0.75); hold.gain.linearRampToValueAtTime(0, T1);
        inG.connect(conv); conv.connect(mix); for (const l of loops) l.connect(hold); conv.connect(hold);
        if (pre) side.sendFrom(pre, inG, hold); else side.send(inG, hold);
        const dry = keep(ctx.createGain()); dry.gain.setValueAtTime(1, 0); dry.gain.setValueAtTime(1, T0);
        sweep(dry.gain, T0, Math.min(len, 1.5 * r.beat), r.curve, r.lengthBeats, (s) => 1 - amt * 0.85 * s);
        dry.gain.setValueAtTime(1 - amt * 0.85, T0 + len * 0.75); dry.gain.linearRampToValueAtTime(1, T1);
        side.insert(dry, dry);
    } else if (r.plugin === 'beatRepeat') {
        // capture the last slice before the start, then loop it (delay line with unity feedback) in place of the live deck
        const slice = clamp((main < 0.34 ? 0.5 : main < 0.67 ? 0.25 : 0.125) * r.beat, 0.03, 2);
        const inG = keep(ctx.createGain()); inG.gain.setValueAtTime(0, 0); inG.gain.setValueAtTime(1, Math.max(0, T0 - slice)); inG.gain.setValueAtTime(0, T0);
        const d = keep(ctx.createDelay(2.5)); d.delayTime.value = loopDelay(ctx, slice);
        const fb = keep(ctx.createGain()); fb.gain.setValueAtTime(0, 0); fb.gain.setValueAtTime(0, T0 - 0.002); fb.gain.setValueAtTime(1, T0); fb.gain.setValueAtTime(1, T1 - 0.01); fb.gain.setValueAtTime(0, T1);
        const wet = keep(ctx.createGain()); wet.gain.setValueAtTime(0, 0); wet.gain.setValueAtTime(0, T0); wet.gain.linearRampToValueAtTime(0.5 + amt * 0.5, T0 + 0.08); wet.gain.setValueAtTime(0.5 + amt * 0.5, T1 - 0.004); wet.gain.linearRampToValueAtTime(0, T1 + 0.35);
        inG.connect(d); d.connect(fb); fb.connect(d); d.connect(wet);
        side.send(inG, wet);
        const dry = keep(ctx.createGain()); dry.gain.setValueAtTime(1, 0); dry.gain.setValueAtTime(1, T0 - 0.002); dry.gain.linearRampToValueAtTime(1 - amt, T0 + 0.08); dry.gain.setValueAtTime(1 - amt, T1 - 0.004); dry.gain.linearRampToValueAtTime(1, T1 + 0.35);
        side.insert(dry, dry);
    } else if (r.plugin === 'reverbWash') {
        // outgoing deck washes into a generated reverb; the dry deck sinks as the wash rises
        const size = 0.6 + main * 3.4, conv = keep(ctx.createConvolver()); conv.buffer = makeIR(ctx, size);
        const send = keep(ctx.createGain()); send.gain.setValueAtTime(0, 0); send.gain.setValueAtTime(1, T0); send.gain.setValueAtTime(1, T1); send.gain.linearRampToValueAtTime(0, T1 + 0.05);
        const wet = keep(ctx.createGain()); const wv = 1.5 + amt * 3;
        wet.gain.setValueAtTime(0, 0); wet.gain.setValueAtTime(0, T0); sweep(wet.gain, T0, len, r.curve, r.lengthBeats, (s) => wv * s);
        wet.gain.setValueAtTime(wv, T1); wet.gain.linearRampToValueAtTime(0, T1 + size + 0.5);
        send.connect(conv); conv.connect(wet);
        if (pre) side.sendFrom(pre, send, wet); else side.send(send, wet);
        const dry = keep(ctx.createGain()); dry.gain.setValueAtTime(1, 0); dry.gain.setValueAtTime(1, T0);
        sweep(dry.gain, T0, len, r.curve, r.lengthBeats, (s) => 1 - amt * 0.85 * s);
        side.insert(dry, dry);
    } else if (r.plugin === 'vocalOut') {
        // Vocal Out: take the centre-panned mid-range out of the deck. out = in - depth * (M - M_outside_band), M = (L + R) / 2, where M_outside_band = lowpass(M) + highpass(M) (Linkwitz-Riley 4th order,
        // so the two add up to an allpass: the kick/bass below the band and the hats above it keep their level). Inside the band only the side signal is left. A wide stereo part (pads) stays,
        // a mono track loses its whole mid-range (see vocalout.ts). No model, no latency beyond the filters.
        const lo = 320 - 140 * main, hi = 3400 + 2800 * main, fade = Math.min(12 * r.beat, len * 0.5);
        const inp = keep(ctx.createGain()), out = keep(ctx.createGain()); inp.connect(out);
        const mono = keep(ctx.createGain()); mono.channelCount = 1; mono.channelCountMode = 'explicit'; mono.channelInterpretation = 'speakers'; inp.connect(mono);
        // the null depth goes as 1 - gain, so a linear gain ramp drops the vocal slowly then falls off a cliff near the end. Ease it so the level falls evenly in dB (to about -45 dB), then settles on the full null.
        const NZ = 45, nz = (u: number) => (1 - Math.pow(10, -NZ * u / 20)) / (1 - Math.pow(10, -NZ / 20));
        const lane = (sign: number) => { const g = keep(ctx.createGain()), N = 48; g.gain.setValueAtTime(0, 0); g.gain.setValueAtTime(0, T0); for (let i = 1; i <= N; i++) g.gain.linearRampToValueAtTime(sign * amt * nz(i / N), T0 + fade * i / N); g.gain.setValueAtTime(sign * amt, T1); for (let i = 1; i <= N; i++) g.gain.linearRampToValueAtTime(sign * amt * nz(1 - i / N), T1 + fade * i / N); g.connect(out); return g; };
        const chain = (type: 'lowpass' | 'highpass', hz: number, into: AudioNode) => { let last: AudioNode = mono; for (let i = 0; i < 2; i++) { const f = keep(ctx.createBiquadFilter()); f.type = type; f.frequency.value = hz; f.Q.value = -3.0103; last.connect(f); last = f; } last.connect(into); };
        mono.connect(lane(-1)); chain('lowpass', lo, lane(1)); chain('highpass', hi, lane(1));
        side.insert(inp, out);
    } else if (r.plugin === 'vocalDip') {
        // Vocal Dip: the gentle option. A broad peaking cut centred near 2 kHz (about 1 to 4 kHz) on the outgoing deck, 2 to 8 dB at main 0 to 100. Drums, bass and highs stay; the voice just sits back.
        const f = keep(ctx.createBiquadFilter()); f.type = 'peaking'; f.frequency.value = 2000; f.Q.value = 0.5; const db = -(2 + 6 * main) * amt, fade = Math.min(8 * r.beat, len * 0.4);
        f.gain.setValueAtTime(0, 0); f.gain.setValueAtTime(0, T0); f.gain.linearRampToValueAtTime(db, T0 + fade); f.gain.setValueAtTime(db, T1); f.gain.linearRampToValueAtTime(0, T1 + fade);
        side.insert(f, f);
    } else if (r.plugin === 'tapeStop') {
        // a delay whose time grows makes the pitch fall: 1 - k*u over the stop time, then silence
        const stopT = 0.2 + main * 1.8, k = clamp(amt, 0.2, 1);
        const d = keep(ctx.createDelay(2)); d.delayTime.setValueAtTime(0, 0); d.delayTime.setValueAtTime(0, T0);
        const N = 64; for (let i = 1; i <= N; i++) { const u = i / N; d.delayTime.linearRampToValueAtTime(stopT * k * u * u / 2, T0 + stopT * u); }
        const g = keep(ctx.createGain()); g.gain.setValueAtTime(1, 0); g.gain.setValueAtTime(1, T0 + stopT * 0.8);
        if (k > 0.9) { g.gain.linearRampToValueAtTime(0, T0 + stopT); }
        d.connect(g); side.insert(d, g);
        void PLUGIN_DEFS;
    }
    const end = T1 + 16;
    void end;
    return { stop: () => { for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } } for (const s of srcs) { try { s.stop(); } catch { /* gone */ } } } };
}

/** Studio / export: render every audible, switched-on plugin of a transition. Positions are master beats from the blend start. */
export function buildPluginBus(ctx: BaseAudioContext, plugins: PluginInstance[] | undefined, wallStartT: number, beat: number, ports: PluginPorts, echoChecks = false): PluginHandle {
    const hs: PluginHandle[] = [];
    for (const p of plugins || []) {
        if (!p || !p.on || !PLUGIN_DEFS[p.plugin] || !PLUGIN_DEFS[p.plugin].audio) continue;
        hs.push(runPlugin(ctx, ports, { target: p.target, plugin: p.plugin, startT: wallStartT + (p.target === 'B' ? Math.max(0, p.startBeat) : p.startBeat) * beat, /* entry effects of the incoming track never start before the blend start (the phrase boundary of the outgoing track) */ lengthBeats: p.lengthBeats, amount: p.amount, main: p.main, curve: p.curve, beat, mode: p.mode, echoChecks }));
    }
    return { stop: () => hs.forEach((h) => h.stop()) };
}
