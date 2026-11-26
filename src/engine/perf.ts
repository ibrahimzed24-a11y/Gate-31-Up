// Honest performance measurement: track load timings, UI stalls (long tasks), and engine state.
// Numbers shown in the STATS panel are measured on this device, not estimates.
export interface LoadStat { name: string; decodeMs: number; analysisMs: number; totalMs: number }

export class PerfStats {
    loads: LoadStat[] = [];
    stalls = 0;
    worstStall = 0;
    recordings = 0;
    private observer: PerformanceObserver | null = null;

    recordLoad(s: LoadStat) {
        this.loads.push(s);
        if (this.loads.length > 20) this.loads.shift();
    }
    avgTotal(): number {
        if (!this.loads.length) return 0;
        return Math.round(this.loads.reduce((a, b) => a + b.totalMs, 0) / this.loads.length);
    }
    summary() {
        const last = this.loads[this.loads.length - 1] || null;
        return { last, count: this.loads.length, avg: this.avgTotal(), stalls: this.stalls, worstStall: this.worstStall, recordings: this.recordings };
    }
    /** count main-thread tasks longer than ~50 ms (the browser's own "longtask" entries) */
    watch() {
        if (this.observer || typeof PerformanceObserver === 'undefined') return;
        try {
            this.observer = new PerformanceObserver((list) => {
                for (const e of list.getEntries()) {
                    this.stalls += 1;
                    const d = Math.round(e.duration);
                    if (d > this.worstStall) this.worstStall = d;
                }
            });
            this.observer.observe({ entryTypes: ['longtask'] });
        } catch { /* longtask not supported (e.g. Firefox) */ }
    }
}

export const perf = new PerfStats();
