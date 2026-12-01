// Dev tool: GiantSteps key set -> cached KeyFeatures JSON. Usage: tsx extract.ts <pcmDir> <annotationsDir> <out.json>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extractKeyFeatures, KEY_SR } from '../chroma';
const [pcmDir, annDir, out] = process.argv.slice(2);
const rows: any[] = [];
const t0 = Date.now();
for (const f of readdirSync(pcmDir).filter((n) => n.endsWith('.pcm')).sort()) {
    const id = f.replace('.LOFI.pcm', '');
    const buf = readFileSync(`${pcmDir}/${f}`);
    const i16 = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
    const x = new Float32Array(i16.length); for (let i = 0; i < x.length; i++) x[i] = i16[i] / 32768;
    let label = ''; try { label = readFileSync(`${annDir}/${id}.LOFI.key`, 'utf8').trim(); } catch { /* none */ }
    rows.push({ id, label, seconds: x.length / KEY_SR, f: extractKeyFeatures(x, KEY_SR) });
}
writeFileSync(out, JSON.stringify(rows));
console.log('tracks', rows.length, 'secs', ((Date.now() - t0) / 1000).toFixed(0));
