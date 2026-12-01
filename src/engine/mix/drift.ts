// Pure drift controller. Input: measured phase error (ms, positive = B is late behind A) once per beat. Output: a rate trim for B (multiplier 1 + trim).
// PI control with a trim limit, a slew limit, a dead band and anti-windup. No audio, no clock: the caller owns measurement and application.
export interface DriftConfig { kp: number; ki: number; /** max |trim| as a fraction (0.005 = 0.5 %) */ maxTrim: number; /** max change of trim per update */ slew: number; /** errors below this are ignored (ms) */ deadbandMs: number; /** at or above this error the controller reports 'lost' (ms) */ lostMs: number }
export const DEFAULT_DRIFT: DriftConfig = { kp: 0.00012, ki: 0.00003, maxTrim: 0.005, slew: 0.0004, deadbandMs: 0.15, lostMs: 40 };
export interface DriftState { integral: number; trim: number; status: 'locked' | 'correcting' | 'saturated' | 'lost' }
export const driftInit = (): DriftState => ({ integral: 0, trim: 0, status: 'locked' });
/** one update. errMs > 0: B is behind A, so speed B up (trim > 0). */
export function driftStep(s: DriftState, errMs: number, cfg: DriftConfig = DEFAULT_DRIFT): DriftState {
    if (!Number.isFinite(errMs)) return { ...s, status: 'lost' };
    if (Math.abs(errMs) >= cfg.lostMs) return { integral: 0, trim: 0, status: 'lost' }; // too far for a trim: the caller must re-phase (seek), not stretch
    const e = Math.abs(errMs) < cfg.deadbandMs ? 0 : errMs;
    let integral = s.integral + e; const raw = cfg.kp * e + cfg.ki * integral;
    let trim = Math.max(s.trim - cfg.slew, Math.min(s.trim + cfg.slew, raw)); const lim = Math.max(-cfg.maxTrim, Math.min(cfg.maxTrim, trim)), sat = lim !== trim; trim = lim;
    if (sat || raw !== trim) integral = s.integral; // anti-windup: do not accumulate while limited
    return { integral, trim, status: sat ? 'saturated' : e === 0 && Math.abs(trim) < 1e-6 ? 'locked' : 'correcting' };
}
/** BPM error of the grid -> drift in ms per second of playback, for tests and reporting */
export const driftMsPerSec = (bpmTrue: number, bpmGrid: number) => 1000 * (bpmGrid / bpmTrue - 1);
