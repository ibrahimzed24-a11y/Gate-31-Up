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
        for (let i = 0; i < 2; i++) { const s = c.createGain(); s.gain.value = 0; const d = e.decks[i]; d.dry.connect(s); d.wet.connect(s); s.connect(this.bus); this.sends.push(s); }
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
    /** route the cue bus to this output device. Returns '' or the reason it failed. */
    async setDevice(id: string, label = ''): Promise<string> {
        if (!cueSupported()) return 'This browser cannot choose an audio output (use Chrome or Edge).';
        try { await (this.audio as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(id); await this.audio.play(); }
        catch (err) { this.error = String((err as Error)?.message || err); return 'Could not use that output: ' + this.error; }
        this.deviceId = id; this.deviceLabel = label || id; this.error = ''; this.apply(); this.save(); return '';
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
