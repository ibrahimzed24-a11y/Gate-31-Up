import { analyseChannels } from '../../src/engine/analyzecore';
import { analyseBeatgrid } from '../../src/engine/beatgrid';
import type { TrackMeta } from '../../src/engine/engine';

// SYNTHETIC arrangement fixture shared by the structure tests: real samples in, TrackMeta out.
export const SR = 22050;
export type Part = { kick?: number; hat?: number; pad?: number };
export type Plan = [bars: number, part: Part, name: string];
export const PLAN: Plan[] = [[8, { kick: 0.25 }, 'intro'], [8, { kick: 0.4, hat: 0.08 }, 'build'], [16, { kick: 0.7, hat: 0.15, pad: 0.2 }, 'drop'], [8, { hat: 0.1, pad: 0.2 }, 'breakdown'], [16, { kick: 0.7, hat: 0.15, pad: 0.2 }, 'drop'], [8, { pad: 0.1 }, 'outro']];

export function render(bpm: number, plan: Plan[] = PLAN) {
    const barS = 4 * 60 / bpm, bars = plan.reduce((a, p) => a + p[0], 0), n = Math.round(bars * barS * SR);
    const x = new Float32Array(n); let bar = 0; const truth: { bar: number; name: string }[] = [];
    let seed = 99; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };
    for (const [count, part, name] of plan) {
        truth.push({ bar, name });
        for (let b = 0; b < count; b++) {
            const t0 = Math.round((bar + b) * barS * SR), beat = Math.round(barS * SR / 4);
            for (let k = 0; k < 4; k++) {
                const s0 = t0 + k * beat;
                if (part.kick) for (let i = 0; i < 0.18 * SR && s0 + i < n; i++) x[s0 + i] += (part.kick ?? 0) * Math.exp(-i / (0.05 * SR)) * Math.sin(2 * Math.PI * 55 * i / SR);
                if (part.hat) for (let i = 0; i < 0.03 * SR && s0 + i < n; i++) x[s0 + i] += (part.hat ?? 0) * rnd() * Math.exp(-i / (0.01 * SR));
            }
            if (part.pad) for (let i = t0; i < t0 + barS * SR && i < n; i++) x[i] += (part.pad ?? 0) * Math.sin(2 * Math.PI * 330 * i / SR);
        }
        bar += count;
    }
    return { x, truth, bars, barS };
}

export function meta(x: Float32Array): TrackMeta {
    const a = analyseChannels([x, x], SR, x.length / SR);
    const g = analyseBeatgrid(x, SR);
    return { id: 'syn', name: 'syn', duration: x.length / SR, bpm: a.b.bpm, firstBeat: a.b.firstBeat, bpmConf: a.b.confidence, key: a.k.key, camelot: a.k.camelot, hi: a.hi, bands: a.bands, grid: g, lufs: a.lufs } as unknown as TrackMeta;
}
