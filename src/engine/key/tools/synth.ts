// Dev tool: licence-clean training data. Synthesises EDM-like clips (pads, bass, arps, melody, drums) in known keys with random tuning, extracts KeyFeatures.
// Usage: tsx synth.ts <count> <seconds> <out.json> [seed]
import { writeFileSync } from 'node:fs';
import { extractKeyFeatures, KEY_SR } from '../chroma';
import { PITCH_NAMES } from '../classify';
const [countS, secS, out, seedS] = process.argv.slice(2); const COUNT = +countS, SEC = +secS;
let seed = (+(seedS || 1) * 2654435761) >>> 0; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); const ri = (n: number) => Math.floor(rnd() * n); const pick = <T,>(a: T[]) => a[ri(a.length)];
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 10];
function voice(buf: Float32Array, midi: number, t0: number, dur: number, amp: number, harm: number, decay: number, cents: number) {
    const f = 440 * 2 ** ((midi - 69 + cents / 100) / 12), n0 = Math.floor(t0 * KEY_SR), n1 = Math.min(buf.length, Math.floor((t0 + dur) * KEY_SR)); const w = (2 * Math.PI * f) / KEY_SR, det = 1 + (rnd() - 0.5) * 0.004;
    for (let i = n0; i < n1; i++) { const t = (i - n0) / KEY_SR, env = Math.min(1, t * 30) * Math.exp(-t * decay) * Math.min(1, (dur - t) * 30); let s = 0; for (let h = 1; h <= harm; h++) { if (f * h > 9000) break; s += (Math.sin(w * h * (i - n0)) + 0.5 * Math.sin(w * det * h * (i - n0))) / h; } buf[i] += amp * env * s; }
}
const rows: any[] = [];
for (let c = 0; c < COUNT; c++) {
    const tonic = ri(12), minor = rnd() < 0.7, scale = minor ? MIN : MAJ, cents = (rnd() - 0.5) * 50, bpm = 118 + ri(30), bar = (60 / bpm) * 4;
    const x = new Float32Array(SEC * KEY_SR); const nBars = Math.floor(SEC / bar);
    const degs = minor ? [0, 0, 2, 3, 3, 4, 5, 6] : [0, 0, 3, 4, 4, 5, 1, 2]; // tonic-weighted degree pool
    const prog = Array.from({ length: 4 }, (_, i) => (i === 0 ? 0 : pick(degs)));
    const chordNotes = (d: number) => [0, 2, 4, rnd() < 0.3 ? 6 : 7].map((k) => { const di = d + k, oct = Math.floor(di / 7); return scale[di % 7] + 12 * oct; });
    const pad = 0.6 + rnd() * 0.8, bass = 0.4 + rnd() * 0.8, arpOn = rnd() < 0.6, melOn = rnd() < 0.5, harm = 4 + ri(8), bassHarm = 1 + ri(5), harmonicMinor = minor && rnd() < 0.2;
    for (let b = 0; b < nBars; b++) {
        const d = prog[b % 4], notes = chordNotes(d), t0 = b * bar;
        for (const n of notes.slice(0, 3 + ri(2))) voice(x, 60 + tonic + n, t0, bar, 0.08 * pad, harm, 0.3, cents);
        const rootMidi = 36 + tonic + scale[d] + (scale[d] > 6 ? -12 : 0); voice(x, rootMidi, t0, bar * 0.95, 0.22 * bass, bassHarm, 0.5, cents);
        if (arpOn) for (let s = 0; s < 8; s++) { const n = notes[s % notes.length]; voice(x, 72 + tonic + n, t0 + (s * bar) / 8, bar / 10, 0.05, 6, 8, cents); }
        if (melOn) for (let s = 0; s < 4; s++) { let n = scale[ri(7)]; if (harmonicMinor && n === 10) n = 11; voice(x, 72 + tonic + n, t0 + (s * bar) / 4, bar / 5, 0.07, 5, 3, cents); }
        // drums: kick every beat, off-beat hats, snare on 2 and 4
        for (let beat = 0; beat < 4; beat++) {
            const tb = t0 + (beat * bar) / 4, kn = Math.floor(tb * KEY_SR); for (let i = 0; i < KEY_SR * 0.18 && kn + i < x.length; i++) { const t = i / KEY_SR; x[kn + i] += 0.5 * Math.sin(2 * Math.PI * (45 + 90 * Math.exp(-t * 30)) * t) * Math.exp(-t * 14); }
            const hn = Math.floor((tb + bar / 8) * KEY_SR); for (let i = 0; i < KEY_SR * 0.04 && hn + i < x.length; i++) x[hn + i] += (rnd() - 0.5) * 0.15 * Math.exp(-i / (KEY_SR * 0.01));
            if (beat % 2 === 1) for (let i = 0; i < KEY_SR * 0.12 && kn + i < x.length; i++) x[kn + i] += (rnd() - 0.5) * 0.3 * Math.exp(-i / (KEY_SR * 0.04));
        }
    }
    rows.push({ id: `syn${c}`, label: `${PITCH_NAMES[tonic]} ${minor ? 'minor' : 'major'}`, seconds: SEC, f: extractKeyFeatures(x, KEY_SR) });
}
writeFileSync(out, JSON.stringify(rows)); console.log('clips', rows.length);
