// Step zero for tempo: combine the two independent tempo methods into one verdict with a plain label.
// Method 1 (pulse finder, analysis.ts) and method 2 (beat tracking, beatgrid.ts) must agree before a tempo counts as SURE.
export interface TempoInput { bpm: number; bpmConf: number; grid?: { overall_confidence: number; tempo: { global_bpm: number; variable: boolean; max_drift_ms?: number } } }
export type TempoLabel = 'sure' | 'check' | 'not sure';
export interface TempoVerdict { bpm: number; label: TempoLabel; /** 0 to 1 */ confidence: number; reasons: string[]; /** beats wander from an even grid by this many ms (null = unknown) */ driftMs: number | null; octaveRisk: boolean }

export function tempoVerdict(m: TempoInput): TempoVerdict {
    const reasons: string[] = [];
    const g = m.grid, drift = g?.tempo.max_drift_ms ?? null;
    // the beat-tracking value is the better one on a wobbling track (measured on synthetic wobble), so it wins when present
    const bpm = g && g.tempo.global_bpm > 0 ? g.tempo.global_bpm : m.bpm;
    const octaveRisk = bpm > 0 && (bpm < 95 || bpm > 160); // outside the usual dance range, half or double is possible and cannot be told from the audio alone
    if (!(m.bpm > 0) && !(bpm > 0)) return { bpm: 0, label: 'not sure', confidence: 0, reasons: ['no tempo found'], driftMs: drift, octaveRisk: false };
    let conf = Math.max(0, Math.min(1, m.bpmConf));
    let label: TempoLabel;
    if (g) {
        const diff = Math.abs(g.tempo.global_bpm - m.bpm) / Math.max(1, m.bpm) * 100;
        const agree = diff < 0.8;
        conf = agree ? Math.max(conf, g.overall_confidence) : Math.min(conf, g.overall_confidence) * 0.6;
        if (!agree) reasons.push(`the two tempo methods differ by ${diff.toFixed(1)}%`);
        label = agree && g.overall_confidence >= 0.6 ? 'sure' : agree ? 'check' : 'not sure';
        if (drift !== null && drift > 40) reasons.push(`the beat wanders ${Math.round(drift)} ms from an even tempo (the tempo is not steady)`);
    } else {
        label = m.bpmConf >= 0.5 ? 'check' : 'not sure'; reasons.push('only one tempo method has run yet');
    }
    if (octaveRisk) { reasons.push(`could be half or double (${(bpm / 2).toFixed(0)} or ${(bpm * 2).toFixed(0)})`); if (label === 'sure') label = 'check'; }
    return { bpm, label, confidence: Math.round(conf * 100) / 100, reasons, driftMs: drift, octaveRisk };
}
