// Loop playback arithmetic for the audio callback. Everything is preallocated: render() writes into typed arrays and
// returns numbers, with no allocation, locks, I/O or throwing. It does not touch audio buffers itself; the caller
// reads source samples at the segment positions. Reverse playback (speed <= 0) is not supported and is reported.
import type { Loop } from './loop';

export const MAX_SEGMENTS = 64;
export interface RenderResult { segments: number; overflow: boolean; wraps: number }

export class LoopPlayer {
    /** segment i: output frames [outFrame[i], outFrame[i]+frames[i]) read source at srcStart[i] + k*speed */
    readonly outFrame = new Int32Array(MAX_SEGMENTS);
    readonly frames = new Int32Array(MAX_SEGMENTS);
    readonly srcStart = new Float64Array(MAX_SEGMENTS);
    /** where the track would be if the loop had never engaged (slip / loop roll) */
    slipPos = 0;
    private start = 0; private end = 0; private active = false; private slip = false;
    /** the result object is reused */
    readonly result: RenderResult = { segments: 0, overflow: false, wraps: 0 };
    totalWraps = 0; overflowBlocks = 0; badSpeedBlocks = 0;

    /** control-thread call: swap the loop between blocks (the audio thread reads plain numbers only) */
    set(loop: Loop | null, slip = false, playhead = 0) {
        if (loop) { this.start = loop.startSample; this.end = loop.endSample; this.active = true; this.slip = slip; this.slipPos = playhead; }
        else this.active = false;
    }
    isActive(): boolean { return this.active; }
    /** leave the loop. With slip the playhead jumps to where the track would be; otherwise it continues from where it is. */
    exit(playhead: number): number { const was = this.active && this.slip; this.active = false; return was ? this.slipPos : playhead; }
    /** reloop: jump back to the loop start */
    reloopTarget(): number { return this.start; }

    /** Advance `n` output frames from `playhead` (source samples, fractional) at `speed` source samples per output frame. Returns the new playhead. */
    render(playhead: number, speed: number, n: number): number {
        const r = this.result; r.segments = 0; r.overflow = false; r.wraps = 0;
        if (!(speed > 0) || n <= 0) { this.badSpeedBlocks += speed > 0 ? 0 : 1; return playhead; }
        if (this.slip) this.slipPos += n * speed;
        let pos = playhead, left = n, out = 0, seg = 0;
        const s = this.start, e = this.end, len = e - s;
        while (left > 0) {
            let take = left;
            const loops = this.active && pos < e;
            if (loops) { const toEnd = Math.ceil((e - pos) / speed); if (toEnd < take) take = toEnd < 1 ? 1 : toEnd; }
            if (seg < MAX_SEGMENTS) { this.outFrame[seg] = out; this.frames[seg] = take; this.srcStart[seg] = pos; seg++; } else r.overflow = true;
            pos += take * speed; out += take; left -= take;
            if (loops && pos >= e) { pos = s + ((pos - s) % len); r.wraps++; }
        }
        r.segments = seg; this.totalWraps += r.wraps; if (r.overflow) this.overflowBlocks++;
        return pos;
    }
}
