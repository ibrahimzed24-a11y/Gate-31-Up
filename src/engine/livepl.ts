// Live firing of transition plugins: the same runPlugin code as Studio and export, spliced into the real Live decks.
// Each deck has an insert point (plIn -> plOut, between its effects and the channel fader). The first fire gives it a bypass path
// and a plugin path; the plugin path is crossfaded in a few ms before the plugin starts and out again when it is done, so
// there are no clicks from inserting filters mid-signal. Echo and reverb tails go straight to the master, so they ring out
// even though the deck fades.
import type { Deck, Engine } from './engine';
import { runPlugin, calibrateLoop, loopCalibrated, type PluginHandle, type TapLike } from './pluginbus';
import type { PluginFire } from './plugins';

const XF = 0.02; // bypass <-> plugin path crossfade, seconds
export class LiveTap implements TapLike {
    private bypass: GainNode; private fxOut: GainNode; private tail: AudioNode; private edges: [AudioNode, AudioNode][] = []; private fresh = true;
    readonly sendBus: GainNode;
    constructor(public readonly context: BaseAudioContext, private deck: Deck, master: AudioNode) {
        const c = context; this.bypass = c.createGain(); this.fxOut = c.createGain(); this.fxOut.gain.value = 0; this.sendBus = c.createGain(); this.sendBus.connect(master);
        deck.plIn.disconnect(deck.plOut); deck.plIn.connect(this.bypass); this.bypass.connect(deck.plOut); this.fxOut.connect(deck.plOut);
        this.tail = deck.plIn; deck.plIn.connect(this.fxOut); this.edges.push([deck.plIn, this.fxOut]);
    }
    private link(a: AudioNode, b: AudioNode) { a.connect(b); this.edges.push([a, b]); }
    insert(input: AudioNode, output: AudioNode) { try { this.tail.disconnect(this.fxOut); } catch { /* */ } this.link(this.tail, input); this.link(output, this.fxOut); this.tail = output; this.fresh = false; }
    send(input: AudioNode, output: AudioNode) { this.link(this.tail, input); this.link(output, this.sendBus); }
    sendFrom(src: AudioNode, input: AudioNode, output: AudioNode) { this.link(src, input); this.link(output, this.sendBus); }
    /** crossfade to the plugin path starting at time t */
    engage(t: number) { this.bypass.gain.setValueAtTime(1, t); this.bypass.gain.linearRampToValueAtTime(0, t + XF); this.fxOut.gain.setValueAtTime(0, t); this.fxOut.gain.linearRampToValueAtTime(1, t + XF); }
    /** crossfade back to the bypass at time t, then drop the plugin path at t + XF + 10 ms. Returns when it will be gone. */
    release(t: number) {
        this.bypass.gain.cancelScheduledValues(t); this.fxOut.gain.cancelScheduledValues(t);
        this.bypass.gain.setValueAtTime(this.bypass.gain.value, t); this.bypass.gain.linearRampToValueAtTime(1, t + XF); this.fxOut.gain.setValueAtTime(this.fxOut.gain.value, t); this.fxOut.gain.linearRampToValueAtTime(0, t + XF);
        return t + XF + 0.01;
    }
    /** remove every plugin edge (call after release has finished) */
    reset() {
        for (const [a, b] of this.edges) { try { a.disconnect(b); } catch { /* already gone */ } }
        this.edges = []; this.tail = this.deck.plIn; this.deck.plIn.connect(this.fxOut); this.edges.push([this.deck.plIn, this.fxOut]); this.fresh = true;
    }
    get untouched() { return this.fresh; }
}

interface Active { id: string; plugin: PluginFire['plugin']; handle: PluginHandle; from: 0 | 1; endT: number; leaves: boolean; startT: number; stopped: boolean }
const TAIL: Record<string, number> = { delayThrow: 6, freezeReverb: 1.5, echoOut: 6, reverbWash: 4.5, tapeStop: 0.3, filterSweep: 0.1, bassSwap: 0.1, beatRepeat: 0.1, vocalOut: 0.5, vocalDip: 0.5 };

/** does the plugin take the deck out of the mix for good? Only when the armed transition fires it (the other deck takes over). A plugin the DJ fires by hand is an effect: the deck is released again after it ends. Beat Repeat never leaves. */
export const pluginLeaves = (plugin: string, fromRunner: 0 | 1 | null): boolean => plugin !== 'beatRepeat' && fromRunner !== null;

export class LivePlugins {
    private taps: [LiveTap, LiveTap] | null = null; private active: Active[] = []; private iv: ReturnType<typeof setInterval> | null = null;
    constructor(private e: Engine) {}
    private tap() { return (this.taps ||= [new LiveTap(this.e.ctx, this.e.decks[0], this.e.master), new LiveTap(this.e.ctx, this.e.decks[1], this.e.master)]); }
    /** the deck that is playing out (the one being mixed away from): the armed/running transition's, else the louder playing deck */
    outgoing(fromRunner: 0 | 1 | null): 0 | 1 | null {
        if (fromRunner !== null) return fromRunner;
        const [A, B] = this.e.decks, pa = A.playing, pb = B.playing;
        if (pa && !pb) return 0; if (pb && !pa) return 1; if (!pa && !pb) return null;
        const g = (d: Deck) => d.xfade.gain.value * d.vol.gain.value; return g(A) >= g(B) ? 0 : 1;
    }
    /** fire now, on the next beat of the outgoing deck (Beat Repeat needs one slice of lead to capture). Returns an error text, or {endsInSec}. */
    fire(f: PluginFire, fromRunner: 0 | 1 | null): { error: string } | { endsInSec: number; startsInSec: number } {
        const e = this.e; if (!e.ready) return { error: 'Start the audio first (press play on a deck).' };
        if (!loopCalibrated(e.ctx.sampleRate)) { void calibrateLoop(e.ctx.sampleRate); return { error: 'Measuring audio timing, press again in a moment.' }; }
        const o = this.outgoing(fromRunner); if (o === null) return { error: 'Play a deck first: plugins act on the deck that is playing.' };
        const A = e.decks[o], B = e.decks[1 - o], ctx = e.ctx;
        if (!A.meta || !A.meta.bpm) return { error: 'The playing deck has no tempo yet, so a beat-synced plugin cannot start.' };
        const beat = 60 / (A.meta.bpm * A.rate), srcBeat = 60 / A.meta.bpm, now = ctx.currentTime;
        const slice = f.plugin === 'beatRepeat' ? (f.main < 34 ? 0.5 : f.main < 67 ? 0.25 : 0.125) * beat : 0;
        const lead = Math.max(0.12, slice + 0.03);
        const pos = A.pos(), k = Math.ceil((pos - A.meta.firstBeat) / srcBeat + (lead * A.rate) / srcBeat);
        const startT = now + (A.meta.firstBeat + k * srcBeat - pos) / A.rate;
        const taps = this.tap(), ta = taps[o], tb = taps[1 - o];
        const handle = runPlugin(ctx, { a: ta, b: tb, aPre: A.plIn, bPre: B.plIn }, { target: f.target, mode: f.mode, plugin: f.plugin, startT, lengthBeats: f.lengthBeats, amount: f.amount, main: f.main, curve: f.curve, beat });
        ta.engage(now + 0.04); tb.engage(now + 0.04);
        const onB = f.target === 'B', leaves = !onB && pluginLeaves(f.plugin, fromRunner), tgt: 0 | 1 = onB ? (o === 0 ? 1 : 0) : o; // an effect on the incoming deck never takes that deck out of the mix
        const endT = startT + f.lengthBeats * beat + (TAIL[f.plugin] ?? 0.1) + (leaves ? 0 : beat); // a hand-fired effect lets go one beat after its length
        this.active.push({ id: f.instanceId, plugin: f.plugin, handle, from: tgt, endT, leaves, startT, stopped: false });
        if (f.plugin === 'tapeStop' && f.amount > 90 && !onB) { const stopT = 0.2 + (f.main / 100) * 1.8; setTimeout(() => { if (A.playing) A.pause(); }, Math.max(0, (startT + stopT - now) * 1000)); } // the deck really stops when the tape does
        this.watch();
        return { startsInSec: startT - now, endsInSec: endT - now };
    }
    /** run a plugin on the outgoing deck at an exact time (not beat-quantised): used for the automatic Vocal Out of an armed transition */
    schedule(from: 0 | 1, plugin: PluginFire['plugin'], startT: number, lengthBeats: number, beat: number, amount = 100, main = 50) {
        const e = this.e, ctx = e.ctx, A = e.decks[from], B = e.decks[1 - from], now = ctx.currentTime, taps = this.tap(), ta = taps[from], tb = taps[1 - from];
        const handle = runPlugin(ctx, { a: ta, b: tb, aPre: A.plIn, bPre: B.plIn }, { target: 'A', plugin, startT, lengthBeats, amount, main, curve: 'lin', beat });
        ta.engage(now + 0.04); tb.engage(now + 0.04);
        this.active.push({ id: 'auto-' + plugin, plugin, handle, from, endT: startT + lengthBeats * beat + (TAIL[plugin] ?? 0.1) + beat, leaves: false, startT, stopped: false });
        this.watch();
    }
    private watch() { if (!this.iv) this.iv = setInterval(() => this.sweep(), 40); }
    /** when every plugin is over and (for ones that leave the deck) the deck has stopped, take the plugins out. Their end state (closed filter, faded deck) holds until then. */
    private sweep() {
        const e = this.e, t = e.ctx.currentTime;
        if (!this.active.length) { if (this.iv) clearInterval(this.iv); this.iv = null; return; }
        // a deck that left through a plugin comes back clean when it is played again
        for (const a of this.active) { const d = e.decks[a.from]; if (a.leaves && t > a.startT) { if (!d.playing) a.stopped = true; else if (a.stopped) { this.removeAll(false); return; } } }
        const done = this.active.every((a) => t > a.endT && (!a.leaves || !e.decks[a.from].playing || e.decks[a.from].braking));
        if (done) this.removeAll(false);
    }
    private removeAll(fast: boolean) {
        const taps = this.taps; if (!taps) return; const ctx = this.e.ctx, t = ctx.currentTime, hs = this.active.map((a) => a.handle); this.active = [];
        if (this.iv) { clearInterval(this.iv); this.iv = null; }
        // crossfade the decks back to the bypass first; tails go quiet in the same short ramp, then everything is disconnected
        const gone = Math.max(taps[0].release(t + 0.005), taps[1].release(t + 0.005));
        for (const tp of taps) { tp.sendBus.gain.cancelScheduledValues(t); tp.sendBus.gain.setValueAtTime(tp.sendBus.gain.value, t); tp.sendBus.gain.linearRampToValueAtTime(fast ? 0 : tp.sendBus.gain.value, t + XF); }
        setTimeout(() => { taps[0].reset(); taps[1].reset(); hs.forEach((h) => h.stop()); const n = ctx.currentTime; for (const tp of taps) { tp.sendBus.gain.cancelScheduledValues(n); tp.sendBus.gain.setValueAtTime(1, n + 0.005); } }, Math.max(30, (gone - t) * 1000 + 10));
    }
    /** KILL ALL FX: every plugin off now, with a 20 ms fade (no click) */
    killAll() { this.removeAll(true); }
    get running() { return this.active.length; }
}
