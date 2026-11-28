import { readFileSync, readdirSync, writeFileSync } from 'fs';
import { detectBpm } from '/downloads/gate-31/src/analysis/analysis';
import { genreFeatures, scoreFamilies, analyseGenre } from '/downloads/gate-31/src/engine/genre';
const SH = +process.argv[2]; const sel = JSON.parse(readFileSync('/tmp/fma/sample.json', 'utf8')).filter((_: any, i: number) => i % 4 === SH);
const have = new Set(readdirSync('/tmp/fma/pcm').map(f => +f.replace('.f32', '')));
const out: any[] = [];
for (const s of sel) { if (!have.has(s.id)) continue;
  try { const b = readFileSync(`/tmp/fma/pcm/${s.id}.f32`); const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const d = detectBpm(x, 44100); const f = genreFeatures(x, 44100, d.bpm, d.firstBeat); const g = analyseGenre(x, 44100, d.bpm, d.firstBeat);
    out.push({ id: s.id, genre: s.genre, bpm: d.bpm, conf: d.confidence, f, sc: f ? scoreFamilies(f) : null, est: g }); } catch (e) { console.error(s.id, String(e)); } }
writeFileSync('/tmp/fma/feat' + SH + '.json', JSON.stringify(out)); console.log(out.length);
