// AUTO SET: order the tracks, pick the Set BPM, pick a transition for every pair.
// Own code, a first draft: the weights below were tuned without listening. Order = a good one, not a proven best.
import { apply32, BEATS_32 } from './transition32';
import type { TrackMeta } from './engine';
import { camelotDistance, candidatesFor, candidateFields } from './position';
import { defaultSpec, type TransitionSpec } from './studio';
import { CHAINS, applyChain, suggestChain } from './chains';
import { tempoVerdict } from '../analysis/tempoverdict';
import { trustedSpans, inTrusted, TrustSpan } from '../analysis/beattrust';

export interface AsTrack { id: string; bpm: number; camelot: string; bpmConf: number; /** false = the tempo is a guess: it is not used to order or to stretch (default true) */ bpmSure?: boolean; /** false = the key is a guess and is not used (default true) */ keySure?: boolean; /** loudness proxy, any scale: it is rescaled inside the set */ level: number; genre?: string }

/** a loudness proxy from the peak track: the root of the mean square of the 100-per-second peaks */
export function levelOf(m: TrackMeta): number {
    const h = m.hi; if (!h || !h.length) return 0.5;
    let s = 0; for (let i = 0; i < h.length; i++) s += h[i] * h[i];
    return Math.sqrt(s / h.length);
}
export const BPM_SURE = 0.5, KEY_SURE = 0.35;
/** step zero: is the tempo / key trustworthy? Tempo: the detector is confident, or the beat-grid analyser agrees with it. Key: the key detector's own confidence (unknown = not sure). */
export function trust(m: TrackMeta): { bpmSure: boolean; keySure: boolean; beatsSure: boolean; bpmWhy: string; keyWhy: string } {
    const tv = tempoVerdict(m), bpmSure = tv.label === 'sure' || (tv.label === 'check' && !tv.octaveRisk && m.bpmConf >= BPM_SURE);
    const keySure = m.camelot !== '?' && m.keyConf !== undefined && m.keyConf >= KEY_SURE;
    const beatsSure = m.grid?.pulse_repair?.status !== 'rejected'; // R23: the pulse repair could not be checked on this track, so the beats outside the trusted parts stay NOT SURE
    return { bpmSure, keySure, beatsSure, bpmWhy: bpmSure ? 'tempo sure' : 'tempo not sure' + (tv.reasons.length ? ' (' + tv.reasons[0] + ')' : ''), keyWhy: keySure ? 'key sure' : m.keyConf === undefined ? 'key not checked' : 'key not sure' };
}
export const asTrack = (m: TrackMeta): AsTrack => { const t = trust(m); return { id: m.id, bpm: m.bpm, camelot: m.camelot, bpmConf: m.bpmConf, bpmSure: t.bpmSure, keySure: t.keySure, level: levelOf(m), genre: m.genre?.name }; };

/** cost of playing b after a: tempo gap, key distance and energy jump. Lower is better. */
export function pairCost(a: AsTrack, b: AsTrack, ea: number, eb: number): number {
    const tempoOk = a.bpmSure !== false && b.bpmSure !== false;
    const pct = tempoOk && a.bpm > 0 && b.bpm > 0 ? Math.abs(b.bpm - a.bpm) / a.bpm * 100 : 8;
    const tempo = pct + (pct > 8 ? (pct - 8) * 2 : 0) + (pct > 25 ? 20 : 0);
    const d = a.keySure === false || b.keySure === false ? null : camelotDistance(a.camelot, b.camelot);
    const key = d === null ? 2 : d <= 1 ? d * 0.5 : 1 + (d - 1) * 1.5;
    return tempo + key + 2 * Math.abs(eb - ea);
}
/** the energy a set should have at relative position t (0 to 1): rise to a peak at 80%, then ease */
export const targetEnergy = (t: number) => (t <= 0.8 ? 0.3 + 0.6 * (t / 0.8) : 0.9 - 0.4 * ((t - 0.8) / 0.2));

function norm(tracks: AsTrack[]): number[] {
    const l = tracks.map((t) => t.level), lo = Math.min(...l), hi = Math.max(...l);
    return l.map((v) => (hi - lo < 1e-9 ? 0.5 : (v - lo) / (hi - lo)));
}
function total(order: number[], tr: AsTrack[], e: number[], energyOn: boolean): number {
    const n = order.length; let c = 0;
    for (let i = 0; i < n; i++) {
        if (i > 0) c += pairCost(tr[order[i - 1]], tr[order[i]], e[order[i - 1]], e[order[i]]);
        if (energyOn && n > 2) c += 3 * Math.abs(e[order[i]] - targetEnergy(i / (n - 1)));
    }
    return c;
}

/** Order tracks (indices into `tracks`). Greedy nearest-fit from several openers, then local improvement (reverse a stretch, move one track). No cap on size. */
export function orderSet(tracks: AsTrack[], opts: { opener?: number; openers?: number[] } = {}): number[] {
    const n = tracks.length; if (n <= 2) return tracks.map((_, i) => i);
    const e = norm(tracks), energyOn = true;
    const fixed = opts.opener !== undefined || (opts.openers !== undefined && opts.openers.length > 0);
    const starts = opts.opener !== undefined ? [opts.opener] : opts.openers && opts.openers.length ? opts.openers : (n <= 40 ? tracks.map((_, i) => i) : [...tracks.keys()].sort((x, y) => e[x] - e[y]).slice(0, n > 120 ? 3 : 12));
    let best: number[] = [], bestC = Infinity;
    for (const s of starts) {
        const used = new Array(n).fill(false); const o = [s]; used[s] = true;
        while (o.length < n) {
            const last = o[o.length - 1], i = o.length; let pick = -1, pc = Infinity;
            for (let j = 0; j < n; j++) if (!used[j]) { const c = pairCost(tracks[last], tracks[j], e[last], e[j]) + 3 * Math.abs(e[j] - targetEnergy(i / (n - 1))); if (c < pc) { pc = c; pick = j; } }
            used[pick] = true; o.push(pick);
        }
        let cur = total(o, tracks, e, energyOn), improved = true, passes = 0;
        const budget = n > 120 ? 2 : 25, win = n > 120 ? 24 : n;
        while (improved && passes++ < budget) {
            improved = false;
            for (let i = (fixed ? 1 : 0); i < n - 1; i++) for (let j = i + 1; j < Math.min(n, i + 1 + win); j++) {
                const r = o.slice(); for (let a = i, b = j; a < b; a++, b--) { const t = r[a]; r[a] = r[b]; r[b] = t; }
                const c = total(r, tracks, e, energyOn); if (c < cur - 1e-9) { cur = c; for (let k = 0; k < n; k++) o[k] = r[k]; improved = true; }
            }
            if (n <= 80) for (let i = (fixed ? 1 : 0); i < n; i++) for (let j = 0; j < n; j++) {
                if (i === j || (fixed && j === 0)) continue;
                const r = o.slice(); const [x] = r.splice(i, 1); r.splice(j, 0, x);
                const c = total(r, tracks, e, energyOn); if (c < cur - 1e-9) { cur = c; for (let k = 0; k < n; k++) o[k] = r[k]; improved = true; }
            }
        }
        if (cur < bestC) { bestC = cur; best = o.slice(); }
    }
    return best;
}

/** Set BPM = the median tempo of the tracks whose tempo is sure (one decimal), so the total stretch is smallest. With no list, or no sure tempo in it, the opener's own BPM; nothing usable: 120. */
export function setBpmFromFirst(first: { bpm: number; bpmSure?: boolean }, all?: { bpm: number; bpmSure?: boolean }[]): number {
    const r = (v: number) => Math.round(v * 10) / 10;
    const sure = (all ?? []).filter((t) => t.bpmSure !== false && t.bpm > 0).map((t) => t.bpm).sort((x, y) => x - y);
    if (sure.length) { const n = sure.length; return r(n % 2 ? sure[(n - 1) / 2] : (sure[n / 2 - 1] + sure[n / 2]) / 2); }
    return r(first.bpm > 0 ? first.bpm : 120);
}

/** What still blocks AUTO SET, and what it can run without.
 *  The beat side must be settled: a grid, or a grid that was tried and failed, with the drum check done. The key is not a
 *  blocker - without it a set can still be ordered and mixed, but no pitch shift can be chosen for that track, so
 *  harmonic protection is off for every pair that involves it. The row says so out loud instead of hiding the button. */
export function analysisGate(metas: { grid?: { drum_spans?: unknown } | null; gridFailed?: boolean; keyConf?: number }[]): { pendingBeats: number; noKey: number } {
    let pendingBeats = 0, noKey = 0;
    for (const m of metas) {
        if ((!m.grid && !m.gridFailed) || (!!m.grid && !m.grid.drum_spans)) pendingBeats++;
        if (m.keyConf === undefined) noKey++;
    }
    return { pendingBeats, noKey };
}

/** the smallest pitch shift of b, in semitones (0..6), after which b is harmonically compatible with a (same Camelot number, or one step on the wheel, A/B switch allowed). 0 = already compatible; null when a key is unknown.
 *  One semitone up moves a key 7 places round the Camelot wheel. The engine can shift by 2 at most (R28), so more than 2 is a warning. */
export function keyGapSemitones(a: string, b: string): number | null {
    const m = /^(\d{1,2})([AB])$/i.exec((b || '').trim()); if (!m || camelotDistance(a, b) === null && !/^(\d{1,2})([AB])$/i.test((a || '').trim())) return null;
    if (!/^(\d{1,2})([AB])$/i.test((a || '').trim())) return null;
    const n = +m[1], L = m[2].toUpperCase(); if (n < 1 || n > 12) return null;
    for (let s = 0; s <= 6; s++) for (const sg of s === 0 ? [1] : [1, -1]) {
        const n2 = ((((n - 1 + 7 * s * sg) % 12) + 12) % 12) + 1, d = camelotDistance(a, `${n2}${L}`);
        if (d !== null && d <= 1) return s;
    }
    return 6;
}
export const KEY_GAP_WARN = 2;

/** one plain sentence for why b follows a */
export function pairReason(a: AsTrack, b: AsTrack): string {
    const pct = a.bpm > 0 ? (b.bpm - a.bpm) / a.bpm * 100 : 0, kOk = a.keySure !== false && b.keySure !== false, d = kOk ? camelotDistance(a.camelot, b.camelot) : null;
    const tOk = a.bpmSure !== false && b.bpmSure !== false;
    const tempo = !tOk ? 'tempo not sure' : Math.abs(pct) < 1.5 ? 'same tempo' : `tempo ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct).toFixed(0)}%`;
    const key = d === null ? (kOk ? 'key unknown' : 'key not sure') : d === 0 ? `same key ${a.camelot}` : d === 1 ? `keys fit (${a.camelot} to ${b.camelot})` : `keys differ (${a.camelot} to ${b.camelot})`;
    const gap = kOk ? keyGapSemitones(a.camelot, b.camelot) : null;
    const warn = gap !== null && gap > KEY_GAP_WARN ? `, WARNING key gap ${gap} semitones (Key-Lock shifts at most 2)` : '';
    return `${tempo}, ${key}${warn}`;
}

/** the transition for one pair: the best-scoring position, plus the ready-made chain suggested by the two genres when one with the same length is available */
/** where a transition may sit in a track: the drum-backed spans (steady beats AND real kicks on them). Grids made before beatgrid-v4 only have the trusted beats. null = no grid at all. */
export function blendSpans(m: TrackMeta): { spans: TrustSpan[]; drums: boolean } | null {
    if (!m.grid) return null;
    return m.grid.drum_spans ? { spans: m.grid.drum_spans, drums: true } : { spans: trustedSpans(m.grid.beat_events), drums: false };
}
/** a plain crossfade (16 beats) that starts and ends inside drum-backed spans of both tracks: the latest such spot in A, the earliest in B. null when there is none. */
export function plainOnDrums(a: TrackMeta, b: TrackMeta, base: TransitionSpec): TransitionSpec | null {
    const sa = blendSpans(a), sb = blendSpans(b); if (!sa || !sb) return null;
    const beats = base.lengthBeats, lenA = beats * 60 / (a.bpm || 120), lenB = beats * 60 / (b.bpm || 120);
    let tA: number | null = null, tB: number | null = null;
    for (let i = sa.spans.length - 1; i >= 0 && tA === null; i--) { const s = sa.spans[i]; if (s.to - s.from >= lenA + 0.5) tA = s.to - lenA - 0.25; }
    for (let i = 0; i < sb.spans.length && tB === null; i++) { const s = sb.spans[i]; if (s.to - s.from >= lenB + 0.5) tB = s.from + 0.25; }
    if (tA === null || tB === null) return null;
    const startBeatA = Math.round((tA - a.firstBeat) * (a.bpm || 120) / 60), bInBeat = Math.max(0, Math.round((tB - b.firstBeat) * (b.bpm || 120) / 60));
    const aS = a.firstBeat + startBeatA * 60 / (a.bpm || 120), bS = b.firstBeat + bInBeat * 60 / (b.bpm || 120);
    if (!inTrusted(sa.spans, aS, aS + lenA) || !inTrusted(sb.spans, bS, bS + lenB)) return null;
    return { ...base, startBeatA, bInBeat };
}
/** the beat window for a blend of `beats` beats placed so the WHOLE window lies inside drum-backed (rhythm) spans of both tracks: the latest such spot in A, the earliest in B. null when either track has no span that long (golden rule). */
export function drumWindowBeats(a: TrackMeta, b: TrackMeta, beats: number): { startBeatA: number; bInBeat: number } | null {
    const sa = blendSpans(a), sb = blendSpans(b); if (!sa || !sb || !(a.bpm > 0) || !(b.bpm > 0)) return null;
    const lenA = beats * 60 / a.bpm, lenB = beats * 60 / b.bpm;
    let tA: number | null = null, tB: number | null = null;
    for (let i = sa.spans.length - 1; i >= 0 && tA === null; i--) { const s = sa.spans[i]; if (s.to - s.from >= lenA + 0.5) tA = s.to - lenA - 0.25; }
    for (let i = 0; i < sb.spans.length && tB === null; i++) { const s = sb.spans[i]; if (s.to - s.from >= lenB + 0.5) tB = s.from + 0.25; }
    if (tA === null || tB === null) return null;
    const startBeatA = Math.round((tA - a.firstBeat) * a.bpm / 60), bInBeat = Math.max(0, Math.round((tB - b.firstBeat) * b.bpm / 60));
    const aS = a.firstBeat + startBeatA * 60 / a.bpm, bS = b.firstBeat + bInBeat * 60 / b.bpm;
    if (!inTrusted(sa.spans, aS, aS + lenA) || !inTrusted(sb.spans, bS, bS + lenB)) return null;
    return { startBeatA, bInBeat };
}
/** R25: the fixed 32-bar blend (128 beats) placed so the WHOLE window lies inside drum-backed (rhythm) spans of both tracks. null when either track has no span that long (golden rule: then no 32-bar blend here). */
export function thirtyTwoBarOnDrums(a: TrackMeta, b: TrackMeta, base: TransitionSpec): TransitionSpec | null {
    const p = drumWindowBeats(a, b, BEATS_32); if (!p) return null;
    return apply32({ ...base, ...p, name: '32-bar blend' });
}
/** the transition for one pair. Golden rule (Ibrahim): a transition happens only where BOTH tracks have drums on the beat. When no such spot exists the pair gets a plain crossfade and the text says so. */
/** Ibrahim, Dec 1 8:10-8:11pm (voice): every transition is 64 bars, nothing else. A join is never shorter. When no 64-bar window lies inside drum-backed spans of both tracks, the 64 bars still go in:
 *  as late as A allows (A's last 256 beats), B from its first beat, and the text says it is NOT on drums. Only when A is shorter than 64 bars does the join shrink, and the text says so. */
export function forced64(a: TrackMeta, b: TrackMeta, base: TransitionSpec, why: string): { spec: TransitionSpec; what: string; onDrums: boolean | null } {
    const sa = blendSpans(a), sb = blendSpans(b), totA = a.bpm ? Math.floor((a.duration - a.firstBeat) / (60 / a.bpm)) : 0, totB = b.bpm ? Math.floor((b.duration - b.firstBeat) / (60 / b.bpm)) : 0;
    const startBeatA = Math.max(0, totA - BEATS_32), room = totA - startBeatA, onD = sa && sb ? false : null as boolean | null;
    const spec = apply32({ ...base, startBeatA, bInBeat: 0, name: '64-bar blend' });
    if (room >= BEATS_32 && totB >= BEATS_32) return { spec, what: `64-bar blend, NOT on drums: no 64-bar spot with drums on the beat in both tracks (${why}). Placed as late in the outgoing track as it allows.`, onDrums: onD };
    const L = Math.max(4, Math.min(BEATS_32, room, totB || BEATS_32));
    return { spec: { ...spec, lengthBeats: L, curves: { ...spec.curves, indep: undefined } }, what: `only ${Math.floor(L / 4)} bars: the outgoing track has no room for 64 (${why}). Pick a longer track.`, onDrums: onD };
}
/** the transition for one pair: always 64 bars (see forced64). On drums in both tracks when such a window exists. `mode` is kept for old callers and ignored. */
export function pairTransition(a: TrackMeta, b: TrackMeta, masterBpm: number, _mode?: string): { spec: TransitionSpec; what: string; onDrums: boolean | null } {
    void _mode;
    const base: TransitionSpec = { ...defaultSpec(a, b), masterBpm };
    if (!trust(a).bpmSure || !trust(b).bpmSure) return forced64(a, b, base, 'a tempo is not sure');
    const sa = blendSpans(a), sb = blendSpans(b);
    const t = sa && sb ? thirtyTwoBarOnDrums(a, b, base) : null;
    if (t) return { spec: { ...t, name: '64-bar blend', kindTitle: '64-bar blend' }, what: '64-bar blend placed where both tracks have drums', onDrums: true };
    return forced64(a, b, base, sa && sb ? 'no spot with drums in both tracks' : 'no trusted beat grid');
}

/** Largest stretch (percent) AUTO SET accepts without a warning: a track is played at Set BPM, so a track far from it is stretched a lot (draft limit, not tested by ear) */
export const MAX_STRETCH_PCT = 8;
/** Which tracks may open the set: only tracks whose (sure) tempo is within 6% of the median sure tempo, so one outlier cannot drag Set BPM away from the rest. Empty = no restriction. */
export function openerChoices(tracks: { bpm: number; bpmSure?: boolean }[]): number[] {
    const sure = tracks.map((t, i) => ({ i, b: t.bpm, ok: t.bpmSure !== false && t.bpm > 0 })).filter((x) => x.ok); if (sure.length < 3) return [];
    const m = [...sure].map((x) => x.b).sort((x, y) => x - y)[sure.length >> 1];
    const near = sure.filter((x) => Math.abs(x.b - m) / m <= 0.06).map((x) => x.i);
    return near.length ? near : [];
}
/** tracks that would be stretched more than MAX_STRETCH_PCT at this Set BPM */
export function bigStretches(tracks: { name: string; bpm: number; bpmSure?: boolean }[], setBpm: number): { name: string; bpm: number; pct: number }[] {
    return tracks.filter((t) => t.bpmSure !== false && t.bpm > 0 && setBpm > 0).map((t) => ({ name: t.name, bpm: t.bpm, pct: Math.abs(setBpm - t.bpm) / t.bpm * 100 })).filter((x) => x.pct > MAX_STRETCH_PCT);
}
