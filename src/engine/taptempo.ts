// Tap tempo: BPM from the gaps between taps. Pure and testable (the clock is passed in).
export const TAP_MIN_TAPS = 4;      // need this many taps (3 gaps) before a BPM is reported
export const TAP_RESET_MS = 2000;   // a longer pause starts a new count
export const TAP_KEEP = 8;          // only the last 8 taps count, so the BPM follows a changing hand
export const TAP_MIN_BPM = 60, TAP_MAX_BPM = 200;

export class TapTempo {
    private t: number[] = [];
    get count() { return this.t.length; }
    reset() { this.t = []; }
    /** register a tap at `nowMs`; returns the BPM (1 decimal) once enough taps exist, else null */
    tap(nowMs: number): number | null {
        if (this.t.length && nowMs - this.t[this.t.length - 1] > TAP_RESET_MS) this.t = [];
        this.t.push(nowMs); if (this.t.length > TAP_KEEP) this.t.shift();
        if (this.t.length < TAP_MIN_TAPS) return null;
        const gaps: number[] = []; for (let i = 1; i < this.t.length; i++) gaps.push(this.t[i] - this.t[i - 1]);
        const sorted = [...gaps].sort((a, b) => a - b), med = sorted[sorted.length >> 1];
        const good = gaps.filter((g) => Math.abs(g - med) <= med * 0.25); // drop a missed or double tap
        const mean = good.reduce((a, b) => a + b, 0) / good.length;
        const bpm = Math.round(60000 / mean * 10) / 10;
        return bpm < TAP_MIN_BPM || bpm > TAP_MAX_BPM ? null : bpm;
    }
}
