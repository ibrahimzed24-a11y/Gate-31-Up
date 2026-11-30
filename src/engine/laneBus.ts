// Shared Lane Bus & Unified Scheduler Adapter for Studio Preview, Offline WAV Export, and Live.
// One graph builder, one registry loop (scheduleLanes), zero duplicate implementations.

import { FLAT_Q } from '../knowledge/eqmoves';
import { makeIR } from './fx';
import { scheduleLanes, type DeckLanePort, type FxLanePort, type LanePorts, type LaneTimeline } from './laneRegistry';
import type { AutomationLane } from './lanes';
import './lanes/index'; // ensure all 10 lane modules are registered

/**
 * Transparent true-peak safety ceiling at -1.05 dBFS (0.886 linear).
 * Strictly identity (y = x) below 0.82 (-1.7 dBFS), smoothly saturating above 0.82
 * so inter-sample true peaks never exceed -1.0 dBFS with zero compressor attack overshoot.
 */
export function createTruePeakCeiling(ctx: BaseAudioContext): WaveShaperNode {
    const ws = ctx.createWaveShaper();
    const N = 8192;
    const curve = new Float32Array(N);
    const knee = 0.82;
    const ceil = 0.885; // -1.06 dBFS
    const span = ceil - knee;
    for (let i = 0; i < N; i++) {
        const x = (i / (N - 1)) * 2 - 1;
        const ax = Math.abs(x);
        if (ax <= knee) {
            curve[i] = x;
        } else {
            const excess = (ax - knee) / span;
            const y = knee + span * Math.tanh(excess);
            curve[i] = x < 0 ? -y : y;
        }
    }
    ws.curve = curve;
    ws.oversample = '4x';
    return ws;
}

export interface LaneDeckInput {
    /** Pre-fader tap (post-EQ, post-filter, pre-gain) so echo/reverb sends ring out as volume fades */
    preFader: AudioNode;
    gain: GainNode;
    eqL: BiquadFilterNode;
    eqM: BiquadFilterNode;
    eqH: BiquadFilterNode;
    filtLp: BiquadFilterNode;
    filtHp: BiquadFilterNode;
}

export interface LaneBusHandle {
    ports: LanePorts;
    /** Insert node where tracks connect (summed + FX returns -> ceiling -> dest) */
    sum: GainNode;
    stop(): void;
}

/**
 * Build the shared mixer automation bus (pre-fader FX sends, 3 automatable FX slots,
 * clickless deck loopers, and true-peak safety ceiling) on any BaseAudioContext.
 */
export function buildLaneBus(
    ctx: BaseAudioContext,
    deckA: LaneDeckInput,
    deckB: LaneDeckInput,
    tl: LaneTimeline,
    dest: AudioNode,
    useCeiling = true,
): LaneBusHandle {
    const nodes: AudioNode[] = [];
    const keep = <N extends AudioNode>(n: N): N => { nodes.push(n); return n; };

    const sum = keep(ctx.createGain());
    if (useCeiling) {
        const ceiling = keep(createTruePeakCeiling(ctx));
        sum.connect(ceiling);
        ceiling.connect(dest);
    } else {
        sum.connect(dest);
    }

    // ---- 3 Shared Automatable FX Slots (Delay, Reverb, Filter/Tone) ----
    const beat = Math.max(0.1, tl.beatLenMaster);

    // Slot 0: Beat-synced stereo-safe Delay (HPF 200 Hz + LPF 5200 Hz in loop, k1 = delay time, k2 = feedback)
    const dlyIn = keep(ctx.createGain());
    const dlyHp = keep(ctx.createBiquadFilter()); dlyHp.type = 'highpass'; dlyHp.frequency.value = 200; dlyHp.Q.value = FLAT_Q;
    const dlyLp = keep(ctx.createBiquadFilter()); dlyLp.type = 'lowpass'; dlyLp.frequency.value = 5200; dlyLp.Q.value = FLAT_Q;
    const dly = keep(ctx.createDelay(4));
    dly.delayTime.value = Math.min(3.5, Math.max(0.05, beat * 0.5));
    const dlyFb = keep(ctx.createGain()); dlyFb.gain.value = 0.42;
    const dlyRet = keep(ctx.createGain()); dlyRet.gain.value = 0.85;
    dlyIn.connect(dlyHp); dlyHp.connect(dly); dly.connect(dlyLp); dlyLp.connect(dlyFb); dlyFb.connect(dly); dlyLp.connect(dlyRet); dlyRet.connect(sum);

    // Slot 1: Generated-IR Reverb (k1 = damping LPF, k2 = return level)
    const revIn = keep(ctx.createGain());
    const revConv = keep(ctx.createConvolver()); revConv.buffer = makeIR(ctx, 1.6);
    const revLp = keep(ctx.createBiquadFilter()); revLp.type = 'lowpass'; revLp.frequency.value = 6000; revLp.Q.value = FLAT_Q;
    const revRet = keep(ctx.createGain()); revRet.gain.value = 0.6;
    revIn.connect(revConv); revConv.connect(revLp); revLp.connect(revRet); revRet.connect(sum);

    // Slot 2: Resonant FX Bus Filter (k1 = cutoff, k2 = Q)
    const fxFltIn = keep(ctx.createGain());
    const fxFlt = keep(ctx.createBiquadFilter()); fxFlt.type = 'bandpass'; fxFlt.frequency.value = 1200; fxFlt.Q.value = 1.2;
    const fxFltRet = keep(ctx.createGain()); fxFltRet.gain.value = 0.7;
    fxFltIn.connect(fxFlt); fxFlt.connect(fxFltRet); fxFltRet.connect(sum);

    const slotInputs = [dlyIn, revIn, fxFltIn];
    const fxSlots: FxLanePort[] = [
        {
            k1: dly.delayTime,
            k2: dlyFb.gain,
            mapK1: (v) => Math.max(0.05, Math.min(3.5, (0.25 + v * 1.25) * beat)),
            mapK2: (v) => Math.max(0, Math.min(0.68, v * 0.68)),
        },
        {
            k1: revLp.frequency,
            k2: revRet.gain,
            mapK1: (v) => 800 * Math.pow(12000 / 800, v),
            mapK2: (v) => Math.max(0, Math.min(1, v)),
        },
        {
            k1: fxFlt.frequency,
            k2: fxFlt.Q,
            mapK1: (v) => 200 * Math.pow(8000 / 200, v),
            mapK2: (v) => 0.7 + v * 6,
        },
    ];

    const mkDeckPort = (d: LaneDeckInput): DeckLanePort => {
        const fxSends = slotInputs.map((inp) => {
            const g = keep(ctx.createGain());
            g.gain.value = 0;
            d.preFader.connect(g);
            g.connect(inp);
            return g;
        });

        const loopState = { loopInBeat: 0, scheduled: [] as { beat: number; lengthBeats: number }[] };

        // Clickless insert dry/wet delay-line looper for loop lane (0 = off, >0 = beat slice repeat).
        // Spliced between preFader and d.gain so dry mutes as loop engages (prevents +6 dB summing).
        const loopDry = keep(ctx.createGain()); loopDry.gain.value = 1;
        try { d.preFader.disconnect(d.gain); } catch { /* */ }
        d.preFader.connect(loopDry); loopDry.connect(d.gain);

        const loopDelay = keep(ctx.createDelay(4));
        const loopInG = keep(ctx.createGain()); loopInG.gain.value = 0;
        const loopFb = keep(ctx.createGain()); loopFb.gain.value = 0;
        const loopWet = keep(ctx.createGain()); loopWet.gain.value = 0;
        d.preFader.connect(loopInG); loopInG.connect(loopDelay); loopDelay.connect(loopFb); loopFb.connect(loopDelay); loopDelay.connect(loopWet); loopWet.connect(d.gain);
        let loopActive = false;

        const port: DeckLanePort = {
            gain: d.gain,
            eqL: d.eqL,
            eqM: d.eqM,
            eqH: d.eqH,
            filtLp: d.filtLp,
            filtHp: d.filtHp,
            fxSends,
            loopState,
            scheduleLoop(beatPos: number, lengthBeats: number, timeline: LaneTimeline) {
                const t = Math.max(0, timeline.t0 + timeline.wallStart + beatPos * timeline.beatLenMaster);
                const xf = 0.008;
                if (lengthBeats <= 0) {
                    if (!loopActive) return;
                    loopActive = false;
                    loopFb.gain.setValueAtTime(0.98, Math.max(0, t - xf));
                    loopFb.gain.linearRampToValueAtTime(0, t);
                    loopWet.gain.setValueAtTime(1, Math.max(0, t - xf));
                    loopWet.gain.linearRampToValueAtTime(0, t);
                    loopDry.gain.setValueAtTime(0, Math.max(0, t - xf));
                    loopDry.gain.linearRampToValueAtTime(1, t);
                    loopInG.gain.setValueAtTime(0, t);
                    return;
                }
                const sliceSec = Math.max(0.03, Math.min(3.5, lengthBeats * timeline.beatLenMaster));
                if (!loopActive) {
                    const capStart = Math.max(0, t - sliceSec);
                    loopDelay.delayTime.setValueAtTime(sliceSec, Math.max(0, capStart - xf));
                    loopInG.gain.setValueAtTime(0, Math.max(0, capStart - xf));
                    loopInG.gain.linearRampToValueAtTime(1, capStart);
                    loopInG.gain.setValueAtTime(1, Math.max(capStart, t - xf));
                    loopInG.gain.linearRampToValueAtTime(0, t);
                    loopFb.gain.setValueAtTime(0, Math.max(0, t - xf));
                    loopFb.gain.linearRampToValueAtTime(0.98, t);
                    loopDry.gain.setValueAtTime(1, Math.max(0, t - xf));
                    loopDry.gain.linearRampToValueAtTime(0, t);
                    loopWet.gain.setValueAtTime(0, Math.max(0, t - xf));
                    loopWet.gain.linearRampToValueAtTime(1, t);
                    loopActive = true;
                } else {
                    // Tightening an active loop: smoothly crossfade wet out/in around delayTime update to avoid click
                    loopWet.gain.setValueAtTime(1, Math.max(0, t - xf));
                    loopWet.gain.linearRampToValueAtTime(0, t - 0.001);
                    loopDelay.delayTime.setValueAtTime(sliceSec, t);
                    loopWet.gain.linearRampToValueAtTime(1, t + xf);
                }
            },
            clearLoop() {
                loopActive = false;
                loopDry.gain.setValueAtTime(1, 0);
                loopInG.gain.setValueAtTime(0, 0);
                loopFb.gain.setValueAtTime(0, 0);
                loopWet.gain.setValueAtTime(0, 0);
            },
        };
        return port;
    };

    const ports: LanePorts = {
        a: mkDeckPort(deckA),
        b: mkDeckPort(deckB),
        fxSlots,
    };

    return {
        ports,
        sum,
        stop: () => {
            for (const n of nodes) {
                try { n.disconnect(); } catch { /* already disconnected */ }
            }
        },
    };
}

/**
 * Unified entry point used by Studio preview, offline WAV export, and Live.
 */
export function runLanesOnBus(
    ctx: BaseAudioContext,
    lanes: readonly AutomationLane[],
    tl: LaneTimeline,
    ports: LanePorts,
): void {
    scheduleLanes(ctx, lanes, tl, ports);
}
