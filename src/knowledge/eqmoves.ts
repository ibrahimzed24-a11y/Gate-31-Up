// EQ moves used by transitions (Bass Swap, Filter Sweep, entrance high-pass), as code with their sources.
// Sources (read in full, 10:31): [S1] https://www.sonarworks.com/blog/learn/eq-curves-defined  [S2] https://www.sonarworks.com/blog/learn/types-of-equalizers-and-their-applications  [S3] https://www.sonarworks.com/blog/learn/should-you-be-using-linear-phase-eq
// All three are general mixing articles. None has DJ transition rules. Each design below says what is FROM a source and what is the agent's DRAFT. Nobody has listened to these: sound quality is for Ibrahim's ear only.
export const EQ_SOURCES = {
    S1: 'https://www.sonarworks.com/blog/learn/eq-curves-defined',
    S2: 'https://www.sonarworks.com/blog/learn/types-of-equalizers-and-their-applications',
    S3: 'https://www.sonarworks.com/blog/learn/should-you-be-using-linear-phase-eq',
} as const;

/** [S1] a flat (Butterworth) pass filter adds no resonance and sounds clean and natural; Q = 1/sqrt(2) is the Butterworth value for one biquad (the Q to flatness link is standard filter design, not stated in S1) */
export const FLAT_Q = Math.SQRT1_2;
/** [S1] gentle slopes of 6 or 12 dB/octave roll off transparently; steep 24 or 48 dB/octave is "aggressive". One biquad pass filter is 12 dB/octave. */
export const SLOPE_DB_PER_OCT = { single: 12, cascade: 24 } as const;
/** [S1] resonant pass filters boost at the cut-off to colour it. Draft cap: the lowpass cascade may peak at most this many dB (existing code comment: about +3 dB). */
export const RESONANCE_CAP_DB = 3;
/** [S1] narrow Q removes a tone, wide Q shapes gently. Draft: mid and band moves in blends use Q at or below this. */
export const WIDE_Q_MAX = 1;
/** [S3] linear-phase EQ adds 3,000 to 20,000+ samples of latency (about 100 ms to over half a second at 44.1 kHz) and pre-ringing that smears drum attacks. Draft rule: blends use only minimum-phase (biquad) EQ so no delay can push a deck off the beat. */
export const EQ_PHASE = 'minimum' as const;
/** [S1] shelves cut or boost everything below a frequency; draft choice of where the bass swap shelf sits */
export const BASS_SHELF_HZ = 200;

export type EqRole = 'filterSweepHigh' | 'filterSweepLow' | 'bassSwap' | 'entranceHighpass';
export interface EqDesign { role: EqRole; type: BiquadFilterType; hz: number | 'sweep'; q: number; stages: number; from: string; draft: string }
export const EQ_DESIGNS: Record<EqRole, EqDesign> = {
    filterSweepHigh: { role: 'filterSweepHigh', type: 'highpass', hz: 'sweep', q: FLAT_Q, stages: 2, from: '[S1] flat pass filter: clean, no resonance', draft: 'two stages (24 dB/oct); sweep range 20 Hz to 150-500 Hz is the position-engine guide, not S1' },
    filterSweepLow: { role: 'filterSweepLow', type: 'lowpass', hz: 'sweep', q: FLAT_Q, stages: 2, from: '[S1] resonant pass filters boost at the cut-off to colour it', draft: 'first stage may add resonance with the Amount knob, capped by RESONANCE_CAP_DB' },
    bassSwap: { role: 'bassSwap', type: 'lowshelf', hz: BASS_SHELF_HZ, q: FLAT_Q, stages: 1, from: '[S1] a shelf cuts or boosts everything below its frequency; gentle slopes sound natural', draft: '200 Hz and the cut depth are draft; the ramp is gradual (up to two bars)' },
    entranceHighpass: { role: 'entranceHighpass', type: 'highpass', hz: 'sweep', q: FLAT_Q, stages: 1, from: '[S1] flat pass filter', draft: 'was Q 1.0 (a small bump at the cut-off); now flat. A tiny change nobody has listened to.' },
};

/** magnitude response in dB of one Web Audio biquad (RBJ cookbook formulas) at frequency f */
export function biquadDb(type: 'lowpass' | 'highpass' | 'lowshelf', f0: number, q: number, gainDb: number, f: number, sr = 48000): number {
    const w0 = 2 * Math.PI * f0 / sr, cs = Math.cos(w0), sn = Math.sin(w0), A = Math.pow(10, gainDb / 40);
    let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
    if (type === 'lowpass') { const al = sn / (2 * q); b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else if (type === 'highpass') { const al = sn / (2 * q); b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
    else { const al = sn / 2 * Math.sqrt((A + 1 / A) * (1 / (1 / Math.SQRT2) - 1) + 2); const t = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) - (A - 1) * cs + t); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - t); a0 = (A + 1) + (A - 1) * cs + t; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - t; }
    const w = 2 * Math.PI * f / sr, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2), dr = a0 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
    return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}
