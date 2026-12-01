// Beat map on the decoded SOURCE timeline. Beats are integer sample positions, so loops can be placed on the grid
// without going through floating-point seconds. Works for fixed and variable tempo (the map is the truth, not a BPM).
export class BeatMap {
    readonly beats: readonly number[];
    constructor(beatsSamples: readonly number[], readonly sampleRate: number) {
        if (!Number.isInteger(sampleRate) || sampleRate <= 0) throw new RangeError('sampleRate must be a positive integer');
        if (beatsSamples.length < 2) throw new RangeError('a beat map needs at least 2 beats');
        for (let i = 0; i < beatsSamples.length; i++) {
            if (!Number.isInteger(beatsSamples[i]) || beatsSamples[i] < 0) throw new RangeError(`beat ${i} is not a non-negative integer sample position`);
            if (i && beatsSamples[i] <= beatsSamples[i - 1]) throw new RangeError(`beats must be strictly increasing (beat ${i})`);
        }
        this.beats = beatsSamples;
    }
    /** sample position of a (fractional) beat index; beats outside the map extend with the first/last interval */
    sampleAtBeat(beat: number): number {
        const b = this.beats, n = b.length;
        if (beat <= 0) return Math.round(b[0] + beat * (b[1] - b[0]));
        if (beat >= n - 1) return Math.round(b[n - 1] + (beat - (n - 1)) * (b[n - 1] - b[n - 2]));
        const i = Math.floor(beat), f = beat - i;
        return Math.round(b[i] + f * (b[i + 1] - b[i]));
    }
    /** fractional beat index at a sample position (inverse of sampleAtBeat) */
    beatAtSample(s: number): number {
        const b = this.beats, n = b.length;
        if (s <= b[0]) return (s - b[0]) / (b[1] - b[0]);
        if (s >= b[n - 1]) return n - 1 + (s - b[n - 1]) / (b[n - 1] - b[n - 2]);
        let lo = 0, hi = n - 1;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m] <= s) lo = m; else hi = m; }
        return lo + (s - b[lo]) / (b[lo + 1] - b[lo]);
    }
    /** nearest whole beat (as a sample position) */
    nearestBeatSample(s: number): number { return this.sampleAtBeat(Math.round(this.beatAtSample(s))); }
    /** tempo at a sample position, from the surrounding beat interval */
    bpmAtSample(s: number): number {
        const i = Math.min(this.beats.length - 2, Math.max(0, Math.floor(this.beatAtSample(s))));
        return 60 * this.sampleRate / (this.beats[i + 1] - this.beats[i]);
    }
}
