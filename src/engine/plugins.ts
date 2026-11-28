// Transition plugin DATA MODEL (UI side). Pure JSON, no audio code: the engine reads PluginInstance[] from
// TransitionSpec.plugins and renders it (preview and export must use the same path, like fx.ts).
// Positions are in MASTER BEATS from the start of the transition, so they follow the beat grid and survive tempo changes.

export type PluginFamily = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export const FAMILIES: Record<PluginFamily, string> = {
    A: 'EQ & FILTER', B: 'TIME & RHYTHM', C: 'SPACE & ATMOSPHERE', D: 'BUILD-UP & ENERGY', E: 'CREATIVE & EXPERIMENTAL', F: 'INTELLIGENT',
};
export type PluginId = 'filterSweep' | 'bassSwap' | 'echoOut' | 'beatRepeat' | 'reverbWash' | 'tapeStop' | 'delayThrow' | 'freezeReverb' | 'vocalOut' | 'vocalDip';
/** the deck an effect acts on: A = the outgoing track, B = the incoming track. (Master-bus effects are not routed yet.) */
export type PluginTarget = 'A' | 'B';
export type PluginCurve = 'lin' | 'ease' | 'step' | 'draw';

export interface PluginInstance {
    id: string;
    plugin: PluginId;
    on: boolean;
    /** master beats after the transition start (0 = at the start) */
    startBeat: number;
    lengthBeats: number;
    /** overall effect amount 0..100 */
    amount: number;
    /** the plugin's main parameter 0..100 (see PLUGIN_DEFS[..].main) */
    main: number;
    /** 'beat' = start and length snap to whole beats; 'free' = any position */
    sync: 'beat' | 'free';
    curve: PluginCurve;
    /** which deck it acts on; missing = A (how every plugin behaved before targets existed) */
    target?: PluginTarget;
    /** 'auto' fires when the transition reaches startBeat; 'manual' waits for the DJ's button on the Live strip */
    trigger: 'auto' | 'manual';
    /** Filter Sweep only: 'lp' closes the highs (default), 'hp' thins the lows (guide 4.2, 20 Hz up to 150-500 Hz) */
    mode?: 'lp' | 'hp';
}

export interface PluginDef {
    label: string; family: PluginFamily; blurb: string; color: string;
    /** label and display format of the main parameter */
    main: { label: string; fmt: (v: number, amount?: number) => string };
    defaultLength: number; defaultMain: number; defaultAmount: number;
    /** flip to true when buildPluginBus renders this plugin; until then the UI marks it "UI only, not yet audible" */
    audio: boolean;
    /** the legacy FxSlot type that does a similar job; if that slot is on too, the UI warns that both will sound */
    legacyFx?: 'filter' | 'delay' | 'reverb';
    /** the guide's quick reference (Start / Duration / End): where it starts, the usual length range in beats, where it ends */
    guide?: { start: string; end: string; minBeats: number; maxBeats: number };
}
/** where the Filter Sweep really ends: the CUTOFF knob is the target at full amount, less amount stops short of it (main, amount 0..1) */
export const filterEndHz = (main: number, amt: number) => { const end = 200 * Math.pow(100, main); return Math.max(60, 20000 * Math.pow(end / 20000, 0.35 + amt * 0.65)); };
const pct = (v: number) => Math.round(v) + '%';
export const PLUGIN_DEFS: Record<PluginId, PluginDef> = {
    filterSweep: { label: 'Filter Sweep', family: 'A', blurb: 'LP/HP sweep on the outgoing deck', color: '#19A9DC', main: { label: 'CUTOFF', fmt: (v, a = 100) => (filterEndHz(v / 100, a / 100) / 1000).toFixed(1) + ' kHz' }, defaultLength: 16, defaultMain: 60, defaultAmount: 70, audio: true, legacyFx: 'filter', guide: { start: 'Phrase boundary, in the last 8 or 16 bars of A', end: 'End of the phrase', minBeats: 8, maxBeats: 64 } },
    bassSwap: { label: 'Bass Swap', family: 'A', blurb: 'Kick and bass hand over', color: '#7c5cd6', main: { label: 'SWAP POINT', fmt: pct }, defaultLength: 8, defaultMain: 50, defaultAmount: 100, audio: true, guide: { start: 'On a downbeat, after B has been in for 4 to 8 bars', end: 'When the low end has settled', minBeats: 4, maxBeats: 16 } },
    echoOut: { label: 'Echo Out', family: 'B', blurb: 'Tail repeats, deck leaves', color: '#e8745f', main: { label: 'DIVISION', fmt: (v) => (v < 34 ? '1/2' : v < 67 ? '1/4' : '1/8') }, defaultLength: 8, defaultMain: 50, defaultAmount: 60, audio: true, legacyFx: 'delay', guide: { start: 'Last beat or last bar of the phrase', end: 'When the echo has died away', minBeats: 4, maxBeats: 16 } },
    beatRepeat: { label: 'Beat Repeat', family: 'B', blurb: 'Loops a slice', color: '#2fae7b', main: { label: 'SLICE', fmt: (v) => (v < 34 ? '1/2 beat' : v < 67 ? '1/4 beat' : '1/8 beat') }, defaultLength: 2, defaultMain: 50, defaultAmount: 100, audio: true, guide: { start: 'Last 1 to 4 bars', end: 'On the downbeat', minBeats: 1, maxBeats: 16 } },
    reverbWash: { label: 'Reverb Wash', family: 'C', blurb: 'Washes the outgoing deck', color: '#d9a21b', main: { label: 'SIZE', fmt: pct }, defaultLength: 8, defaultMain: 65, defaultAmount: 55, audio: true, legacyFx: 'reverb', guide: { start: 'Last note of the phrase', end: 'When the tail has ended', minBeats: 8, maxBeats: 32 } },
    delayThrow: { label: 'Delay Throw', family: 'B', blurb: 'One hit thrown into a long echo', color: '#e0833c', main: { label: 'TIME', fmt: (v) => (v < 34 ? '1 beat' : v < 67 ? '3/4 beat' : '1/2 beat') }, defaultLength: 4, defaultMain: 50, defaultAmount: 70, audio: true },
    freezeReverb: { label: 'Freeze Reverb', family: 'C', blurb: 'Holds the last sound as a pad', color: '#5aa6c9', main: { label: 'SIZE', fmt: pct }, defaultLength: 8, defaultMain: 60, defaultAmount: 70, audio: true },
    vocalOut: { label: 'Vocal Out', family: 'A', blurb: 'Takes the centred vocal out of the outgoing deck', color: '#c75a8a', main: { label: 'RANGE', fmt: (v) => Math.round(320 - 140 * v / 100) + ' Hz to ' + (3.4 + 2.8 * v / 100).toFixed(1) + ' kHz' }, defaultLength: 8, defaultMain: 50, defaultAmount: 100, audio: true },
    vocalDip: { label: 'Vocal Dip', family: 'A', blurb: 'Eases the mids of the outgoing deck (1 to 4 kHz) down a few dB', color: '#c75a8a', main: { label: 'DEPTH', fmt: (v) => '-' + (2 + 6 * v / 100).toFixed(1) + ' dB' }, defaultLength: 8, defaultMain: 50, defaultAmount: 100, audio: true },
    tapeStop: { label: 'Tape Stop', family: 'E', blurb: 'Slows to a halt', color: '#c2548a', main: { label: 'STOP TIME', fmt: (v) => (0.2 + v / 100 * 1.8).toFixed(1) + ' s' }, defaultLength: 1, defaultMain: 40, defaultAmount: 100, audio: true, guide: { start: 'Last beat or last bar', end: 'At silence', minBeats: 1, maxBeats: 8 } },
};
export const PLUGIN_ORDER: PluginId[] = ['filterSweep', 'bassSwap', 'echoOut', 'delayThrow', 'beatRepeat', 'reverbWash', 'freezeReverb', 'vocalOut', 'tapeStop'];

/** the deck each effect usually goes on (guide "per deck"): exits and tails on A, entries and builds on B. Bass Swap works on both decks, so it has no switch. */
export const DEFAULT_TARGET: Partial<Record<PluginId, PluginTarget>> = { filterSweep: 'A', echoOut: 'A', reverbWash: 'A', tapeStop: 'A', beatRepeat: 'A', delayThrow: 'A', freezeReverb: 'A', vocalOut: 'A', vocalDip: 'A' };
export const usesDeckSwitch = (id: PluginId) => id !== 'bassSwap';
let puid = 0;
export function newPlugin(plugin: PluginId, startBeat = 0, lengthBeats?: number): PluginInstance {
    const d = PLUGIN_DEFS[plugin];
    return { id: 'pl' + Date.now().toString(36) + (++puid), plugin, on: true, startBeat, lengthBeats: lengthBeats ?? d.defaultLength, amount: d.defaultAmount, main: d.defaultMain, sync: 'beat', curve: 'ease', trigger: 'auto' };
}

/** what the Live runner receives when the DJ fires a plugin by hand (runner.firePlugin). atTime = AudioContext time, already beat-quantised by the caller. */
export interface PluginFire { mode?: 'lp' | 'hp'; target?: PluginTarget; instanceId: string; plugin: PluginId; atTime: number; lengthBeats: number; amount: number; main: number; curve: PluginCurve }
