import type { TrackMeta } from './engine';
import { mapTrack, PHRASE_BARS } from './position';
// ---- Auto cue points ----
// Real analysis only. Method, in order:
// 1. If a confident measured beat grid exists: per-bar average of the measured loudness profile (meta.hi),
//    then section boundaries where the energy step between neighbouring bars is an outlier (mean + 1 std,
//    and a real level change), at least 8 bars apart, strongest first. Cues: first downbeat + up to 3 boundaries.
// 2. If no clear sections: every 16 beats on the measured grid (or on the constant grid when only BPM is trusted).
// 3. If neither the grid nor the BPM is confident: null, and the caller says so honestly instead of guessing.
export interface AutoCues { points: number[]; how: 'sections' | 'grid16'; }
export function autoCuePoints(m: TrackMeta): AutoCues | null {
    // 0. Structure first: the phrase map already knows where the drop, breakdown and build start, which is where a DJ
    //    puts a cue. Energy steps are only the fallback, because a step can be a fill or a filter sweep, not a section.
    const mp = mapTrack(m);
    if (mp && mp.phrases.length >= 2 && mp.bars.length > 1) {
        const pts: number[] = [mp.bars[0]];
        let lastSection = '', lastBar = -1;
        for (const p of mp.phrases) {
            if (p.section !== 'drop' && p.section !== 'breakdown' && p.section !== 'build') continue;
            // a drop that runs over two phrases is one section: do not spend a cue on its second half
            if (p.section === lastSection && p.bar - lastBar <= PHRASE_BARS) continue;
            const t = mp.bars[p.bar];
            if (t === undefined || pts.some((x) => Math.abs(x - t) < 0.5)) continue;
            pts.push(t); lastSection = p.section; lastBar = p.bar;
            if (pts.length >= 4) break;
        }
        if (pts.length >= 2) return { points: pts, how: 'sections' };
    }
    const g = m.grid;
    if (g && g.overall_confidence >= 0.6 && g.beat_events.length >= 32) {
        const starts: number[] = [];
        for (const b of g.beat_events) if (b.beat_in_bar === 1) starts.push(b.time_seconds);
        if (starts.length >= 8) {
            const E = starts.map((t, i) => { const end = i + 1 < starts.length ? starts[i + 1] : m.duration; const a = Math.max(0, Math.floor(t * 100)), z = Math.min(m.hi.length, Math.floor(end * 100)); let s = 0, n = 0; for (let k = a; k < z; k++) { s += m.hi[k]; n++; } return n ? s / n : 0; });
            const nov = E.slice(0, -1).map((e, i) => Math.abs(E[i + 1] - e));
            const mean = nov.reduce((a, b) => a + b, 0) / (nov.length || 1);
            const sd = Math.sqrt(nov.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (nov.length || 1));
            const th = mean + sd, picks: { bar: number; score: number }[] = [];
            for (let i = 0; i < nov.length; i++) if (nov[i] >= th && nov[i] > 0.02) picks.push({ bar: i + 1, score: nov[i] });
            picks.sort((a, b) => b.score - a.score);
            const chosen: number[] = [];
            for (const p of picks) { if (chosen.length >= 3) break; if (chosen.every((c) => Math.abs(c - p.bar) >= 8)) chosen.push(p.bar); }
            if (chosen.length) { chosen.sort((a, b) => a - b); return { points: [starts[0], ...chosen.map((b) => starts[b])], how: 'sections' }; }
        }
        const pts = g.beat_events.filter((b) => b.beat_index % 16 === 0).slice(0, 4).map((b) => b.time_seconds);
        if (pts.length) return { points: pts, how: 'grid16' };
    }
    if (m.bpm > 0 && m.bpmConf >= 0.5) {
        const bl = 60 / m.bpm, pts = [0, 16, 32, 48].map((k) => m.firstBeat + k * bl).filter((t) => t < m.duration - 1);
        if (pts.length) return { points: pts, how: 'grid16' };
    }
    return null;
}

/** Phrase cues: the first downbeat, then every 8 bars after it (+8, +16, +24 ...), up to the last full 8-bar phrase start. Real downbeats of the measured grid when it is confident;
 *  the constant grid when only the BPM is trusted; null (nothing placed) when neither is. bar = the 1-based bar number the cue lands on (1, 9, 17 ...). */
export interface PhraseCue { bar: number; t: number }
export function phrasePoints(m: TrackMeta): PhraseCue[] | null {
    const g = m.grid; let starts: number[] = [];
    if (g && g.overall_confidence >= 0.6 && g.beat_events.length >= 32) for (const b of g.beat_events) if (b.beat_in_bar === 1) starts.push(b.time_seconds);
    const bl = m.bpm > 0 ? 60 / m.bpm : 0;
    if (starts.length < 8) {
        if (!(bl > 0 && m.bpmConf >= 0.5)) return null;
        starts = []; for (let t = m.firstBeat; t < m.duration; t += 4 * bl) starts.push(t);
    }
    const phraseLen = 32 * bl, out: PhraseCue[] = [];
    for (let k = 0; 8 * k < starts.length; k++) { const t = starts[8 * k]; if (k > 0 && t + phraseLen > m.duration + 1e-6) break; out.push({ bar: 8 * k + 1, t }); }
    return out.length ? out : null;
}
