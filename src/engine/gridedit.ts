import type { TrackMeta } from './engine';
// Beat grid edits that work on track data alone (no deck), shared by the deck grid editor and Studio.
/** keep the stored beat grid consistent with a corrected constant grid (shared by the deck grid editor and Studio's Bar +1) */
export function syncGridToConstant(m: TrackMeta, op: string, was: { bpm: number; firstBeat: number }): void {
    const bl = 60 / m.bpm, g = m.grid;
    if (g) {
        if (op !== 'reset') g.user_corrections.push({ op, at: new Date().toISOString(), from: was, to: { bpm: m.bpm, firstBeat: m.firstBeat } });
        g.tempo.global_bpm = m.bpm; g.tempo.variable = false; if (op !== 'reset') g.overall_confidence = Math.max(g.overall_confidence, 0.9);
        const sr = g.sample_rate, n = Math.floor((g.duration_seconds - m.firstBeat) / bl);
        g.beat_events = Array.from({ length: Math.max(0, n) }, (_, i) => { const t = m.firstBeat + i * bl; return { time_seconds: Math.round(t * 1000) / 1000, source_sample: Math.round(t * sr), beat_index: i, bar_index: Math.floor(i / 4), beat_in_bar: (i % 4) + 1, confidence: op === 'reset' ? 0.5 : 1, source: (op === 'reset' ? 'algorithm' : 'corrected') as 'algorithm' | 'corrected' }; });
        g.tempo_segments = [{ start_seconds: 0, end_seconds: g.duration_seconds, start_bpm: m.bpm, end_bpm: m.bpm }];
    }
}
/** Bar +1: the 1 is on the wrong beat, so move the bar line one beat later. Same edit as Deck.editGrid('bar'), for a track that is not on a deck (Studio). Returns false when there is no tempo. */
export function barPlusOne(m: TrackMeta): boolean {
    if (!(m.bpm > 0)) return false;
    if (!m.auto) m.auto = { bpm: m.bpm, firstBeat: m.firstBeat };
    const was = { bpm: m.bpm, firstBeat: m.firstBeat }; m.firstBeat += 60 / m.bpm; syncGridToConstant(m, 'bar', was); return true;
}
