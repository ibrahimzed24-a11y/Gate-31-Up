// Dev tool: train the linear softmax genre model on cached GiantSteps features, 5-fold CV, honest report.
// Usage: tsx train.ts <genrefeat.json> <out model.ts> [report.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { idFromBeatport, byId } from '../taxonomy';
import { GENRE_FEATURE_VERSION } from '../features';
const [cache, outModel, outReport] = process.argv.slice(2);
const rows: any[] = JSON.parse(readFileSync(cache, 'utf8')).filter((r: any) => r.f);
const MIN_CLASS = 10;
const labelled = rows.map((r) => ({ r, id: idFromBeatport(r.label) })).filter((d) => d.id);
const counts: Record<string, number> = {}; labelled.forEach((d) => (counts[d.id!] = (counts[d.id!] || 0) + 1));
const classes = Object.keys(counts).filter((c) => counts[c] >= MIN_CLASS).sort();
const data = labelled.filter((d) => classes.includes(d.id!)).map((d) => ({ x: d.r.f.values as number[], y: classes.indexOf(d.id!), id: d.r.id, label: d.id!, bpm: d.r.f.bpm as number }));
const excluded = labelled.length - data.length, unlabelled = rows.length - labelled.length;
console.log(`classes ${classes.length}`, classes.join(','), `| modelled tracks ${data.length}, excluded (rare or non-genre classes) ${excluded + unlabelled}`);
const D = data[0].x.length, C = classes.length;
let seed = 777; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const idx = data.map((_, i) => i); for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
const K = 5;
function standardise(train: number[]) { const mean = Array(D).fill(0), sd = Array(D).fill(0); for (const i of train) for (let d = 0; d < D; d++) mean[d] += data[i].x[d] / train.length; for (const i of train) for (let d = 0; d < D; d++) sd[d] += (data[i].x[d] - mean[d]) ** 2 / train.length; return { mean, sd: sd.map((v) => Math.sqrt(v) || 1) }; }
const zOf = (x: number[], s: { mean: number[]; sd: number[] }) => x.map((v, d) => Math.max(-6, Math.min(6, (v - s.mean[d]) / s.sd[d])));
function softmax(s: number[]) { const m = Math.max(...s), e = s.map((v) => Math.exp(v - m)), z = e.reduce((a, b) => a + b, 0); return e.map((v) => v / z); }
// class-balanced softmax regression, Adam
function fit(train: number[], l2: number, epochs = 300) {
    const s = standardise(train), Z = train.map((i) => zOf(data[i].x, s)), Y = train.map((i) => data[i].y);
    const cc = Array(C).fill(0); Y.forEach((y) => cc[y]++); const cw = cc.map((n) => train.length / (C * n));
    const W = Array.from({ length: C }, () => Array(D).fill(0)), b = Array(C).fill(0);
    const mW = W.map((r) => r.map(() => 0)), vW = W.map((r) => r.map(() => 0)), mb = Array(C).fill(0), vb = Array(C).fill(0);
    for (let ep = 1; ep <= epochs; ep++) {
        const gW = W.map((r) => r.map(() => 0)), gb = Array(C).fill(0);
        for (let n = 0; n < Z.length; n++) { const p = softmax(W.map((w, c) => b[c] + w.reduce((a, wi, d) => a + wi * Z[n][d], 0))); for (let c = 0; c < C; c++) { const e = (p[c] - (c === Y[n] ? 1 : 0)) * cw[Y[n]]; gb[c] += e; for (let d = 0; d < D; d++) gW[c][d] += e * Z[n][d]; } }
        const bc1 = 1 - 0.9 ** ep, bc2 = 1 - 0.999 ** ep;
        for (let c = 0; c < C; c++) { const g0 = gb[c] / Z.length; mb[c] = 0.9 * mb[c] + 0.1 * g0; vb[c] = 0.999 * vb[c] + 0.001 * g0 * g0; b[c] -= (0.03 * mb[c] / bc1) / (Math.sqrt(vb[c] / bc2) + 1e-8); for (let d = 0; d < D; d++) { const g = gW[c][d] / Z.length + l2 * W[c][d]; mW[c][d] = 0.9 * mW[c][d] + 0.1 * g; vW[c][d] = 0.999 * vW[c][d] + 0.001 * g * g; W[c][d] -= (0.03 * mW[c][d] / bc1) / (Math.sqrt(vW[c][d] / bc2) + 1e-8); } }
    }
    return { W, b, s };
}
const logitsOf = (m: ReturnType<typeof fit>, x: number[]) => { const z = zOf(x, m.s); return m.W.map((w, c) => m.b[c] + w.reduce((a, wi, d) => a + wi * z[d], 0)); };
// CV over l2
let best = { l2: 0.01, acc: -1, logits: [] as number[][] };
for (const l2 of (process.env.L2S || "0.003,0.03,0.3").split(",").map(Number)) {
    const lg: number[][] = new Array(data.length);
    for (let k = 0; k < K; k++) { const tr = idx.filter((_, i) => i % K !== k), m = fit(tr, l2, 200); for (const i of idx.filter((_, j) => j % K === k)) lg[i] = logitsOf(m, data[i].x); }
    const acc = lg.reduce((a, l, i) => a + (l.indexOf(Math.max(...l)) === data[i].y ? 1 : 0), 0) / data.length;
    console.log('l2', l2, 'CV accuracy', acc.toFixed(4)); if (acc > best.acc) best = { l2, acc, logits: lg };
}
// temperature scaling on OOF
const nll = (T: number) => best.logits.reduce((a, l, i) => a - Math.log(softmax(l.map((v) => v / T))[data[i].y] + 1e-12), 0) / data.length;
let T = 1, bn = nll(1); for (let t = 0.5; t <= 4; t += 0.05) { const v = nll(t); if (v < bn) { bn = v; T = t; } }
const P = best.logits.map((l) => softmax(l.map((v) => v / T)));
const pred = P.map((p) => p.indexOf(Math.max(...p)));
const acc = pred.reduce((a, p, i) => a + (p === data[i].y ? 1 : 0), 0) / data.length;
const perClass = classes.map((c, ci) => { const n = data.filter((d) => d.y === ci).length, tp = pred.filter((p, i) => p === ci && data[i].y === ci).length, pp = pred.filter((p) => p === ci).length; return { class: c, n, recall: +(tp / n).toFixed(3), precision: pp ? +(tp / pp).toFixed(3) : 0 }; });
const bal = perClass.reduce((a, c) => a + c.recall, 0) / C;
const fam = (ci: number) => byId(classes[ci])!.family;
const famAcc = pred.reduce((a, p, i) => a + (fam(p) === fam(data[i].y) ? 1 : 0), 0) / data.length;
const top3 = P.reduce((a, p, i) => a + (p.map((v, c) => [v, c]).sort((x, y) => y[0] - x[0]).slice(0, 3).some((e) => e[1] === data[i].y) ? 1 : 0), 0) / data.length;
const majority = Math.max(...classes.map((c) => counts[c])) / data.length;
// BPM-only baseline (1D gaussian per class on log2 bpm), same folds
let bpmCorrect = 0; for (let k = 0; k < K; k++) { const tr = idx.filter((_, i) => i % K !== k), te = idx.filter((_, j) => j % K === k); const st = classes.map((_, c) => { const v = tr.filter((i) => data[i].y === c).map((i) => Math.log2(data[i].bpm)); const mu = v.reduce((a, b) => a + b, 0) / v.length; const sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / v.length) || 0.05; return { mu, sd, pr: Math.log(v.length / tr.length) }; }); for (const i of te) { const lb = Math.log2(data[i].bpm); const sc = st.map((s) => s.pr - Math.log(s.sd) - 0.5 * ((lb - s.mu) / s.sd) ** 2); if (sc.indexOf(Math.max(...sc)) === data[i].y) bpmCorrect++; } }
const bpmOnly = bpmCorrect / data.length;
console.log(`CV top1 ${acc.toFixed(4)}  balanced ${bal.toFixed(4)}  top3 ${top3.toFixed(4)}  family ${famAcc.toFixed(4)}  | majority ${majority.toFixed(4)}  BPM-only ${bpmOnly.toFixed(4)}  T=${T.toFixed(2)}`);
console.table(perClass);
const conf = P.map((p) => Math.max(...p)); const ok = pred.map((p, i) => (p === data[i].y ? 1 : 0));
const thr = (prec: number) => { for (let t = 0.1; t < 0.99; t += 0.01) { const ii = conf.map((c, i) => i).filter((i) => conf[i] >= t); if (ii.length >= 15 && ii.reduce((a, i) => a + ok[i], 0) / ii.length >= prec) return +t.toFixed(2); } return 0.99; };
const sureAt = thr(0.6), checkAt = Math.min(sureAt - 0.05, thr(0.45));
const rel = [0, 0.2, 0.3, 0.4, 0.5, 0.7, 1.0001].slice(0, -1).map((lo, i, a) => { const hi = [0.2, 0.3, 0.4, 0.5, 0.7, 1.0001][i]; const ii = conf.map((c, k) => k).filter((k) => conf[k] >= lo && conf[k] < hi); return { range: `${lo}-${Math.min(1, hi)}`, n: ii.length, meanConf: ii.length ? +(ii.reduce((a, k) => a + conf[k], 0) / ii.length).toFixed(3) : 0, accuracy: ii.length ? +(ii.reduce((a, k) => a + ok[k], 0) / ii.length).toFixed(3) : 0 }; });
console.log('reliability (CV)'); console.table(rel); console.log('sureAt', sureAt, 'checkAt', checkAt);
for (const [nm, t] of [['sure', sureAt], ['check', checkAt]] as const) { const ii = conf.map((c, i) => i).filter((i) => conf[i] >= t); console.log(nm, 'coverage', (ii.length / data.length).toFixed(3), 'accuracy', (ii.reduce((a, i) => a + ok[i], 0) / ii.length).toFixed(3)); }
const confusion: Record<string, Record<string, number>> = {}; pred.forEach((p, i) => { const a = classes[data[i].y], b = classes[p]; if (a !== b) { confusion[a] ??= {}; confusion[a][b] = (confusion[a][b] || 0) + 1; } });
const all = data.map((_, i) => i), fin = fit(all, best.l2, 300), r4 = (a: number[]) => a.map((v) => +v.toFixed(4));
const zAll = data.map((d) => zOf(d.x, fin.s)); const q99 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.99)];
const oodMean = q99(zAll.map((z) => z.reduce((a, v) => a + Math.abs(v), 0) / z.length)), oodOut = q99(zAll.map((z) => z.filter((v) => Math.abs(v) > 4).length / z.length));
const names = JSON.parse(readFileSync(cache, 'utf8')).find((r: any) => r.f).f.names;
writeFileSync(outModel, `// Trained by tools/train.ts on the GiantSteps genre labels (${data.length} tracks, ${C} classes, 5-fold CV top1 ${acc.toFixed(3)}). Do not edit by hand.
export interface GenreModel { version: string; featureVersion: string; classes: string[]; featureNames: string[]; mean: number[]; sd: number[]; W: number[][]; b: number[]; temperature: number; sureAt: number; checkAt: number; secondaryAt: number; ood: { meanAbsZ: number; outFrac: number } }
export const GENRE_MODEL: GenreModel | null = ${JSON.stringify({ version: 'genre-v1', featureVersion: GENRE_FEATURE_VERSION, classes, featureNames: names, mean: r4(fin.s.mean), sd: r4(fin.s.sd), W: fin.W.map(r4), b: r4(fin.b), temperature: +T.toFixed(3), sureAt, checkAt, secondaryAt: 0.15, ood: { meanAbsZ: +(oodMean * 1.15).toFixed(3), outFrac: +(Math.max(oodOut * 1.15, 0.03)).toFixed(3) } })};
`);
if (outReport) writeFileSync(outReport, JSON.stringify({ n: data.length, classes, classCounts: counts, excludedTracks: excluded + unlabelled, cv: { top1: acc, balanced: bal, top3, family: famAcc, majority, bpmOnly, l2: best.l2, T }, perClass, reliability: rel, sureAt, checkAt, confusion }, null, 1));
