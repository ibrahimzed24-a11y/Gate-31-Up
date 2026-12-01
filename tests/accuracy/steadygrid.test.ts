import { describe, it, expect } from 'vitest';
import { analyseBeatgrid } from '../../src/engine/beatgrid';
import { houseTrack, SR } from './synth';
const cat = (parts: Float32Array[]) => { const n = parts.reduce((a, p) => a + p.length, 0), o = new Float32Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; };
describe('steady-grid rule on SYNTHETIC tracks (known answers)', () => {
    it('a steady track with an 8 s drumless gap is steady, tempo within 0.05 BPM', () => {
        const x = cat([houseTrack(120, 30).x, new Float32Array(SR * 8), houseTrack(120, 30).x]), g = analyseBeatgrid(x, SR);
        expect(g.tempo.variable).toBe(false); expect(Math.abs(g.tempo.global_bpm - 120)).toBeLessThanOrEqual(0.05);
    });
    it('a track that changes tempo 120 -> 126 is NOT called steady', () => {
        const x = cat([houseTrack(120, 30).x, houseTrack(126, 30).x]), g = analyseBeatgrid(x, SR);
        expect(g.tempo.variable).toBe(true);
    });
});
