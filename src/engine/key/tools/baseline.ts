// Dev tool: baselines on the same tracks: Krumhansl and Temperley profile correlation on our chroma, and the detector currently in the app (src/analysis/analysis.ts).
// Usage: tsx baseline.ts <keyfeat.json> <pcmDir>
import { readFileSync } from 'node:fs';
import { foldFeatures, parseKey, mirexScore } from '../classify';
import { detectKey as appDetectKey } from '../../../analysis/analysis';
const [cache, pcmDir] = process.argv.slice(2);
const rows: any[] = JSON.parse(readFileSync(cache, 'utf8')).filter((r: any) => parseKey(r.label) && r.f.voicedFrames >= 8);
const KS = { maj: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], min: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] };
const TP = { maj: [5.0, 2.0, 3.5, 2.0, 4.5, 4.0, 2.0, 4.5, 2.0, 3.5, 1.5, 4.0], min: [5.0, 2.0, 3.5, 4.5, 2.0, 4.0, 2.0, 4.5, 3.5, 2.0, 1.5, 4.0] };
const corr = (a: number[], b: number[]) => { const ma = a.reduce((x, y) => x + y) / 12, mb = b.reduce((x, y) => x + y) / 12; let n = 0, da = 0, db = 0; for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; } return n / Math.sqrt(da * db || 1); };
function best(chroma: number[], P: { maj: number[]; min: number[] }) { let bs = -9, r = { tonic: 0, mode: 'major' as 'major' | 'minor' }; for (let t = 0; t < 12; t++) for (const [m, p] of [['major', P.maj], ['minor', P.min]] as const) { const rot = p.map((_, i) => p[(i - t + 12) % 12]); const s = corr(chroma, rot); if (s > bs) { bs = s; r = { tonic: t, mode: m }; } } return r; }
const report = (name: string, est: (r: any) => { tonic: number; mode: 'major' | 'minor' } | null) => { let w = 0, ex = 0, n = 0, none = 0; for (const r of rows) { const e = est(r); n++; if (!e) { none++; continue; } const s = mirexScore(e, parseKey(r.label)!); w += s.score; if (s.kind === 'exact') ex++; } console.log(`${name.padEnd(34)} weighted ${(w / n).toFixed(4)}  exact ${(ex / n).toFixed(4)}  n=${n} no-answer=${none}`); };
report('Krumhansl on our chroma', (r) => best(foldFeatures(r.f).all12, KS));
report('Temperley on our chroma', (r) => best(foldFeatures(r.f).all12, TP));
report('Krumhansl on our bass chroma', (r) => best(foldFeatures(r.f).bass12, KS));
const NAMES: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
report('app detector today (analysis.ts)', (r) => { const buf = readFileSync(`${pcmDir}/${r.id}.LOFI.pcm`), i16 = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2)), x = new Float32Array(i16.length); for (let i = 0; i < x.length; i++) x[i] = i16[i] / 32768; const k = appDetectKey(x, 22050); const m = /^([A-G][#b]?) (major|minor)/.exec(k.key); return m ? { tonic: NAMES[m[1]], mode: m[2] as 'major' | 'minor' } : null; });
