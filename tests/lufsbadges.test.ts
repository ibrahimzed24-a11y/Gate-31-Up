import { describe, it, expect } from 'vitest';
import { analyseChannels } from '../src/engine/analyzecore';
import { trackBadges } from '../src/engine/badges';

const sine = (amp: number, sr: number, sec: number) => { const a = new Float32Array(sr * sec); for (let i = 0; i < a.length; i++) a[i] = amp * Math.sin(2 * Math.PI * 1000 * i / sr); return a; };
describe('per-track loudness and badges (SYNTHETIC)', () => {
    it('a 1 kHz sine at -20 dBFS on both channels measures about -20 LUFS, and 10 dB louder reads 10 dB higher', () => {
        const sr = 22050, q = analyseChannels([sine(0.1, sr, 12), sine(0.1, sr, 12)], sr, 12), l = analyseChannels([sine(0.316228, sr, 12), sine(0.316228, sr, 12)], sr, 12);
        expect(q.lufs).toBeGreaterThan(-21.5); expect(q.lufs).toBeLessThan(-18.5);
        expect(l.lufs! - q.lufs!).toBeGreaterThan(9.7); expect(l.lufs! - q.lufs!).toBeLessThan(10.3);
    });
    it('badges: labels follow the confidences, missing loudness says so', () => {
        const m = { id: 'x', name: 'x', duration: 100, bpm: 120, firstBeat: 0, key: 'C', camelot: '8B', bpmConf: 0.9, keyConf: 0.9, hi: new Float32Array(1), lufs: -14.26 } as never;
        const b = trackBadges(m); expect(b.key).toBe('sure'); expect(b.lufs).toBe('-14.3 LUFS');
        expect(trackBadges({ ...(m as object), keyConf: 0.4 } as never).key).toBe('check');
        expect(trackBadges({ ...(m as object), keyConf: undefined } as never).key).toBe('not sure');
        expect(trackBadges({ ...(m as object), camelot: '?', keyConf: 0.9 } as never).key).toBe('not sure');
        expect(trackBadges({ ...(m as object), lufs: undefined } as never).lufs).toBe('LUFS ?');
    });
});
