// Spec section 4 and 9 (real-time safety, performance) applied to the one first-party AudioWorklet processor (phasetrack.ts). SYNTHETIC input.
// The Signalsmith worklet is third-party and unmodified; it is not covered here.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const src = readFileSync('src/engine/phasetrack.ts', 'utf8'), m = /const SRC = `([\s\S]*?)`;/.exec(src); if (!m) throw new Error('worklet source not found');
const SRC_TXT = m[1], body = /process\(inputs\)\s*\{([\s\S]*?)\n\s*return true;/.exec(SRC_TXT)![1];
function load(sr: number) {
    const reg: Record<string, new () => { process: (i: Float32Array[][]) => boolean; port: { postMessage: (m: unknown) => void } }> = {};
    class Base { port = { postMessage: (_: unknown) => {} }; }
    const g = { frame: 0 }; const make = new Function('AudioWorkletProcessor', 'registerProcessor', 'getFrame', 'sampleRate', SRC_TXT.replace(/currentFrame/g, 'getFrame()'));
    make(Base, (n: string, c: never) => { reg[n] = c; }, () => g.frame, sr); const p = new reg['g31-phase'](); return { p, g };
}
describe('audio callback safety (static, process() of g31-phase)', () => {
    for (const [name, re] of [['dynamic allocation with new', /\bnew\s/], ['array/object allocation helpers', /Array\.from|\.map\(|\.filter\(|\.slice\(|\.concat\(|\[\.\.\./], ['network', /fetch\(|XMLHttpRequest|WebSocket/], ['blocking wait or lock', /Atomics\.wait|\bawait\b|Promise|setTimeout|setInterval/], ['storage or file', /localStorage|indexedDB|require\(|import\(/], ['console I/O', /console\./], ['JSON', /JSON\./]] as [string, RegExp][])
        it(`process() has no ${name}`, () => { expect(body).not.toMatch(re); });
    it('the only per-event allocation is one small message object on a detected kick (measured below: at most a few per second)', () => { expect((body.match(/postMessage/g) ?? []).length).toBe(1); });
});
describe('g31-phase behaviour and cost (SYNTHETIC kick train, 128-frame blocks)', () => {
    for (const sr of [44100, 48000]) {
        it(`detects each kick within 15 ms at ${sr} Hz and costs far less than a block`, () => {
            const { p, g } = load(sr), got: { d: number; t: number }[] = []; p.port.postMessage = (x) => got.push(x as { d: number; t: number });
            const bpm = 126, bl = 60 / bpm, secs = 20, blocks = Math.floor(secs * sr / 128), truth: number[] = [];
            for (let k = 0; 1 + k * bl < secs - 0.5; k++) truth.push(1 + k * bl);
            const A = new Float32Array(128), B = new Float32Array(128); let worst = 0, total = 0;
            for (let b = 0; b < blocks; b++) {
                g.frame = b * 128; for (let i = 0; i < 128; i++) { const t = (g.frame + i) / sr; let v = 0; for (const k of truth) { const dt = t - k; if (dt >= 0 && dt < 0.12) { v = 0.9 * Math.sin(2 * Math.PI * 60 * dt) * Math.exp(-dt * 25); break; } } A[i] = v; B[i] = 0; }
                const t0 = performance.now(); p.process([[A], [B]]); const dt = performance.now() - t0; total += dt; if (dt > worst) worst = dt;
            }
            const errs = truth.filter((t) => t > 1.1).map((t) => Math.min(...got.filter((e) => e.d === 0).map((e) => Math.abs(e.t - t))) * 1000);
            const budgetMs = 128 / sr * 1000, meanUs = total / blocks * 1000;
            console.log(`GT-RESULT g31-phase ${sr} Hz SYNTHETIC kicks=${truth.length} detected=${got.length} maxErrMs=${Math.max(...errs).toFixed(1)} meanUsPerBlock=${meanUs.toFixed(1)} worstMsPerBlock=${worst.toFixed(3)} budgetMs=${budgetMs.toFixed(2)}`);
            expect(Math.max(...errs)).toBeLessThan(15); expect(got.length).toBeLessThanOrEqual(truth.length + 2); expect(meanUs / 1000).toBeLessThan(budgetMs * 0.02);
            expect(got.every((e) => e.d === 0)).toBe(true);
        });
    }
    it('tolerates a missing input and silence without throwing or posting', () => {
        const { p } = load(48000); let n = 0; p.port.postMessage = () => { n++; }; expect(p.process([[], []] as never)).toBe(true); expect(p.process([[new Float32Array(128)], [new Float32Array(128)]])).toBe(true); expect(n).toBe(0);
    });
});
