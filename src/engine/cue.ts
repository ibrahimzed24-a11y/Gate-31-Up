// Headphone cue (PFL). The main mix goes to the normal output. The cue bus goes to a second output device:
// it is rendered into a MediaStream and played by a hidden <audio> element whose output device is chosen with setSinkId.
// Needs a browser with HTMLMediaElement.setSinkId (Chrome, Edge, Electron). Not available in Safari or Firefox.
// Until a headphone device is chosen the cue bus is muted and never plays on the speakers.
import type { Engine } from './engine';

export const cueSupported = (): boolean => typeof window !== 'undefined' && typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

export class CueBus {
    /** per deck: pre-fader, post-EQ/effects tap */ sends: GainNode[] = [];
    bus: GainNode; mixM: GainNode; out: GainNode; dest: MediaStreamAudioDestinationNode; audio: HTMLAudioElement;
    /** analyser on the cue output (for tests and a future meter) */ meter: AnalyserNode;
    cueOn: [boolean, boolean] = [false, false]; mix = 0; volume = 0.7; deviceId = ''; deviceLabel = ''; error = '';
    constructor(private e: Engine) {
        const c = e.ctx; this.bus = c.createGain(); this.mixM = c.createGain(); this.out = c.createGain(); this.dest = c.createMediaStreamDestination();
        this.meter = c.createAnalyser(); this.meter.fftSize = 2048;
        for (let i = 0; i < 2; i++) { const s = c.createGain(); s.gain.value = 0; const d = e.decks[i]; d.plOut.connect(s); s.connect(this.bus); this.sends.push(s); }
        e.post.connect(this.mixM); this.mixM.connect(this.bus); this.bus.connect(this.out); this.out.connect(this.meter); this.out.connect(this.dest);
        this.audio = new Audio(); this.audio.srcObject = this.dest.stream; this.audio.setAttribute('playsinline', '');
        try { const s = JSON.parse(localStorage.getItem('gate31.cue') || '{}'); if (typeof s.mix === 'number') this.mix = s.mix; if (typeof s.volume === 'number') this.volume = s.volume; } catch { /* blocked */ }
        this.apply();
    }
    private save() { try { localStorage.setItem('gate31.cue', JSON.stringify({ mix: this.mix, volume: this.volume, deviceId: this.deviceId, deviceLabel: this.deviceLabel })); } catch { /* blocked */ } }
    private apply() {
        const t = this.e.ctx.currentTime, live = this.deviceId !== '';
        this.sends.forEach((s, i) => s.gain.setTargetAtTime(this.cueOn[i] ? 1 : 0, t, 0.01));
        this.mixM.gain.setTargetAtTime(this.mix, t, 0.01); // 0 = cue only, 1 = cue + full main mix
        this.out.gain.setTargetAtTime(live ? this.volume : 0, t, 0.01);
    }
    setCue(i: 0 | 1, on: boolean) { this.cueOn[i] = on; this.apply(); }
    setMix(v: number) { this.mix = Math.max(0, Math.min(1, v)); this.apply(); this.save(); }
    setVolume(v: number) { this.volume = Math.max(0, Math.min(1, v)); this.apply(); this.save(); }
    /** true when the main context drives a 4+ channel device (a DJ controller): main on outputs 1-2, cue on outputs 3-4 */
    multi = false; private merger: ChannelMergerNode | null = null; private spM: ChannelSplitterNode | null = null; private spC: ChannelSplitterNode | null = null;
    /** how many channels does this output have? (a throwaway context on that device, so the live sound is not disturbed) */
    static async channelsOf(id: string): Promise<number> {
        try { const C = window.AudioContext as unknown as new (o: object) => AudioContext; const t = new C({ sinkId: id }); const n = t.destination.maxChannelCount; await t.close(); return n; } catch { return 2; }
    }
    private plain(err: unknown): string {
        const n = (err as { name?: string })?.name;
        if (n === 'NotAllowedError' || n === 'SecurityError') return 'The browser did not allow that output. Press Choose output again and allow it.';
        if (n === 'NotFoundError' || n === 'AbortError' || n === 'OverconstrainedError') return 'That output is not available. Is it plugged in and switched on?';
        return 'Could not use that output. Check that it is plugged in, then try again.';
    }
    private toStereoMain() {
        const e = this.e, c = e.ctx;
        if (this.merger) { try { e.analyser.disconnect(); this.out.disconnect(this.spC!); } catch { /* */ } this.merger.disconnect(); this.merger = this.spM = this.spC = null; e.analyser.connect(c.destination); this.out.connect(this.meter); this.out.connect(this.dest); }
        this.multi = false;
    }
    private toMulti() {
        const e = this.e, c = e.ctx; if (this.merger) return;
        c.destination.channelCount = Math.min(4, c.destination.maxChannelCount); c.destination.channelCountMode = 'explicit'; c.destination.channelInterpretation = 'discrete';
        const m = c.createChannelMerger(4), sm = c.createChannelSplitter(2), sc = c.createChannelSplitter(2);
        e.analyser.disconnect(); e.analyser.connect(sm); sm.connect(m, 0, 0); sm.connect(m, 1, 1); this.out.connect(sc); sc.connect(m, 0, 2); sc.connect(m, 1, 3); m.connect(c.destination);
        this.merger = m; this.spM = sm; this.spC = sc; this.multi = true; this.audio.pause();
    }
    /** route the cue bus to this output device. Returns '' or the reason it failed (plain words). A controller with 4+ outputs carries main on 1-2 and cue on 3-4 (the DDJ-REV1 case); other devices get the cue through a second player. */
    async setDevice(id: string, label = ''): Promise<string> {
        if (!cueSupported()) return 'This browser cannot choose an audio output. Use Chrome or Edge.';
        const ctx = this.e.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void>; sinkId?: string };
        try {
            const ch = typeof ctx.setSinkId === 'function' ? await CueBus.channelsOf(id) : 2;
            if (ch >= 4) { await ctx.setSinkId!(id); this.toMulti(); }
            else {
                if (this.multi) { this.toStereoMain(); await ctx.setSinkId?.(''); }
                await (this.audio as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(id); await this.audio.play();
            }
        } catch (err) { this.error = String((err as Error)?.message || err); return this.plain(err); }
        this.deviceId = id; this.deviceLabel = label || id; this.error = ''; this.apply(); this.save(); return '';
    }
    /** called when the chosen output disappears, so the panel can say so in the same words */
    onDeviceLost: ((msg: string) => void) | null = null;
    /** called when the device that disappeared is plugged back in and the cue is routed to it again */
    onDeviceBack: ((msg: string) => void) | null = null;
    private watching = false;
    /** the browser tells us when an output is plugged in or pulled out; the cue must never fall back to the speakers */
    watchDevices() {
        if (this.watching || typeof navigator === 'undefined' || !navigator.mediaDevices?.addEventListener) return;
        this.watching = true;
        navigator.mediaDevices.addEventListener('devicechange', () => { void this.onDeviceChange(); });
    }
    /** the device that disappeared, kept so it can be routed again when it comes back */
    lostId = ''; lostLabel = '';
    /** an unplugged cue device is muted and reported, never silently left playing somewhere else;
     *  when the same device comes back the cue returns to it without the DJ choosing an output again */
    async onDeviceChange(): Promise<string> {
        if (!this.deviceId && !this.lostId) return ''; // nothing chosen and nothing to route back
        const outs = await CueBus.outputs();
        if (!this.deviceId && this.lostId && outs.some((d) => d.deviceId === this.lostId)) {
            this.deviceId = this.lostId; this.deviceLabel = this.lostLabel; this.lostId = ''; this.lostLabel = '';
            this.error = ''; this.apply(); this.save();
            const back = `Your cue output (${this.deviceLabel || 'it'}) is back, and the cue is routed to it again.`;
            this.onDeviceBack?.(back);
            return back;
        }
        if (!this.deviceId) return '';
        if (outs.some((d) => d.deviceId === this.deviceId)) return '';
        const lost = this.deviceLabel || 'your cue output';
        this.lostId = this.deviceId; this.lostLabel = this.deviceLabel;
        this.deviceId = ''; this.deviceLabel = ''; this.apply(); // muted: apply() only opens the cue when a device is set
        this.error = `Your cue output (${lost}) was disconnected. The cue is muted until you choose an output again.`;
        this.onDeviceLost?.(this.error);
        return this.error;
    }
    /** browser output picker (Chrome 110+), else null so the caller falls back to enumerateDevices */
    static async pick(): Promise<{ deviceId: string; label: string } | null> {
        const md = navigator.mediaDevices as MediaDevices & { selectAudioOutput?: () => Promise<MediaDeviceInfo> };
        if (!md?.selectAudioOutput) return null; const d = await md.selectAudioOutput(); return { deviceId: d.deviceId, label: d.label };
    }
    static async outputs(): Promise<{ deviceId: string; label: string }[]> {
        try { const all = await navigator.mediaDevices.enumerateDevices(); return all.filter((d) => d.kind === 'audiooutput').map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Output ${i + 1}` })); } catch { return []; }
    }
    /** the headphone device is remembered, but the browser may need a click to use it again */
    savedDevice(): { deviceId: string; label: string } | null { try { const s = JSON.parse(localStorage.getItem('gate31.cue') || '{}'); return s.deviceId ? { deviceId: s.deviceId, label: s.deviceLabel || '' } : null; } catch { return null; } }
}
const buses = new WeakMap<Engine, CueBus>();
export function getCue(e: Engine): CueBus { let b = buses.get(e); if (!b) { b = new CueBus(e); buses.set(e, b); (e as unknown as { cue: CueBus }).cue = b; } return b; }
