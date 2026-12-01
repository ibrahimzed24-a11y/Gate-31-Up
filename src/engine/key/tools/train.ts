// Dev tool: train the tied-profile key model + confidence calibration on cached GiantSteps features, report 5-fold CV honestly.
// Usage: tsx train.ts <keyfeat.json> <out model.ts> [report.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { foldFeatures, scoreHypotheses, softmax, parseKey, mirexScore, confidenceInputs, keyFromFeatures, PITCH_NAMES } from '../classify';
import { fold12 } from '../chroma';
import type { KeyModel } from '../model';
const [cache, outModel, outReport] = process.argv.slice(2);
const rows: any[] = JSON.parse(readFileSync(cache, 'utf8'));
let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const gate = { minVoicedFrames: 8, minEnergyAbove100: 0.05, minPeaksPerFrame: 3, minTonalRatio: 0.2 };
const data = rows.map((r) => ({ r, ref: parseKey(r.label) })).filter((d) => d.ref && d.r.f.voicedFrames >= gate.minVoicedFrames).map((d) => ({ ...d, ...foldFeatures(d.r.f), y: d.ref!.mode === 'minor' ? 12 + d.ref!.tonic : d.ref!.tonic }));
console.log('usable tracks', data.length, 'of', rows.length);

const newModel = (): KeyModel => ({ version: 'key-v1', W: [Array(12).fill(0), Array(12).fill(0)], V: [Array(12).fill(0), Array(12).fill(0)], bias: [0, 0], calibration: { w: [0, 0, 0, 0, 0], b: 0 }, sureAt: 0.7, checkAt: 0.4, gate });
function fit(train: typeof data, l2 = 0.02, epochs = 400, lr = 0.05): KeyModel {
    const m = newModel(); const P = [m.W[0], m.W[1], m.V[0], m.V[1], m.bias]; // flat param refs
    const g = (): number[][] => [Array(12).fill(0), Array(12).fill(0), Array(12).fill(0), Array(12).fill(0), [0, 0]];
    const nMin = train.filter((d) => d.y >= 12).length, nMaj = train.length - nMin, alpha = Number(process.env.ALPHA || 0.5), wMin = (train.length / (2 * nMin)) ** alpha, wMaj = (train.length / (2 * nMaj)) ** alpha;
    const mA = g(), vA = g();
    for (let ep = 1; ep <= epochs; ep++) {
        const G = g();
        for (const d of train) {
            const p = softmax(scoreHypotheses(d.all12, d.bass12, m)); const sw = d.y >= 12 ? wMin : wMaj;
            for (let h = 0; h < 24; h++) {
                const err = (p[h] - (h === d.y ? 1 : 0)) * sw, mode = h >= 12 ? 1 : 0, t = h % 12;
                G[4][mode] += err;
                for (let i = 0; i < 12; i++) { G[mode][i] += err * d.all12[(i + t) % 12] * 12; G[2 + mode][i] += err * d.bass12[(i + t) % 12] * 12; }
            }
        }
        for (let a = 0; a < 5; a++) for (let i = 0; i < P[a].length; i++) {
            const grad = G[a][i] / train.length + (a < 4 ? l2 * P[a][i] : 0);
            mA[a][i] = 0.9 * mA[a][i] + 0.1 * grad; vA[a][i] = 0.999 * vA[a][i] + 0.001 * grad * grad;
            P[a][i] -= (lr * (mA[a][i] / (1 - 0.9 ** ep))) / (Math.sqrt(vA[a][i] / (1 - 0.999 ** ep)) + 1e-8);
        }
    }
    return m;
}
function pred(m: KeyModel, d: (typeof data)[number]) {
    const p = softmax(scoreHypotheses(d.all12, d.bass12, m)); let b = 0; for (let i = 1; i < 24; i++) if (p[i] > p[b]) b = i;
    // segment agreement with the track's own tuning
    let agree = 0, used = 0; const tune = d.tune;
    for (const s of d.r.f.segments) { if (s.every((v: number) => v === 0)) continue; const ps = scoreHypotheses(fold12(s, tune), d.bass12, m); used++; if (ps.indexOf(Math.max(...ps)) === b) agree++; }
    return { p, best: b, est: { tonic: b % 12, mode: (b >= 12 ? 'minor' : 'major') as 'minor' | 'major' }, segAgree: used ? agree / used : 0 };
}
const score = (m: KeyModel, set: typeof data) => { let w = 0, ex = 0; for (const d of set) { const s = mirexScore(pred(m, d).est, d.ref!); w += s.score; if (s.kind === 'exact') ex++; } return { weighted: w / set.length, exact: ex / set.length }; };

// 5-fold CV, with a small search over l2
const idx = data.map((_, i) => i); for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
const K = 5, folds = Array.from({ length: K }, (_, k) => idx.filter((_, i) => i % K === k));
const oof: ReturnType<typeof pred>[] = new Array(data.length);
let bestL2 = 0.02, bestW = -1;
for (const l2 of (process.env.L2S || "0.002,0.02,0.2").split(",").map(Number)) {
    let w = 0; const tmp: ReturnType<typeof pred>[] = new Array(data.length);
    for (let k = 0; k < K; k++) { const tr = idx.filter((_, i) => i % K !== k).map((i) => data[i]); const m = fit(tr, l2, 250); for (const i of folds[k]) { tmp[i] = pred(m, data[i]); w += mirexScore(tmp[i].est, data[i].ref!).score; } }
    console.log('l2', l2, 'CV weighted', (w / data.length).toFixed(4));
    if (w > bestW) { bestW = w; bestL2 = l2; for (let i = 0; i < data.length; i++) oof[i] = tmp[i]; }
}
const kinds: Record<string, number> = {}; let wsum = 0;
data.forEach((d, i) => { const s = mirexScore(oof[i].est, d.ref!); kinds[s.kind] = (kinds[s.kind] || 0) + 1; wsum += s.score; });
console.log('best l2', bestL2, 'CV weighted', (wsum / data.length).toFixed(4), 'exact', ((kinds.exact || 0) / data.length).toFixed(4), kinds);

// confidence calibration: logistic regression on OOF inputs -> exact correct
const X = data.map((d, i) => confidenceInputs(d.r.f, oof[i].p, oof[i].segAgree)), Y = data.map((d, i) => (mirexScore(oof[i].est, d.ref!).kind === 'exact' ? 1 : 0));
const mu = Array(5).fill(0), sd = Array(5).fill(1); // fit on raw inputs; inputs are already O(1)
function logit(Xs: number[][], Ys: number[]) { const w = Array(5).fill(0); let b = 0; for (let ep = 0; ep < 4000; ep++) { const gw = Array(5).fill(0); let gb = 0; for (let i = 0; i < Xs.length; i++) { let z = b; for (let j = 0; j < 5; j++) z += w[j] * Xs[i][j]; const e = 1 / (1 + Math.exp(-z)) - Ys[i]; gb += e; for (let j = 0; j < 5; j++) gw[j] += e * Xs[i][j]; } b -= 0.3 * gb / Xs.length; for (let j = 0; j < 5; j++) w[j] -= 0.3 * (gw[j] / Xs.length + 0.001 * w[j]); } return { w, b }; }
void mu; void sd;
const cvConf: number[] = Array(data.length).fill(0);
for (let k = 0; k < K; k++) { const tr = idx.filter((_, i) => i % K !== k); const c = logit(tr.map((i) => X[i]), tr.map((i) => Y[i])); for (const i of folds[k]) { let z = c.b; for (let j = 0; j < 5; j++) z += c.w[j] * X[i][j]; cvConf[i] = 1 / (1 + Math.exp(-z)); } }
const bins = [0, 0.2, 0.4, 0.6, 0.8, 1.0001].map((lo, i, a) => (i < a.length - 1 ? { lo, hi: a[i + 1] } : null)).filter(Boolean) as { lo: number; hi: number }[];
const reliability = bins.map((b) => { const ii = data.map((_, i) => i).filter((i) => cvConf[i] >= b.lo && cvConf[i] < b.hi); const acc = ii.length ? ii.reduce((a, i) => a + Y[i], 0) / ii.length : 0; const meanC = ii.length ? ii.reduce((a, i) => a + cvConf[i], 0) / ii.length : 0; const wsc = ii.length ? ii.reduce((a, i) => a + mirexScore(oof[i].est, data[i].ref!).score, 0) / ii.length : 0; return { range: `${b.lo.toFixed(1)}-${Math.min(1, b.hi).toFixed(1)}`, n: ii.length, meanConfidence: +meanC.toFixed(3), exactAccuracy: +acc.toFixed(3), weightedScore: +wsc.toFixed(3) }; });
console.log('reliability (CV)'); console.table(reliability);
const thr = (prec: number) => { for (let t = 0.05; t <= 0.99; t += 0.01) { const ii = data.map((_, i) => i).filter((i) => cvConf[i] >= t); if (ii.length >= 20 && ii.reduce((a, i) => a + Y[i], 0) / ii.length >= prec) return +t.toFixed(2); } return 0.99; };
const sureAt = thr(0.75), checkAt = Math.min(sureAt - 0.05, thr(0.65));
const cal = logit(X, Y);
for (const [name, t] of [['sure', sureAt], ['check', checkAt]] as const) { const ii = data.map((_, i) => i).filter((i) => cvConf[i] >= t); console.log(name, '>=', t, 'coverage', (ii.length / data.length).toFixed(3), 'exact acc', (ii.reduce((a, i) => a + Y[i], 0) / ii.length).toFixed(3)); }

const final = fit(data, bestL2, 400); final.calibration = cal; final.sureAt = sureAt; final.checkAt = checkAt;
if (process.env.EVAL_CACHE) {
    const ev: any[] = JSON.parse(readFileSync(process.env.EVAL_CACHE, 'utf8')).filter((r: any) => parseKey(r.label) && r.f.voicedFrames >= 8);
    let w = 0, ex = 0, majN = 0, majEx = 0;
    for (const r of ev) { const ref = parseKey(r.label)!, fo = foldFeatures(r.f); const p = softmax(scoreHypotheses(fo.all12, fo.bass12, final)); const b = p.indexOf(Math.max(...p)); const s = mirexScore({ tonic: b % 12, mode: b >= 12 ? 'minor' : 'major' }, ref); w += s.score; if (s.kind === 'exact') ex++; if (ref.mode === 'major') { majN++; if (s.kind === 'exact') majEx++; } }
    console.log(`TRAIN on ${process.env.TRAIN_NOTE || 'cache'} -> TEST on ${process.env.EVAL_CACHE}: weighted ${(w / ev.length).toFixed(4)} exact ${(ex / ev.length).toFixed(4)} majors exact ${majEx}/${majN} n=${ev.length}`);
}
const r5 = (a: number[]) => a.map((v) => +v.toFixed(5));
writeFileSync(outModel, `// Trained by tools/train.ts on the GiantSteps key set (${data.length} tracks, 5-fold CV weighted ${(wsum / data.length).toFixed(3)}, exact ${((kinds.exact || 0) / data.length).toFixed(3)}). Do not edit by hand.
export interface KeyModel { version: string; W: number[][]; V: number[][]; bias: number[]; calibration: { w: number[]; b: number }; sureAt: number; checkAt: number; gate: { minVoicedFrames: number; minEnergyAbove100: number; minPeaksPerFrame: number; minTonalRatio: number } }
export const KEY_MODEL: KeyModel = ${JSON.stringify({ ...final, W: final.W.map(r5), V: final.V.map(r5), bias: r5(final.bias), calibration: { w: r5(cal.w), b: +cal.b.toFixed(5) } }, null, 2)};
`);
// failures
const fails = data.map((d, i) => ({ id: d.r.id, ref: d.r.label, est: `${PITCH_NAMES[oof[i].est.tonic]} ${oof[i].est.mode}`, kind: mirexScore(oof[i].est, d.ref!).kind, conf: +cvConf[i].toFixed(2) })).filter((x) => x.kind !== 'exact');
const byRefMode: Record<string, { n: number; exact: number }> = {}; data.forEach((d, i) => { const m = d.ref!.mode; byRefMode[m] ??= { n: 0, exact: 0 }; byRefMode[m].n++; if (Y[i]) byRefMode[m].exact++; });
console.log('by reference mode', byRefMode);
if (outReport) writeFileSync(outReport, JSON.stringify({ n: data.length, cvWeighted: wsum / data.length, cvExact: (kinds.exact || 0) / data.length, kinds, reliability, sureAt, checkAt, byRefMode, bestL2, failures: fails }, null, 1));
void keyFromFeatures;
