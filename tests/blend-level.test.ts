import { describe, it, expect } from 'vitest';
import { eqDb, xfadeGains } from '../src/engine/studio';

// flat-spectrum model: each deck's power = fade gain^2 x mean power of its three EQ bands (all bands follow the same swap curve = default transition)
describe('default blend keeps level', () => {
    it('summed power never dips more than 3.1 dB over the whole blend', () => {
        let worst = 0;
        for (let i = 0; i <= 200; i++) {
            const x = i / 200, g = xfadeGains(x), e = eqDb(x);
            const p = g.gA ** 2 * 10 ** (e.dBA / 10) + g.gB ** 2 * 10 ** (e.dBB / 10);
            worst = Math.min(worst, 10 * Math.log10(p));
        }
        expect(worst).toBeGreaterThan(-3.1);
    });
});
