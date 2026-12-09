import { describe, it, expect } from 'vitest';
import { analyseChannels } from '../../src/engine/analyzecore';
import { analyseBeatgrid } from '../../src/engine/beatgrid';
import { mapTrack } from '../../src/engine/position';
import { autoCuePoints } from '../../src/engine/autocue';
import type { TrackMeta } from '../../src/engine/engine';

// P2 structure benchmark, SYNTHETIC audio: an arrangement with known sections is rendered to samples,
// put through the same analysis routine the app uses (analyseChannels + analyseBeatgrid), and the section
// labels and auto cues are compared with the ground truth. Hand-written energy arrays are not used here,
// because the question is whether the pipeline finds the structure in audio.
const SR = 22050;
type Part = { kick?: number; hat?: number; pad?: number };
type Plan = [bars: number, part: Part, name: string];

function render(bpm: number, plan: Plan[]) {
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

function meta(x: Float32Array): TrackMeta {
    const a = analyseChannels([x, x], SR, x.length / SR);
    const g = analyseBeatgrid(x, SR);
    return { id: 'syn', name: 'syn', duration: x.length / SR, bpm: a.b.bpm, firstBeat: a.b.firstBeat, bpmConf: a.b.confidence, key: a.k.key, camelot: a.k.camelot, hi: a.hi, bands: a.bands, grid: g } as unknown as TrackMeta;
}

const PLAN: Plan[] = [[8, { kick: 0.25 }, 'intro'], [8, { kick: 0.4, hat: 0.08 }, 'build'], [16, { kick: 0.7, hat: 0.15, pad: 0.2 }, 'drop'], [8, { hat: 0.1, pad: 0.2 }, 'breakdown'], [16, { kick: 0.7, hat: 0.15, pad: 0.2 }, 'drop'], [8, { pad: 0.1 }, 'outro']];

describe('structure from audio, SYNTHETIC arrangement', () => {
    for (const bpm of [124, 128, 140]) {
        it(`labels the sections and places cues at ${bpm} BPM`, () => {
            const { x, truth, barS } = render(bpm, PLAN);
            const m = meta(x);
            const map = mapTrack(m);
            expect(map).not.toBeNull();
            if (!map) return;
            const bands = m.bands as unknown as { low: Float32Array; mid: Float32Array; high: Float32Array };
            const bandMean = (arr: Float32Array, t0: number, t1: number) => { const a = Math.max(0, Math.floor(t0 * 100)), z = Math.min(arr.length, Math.floor(t1 * 100)); let s = 0; for (let k = a; k < z; k++) s += arr[k]; return z > a ? s / (z - a) : 0; };
            console.log(`[SYNTHETIC audio] ${bpm} BPM bars=${map.bars.length} raw bands per phrase: ` + map.phrases.map((p) => { const t1 = p.bar + 8 < map.bars.length ? map.bars[p.bar + 8] : m.duration; return `${p.bar}[lo ${bandMean(bands.low, p.sec, t1).toFixed(2)} mid ${bandMean(bands.mid, p.sec, t1).toFixed(2)} hi ${bandMean(bands.high, p.sec, t1).toFixed(2)}]`; }).join(' '));
            const got = map.phrases.map((p) => ({ bar: p.bar, section: p.section, level: +p.level.toFixed(2) }));
            console.log(`[SYNTHETIC audio] ${bpm} BPM phrases: ${got.map((g) => `${g.bar}:${g.section}(${g.level})`).join(' ')}`);
            const phraseBars = map.phrases.map((p) => p.bar);
            const found = truth.slice(1).map((t) => ({ name: t.name, at: t.bar, phrase: phraseBars.some((b) => Math.abs(b - t.bar) <= 8) }));
            console.log(`[SYNTHETIC audio] ${bpm} BPM boundaries found within one phrase: ${found.filter((f) => f.phrase).length}/${found.length}`);
            const truthAt = (bar: number) => { let name = PLAN[0][2]; let acc = 0; for (const [count, , nm] of PLAN) { acc += count; if (bar < acc) { name = nm; break; } } return name; };
            const exact = map.phrases.filter((p) => p.section === truthAt(p.bar)).length;
            console.log(`[SYNTHETIC audio] ${bpm} BPM phrase labels exactly right: ${exact}/${map.phrases.length}`);
            const seq = map.phrases.map((p) => p.section);
            expect(seq[0]).toBe('intro');
            expect(seq).toContain('drop');
            expect(seq).toContain('breakdown');
            expect(seq[seq.length - 1]).toBe('outro');
            expect(found.filter((f) => f.phrase).length).toBe(found.length);
            expect(exact).toBe(map.phrases.length);

            const cues = autoCuePoints(m);
            expect(cues).not.toBeNull();
            if (!cues) return;
            const trueBars = truth.map((t) => t.bar);
            const near = cues.points.slice(1).filter((t) => trueBars.some((b) => Math.abs(t - b * barS) <= barS * 1.05));
            console.log(`[SYNTHETIC audio] ${bpm} BPM cues: ${cues.how}, ${cues.points.length} points, ${near.length} on a true boundary`);
            expect(near.length).toBeGreaterThanOrEqual(1);
        }, 60000);
    }
});

describe('auto cues come from the structure, not from energy steps (SYNTHETIC audio)', () => {
    it('puts a cue on the start of each build, drop and breakdown', () => {
        const { x, truth, barS } = render(128, PLAN);
        const m = meta(x);
        const cues = autoCuePoints(m)!;
        const map = mapTrack(m)!;
        // a section that runs over two phrases starts once, at its first phrase
        const sectionStarts = map.phrases.filter((p, i) => (p.section === 'drop' || p.section === 'breakdown' || p.section === 'build') && map.phrases[i - 1]?.section !== p.section).map((p) => p.bar);
        const cueBars = cues.points.map((t) => Math.round(t / barS));
        console.log(`[SYNTHETIC audio] cues at bars ${cueBars.join(', ')}; section starts at bars ${sectionStarts.join(', ')}`);
        // the first cue is the first downbeat, the rest are section starts: every one of them must be one
        expect(cues.points[0]).toBeCloseTo(map.bars[0], 3);   // the first downbeat, not 0.000
        for (const b of cueBars.slice(1)) expect(sectionStarts).toContain(b);
        // and each true section start that a DJ would cue has a cue within one bar
        // the four cues are the first downbeat plus the first three sections; each of those must be covered
        for (const s of sectionStarts.slice(0, 3)) expect(cueBars.some((b) => Math.abs(b - s) <= 1)).toBe(true);
        expect(truth.length).toBe(6);
    });
});
