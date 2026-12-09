import { predictGenreML } from './genre_model';
// On-device genre estimate. No model and no service: a tag if the file has one, otherwise rules over measured tempo, kick pattern,
// onset density and low/mid/high balance. It is an estimate. Confidence says how clearly one family beats the next one.
export interface Genre { name: string; confidence: number; source: 'tag' | 'audio' }
export type Family = 'house' | 'techno' | 'trance' | 'drum and bass' | 'hip-hop' | 'dubstep' | 'pop';
export const FAMILIES: Family[] = ['house', 'techno', 'trance', 'drum and bass', 'hip-hop', 'dubstep', 'pop'];

/** family for a free-text genre name (tag or label), or null when it is not one we know */
export function familyOf(name: string | undefined): Family | null {
    const s = (name || '').toLowerCase();
    if (!s) return null;
    if (/drum\s*(and|&|n)\s*bass|\bdnb\b|\bd&b\b|jungle|liquid/.test(s)) return 'drum and bass';
    if (/dubstep|brostep|riddim|bass music|future bass|trap/.test(s) && !/hip/.test(s)) return 'dubstep';
    if (/hip[\s-]?hop|\brap\b|boom bap|r&b|rnb/.test(s)) return 'hip-hop';
    if (/trance|psy/.test(s)) return 'trance';
    if (/techno|minimal|hard\s*dance|industrial/.test(s)) return 'techno';
    if (/house|garage|disco|funky|afro|deep|electro/.test(s)) return 'house';
    if (/pop|dance|rock|indie|latin|reggaeton|soul|funk/.test(s)) return 'pop';
    return null;
}
/** ID3v1 numeric genre codes we can map to a family ("(17)" or "17" inside TCON) */
const ID3V1: Record<number, string> = { 7: 'Hip-Hop', 18: 'Techno', 10: 'New Age', 17: 'Rock', 13: 'Pop', 14: 'R&B', 15: 'Rap', 16: 'Reggae', 32: 'Classical', 24: 'Soundtrack', 25: 'Euro-Techno', 26: 'Ambient', 27: 'Trip-Hop', 35: 'House', 36: 'Game', 37: 'Sound Clip', 38: 'Gospel', 39: 'Noise', 40: 'AlternRock', 41: 'Bass', 42: 'Soul', 43: 'Punk', 47: 'Psychedelic', 50: 'Darkwave', 51: 'Techno-Industrial', 52: 'Electronic', 54: 'Eurodance', 55: 'Dream', 60: 'Top 40', 61: 'Christian Rap', 62: 'Pop/Funk', 63: 'Jungle', 67: 'Acid', 68: 'House', 71: 'Lo-Fi', 73: 'Psychedelic', 74: 'Acid Jazz', 78: 'Rock & Roll', 79: 'Hard Rock', 98: 'Club', 99: 'Dance', 100: 'Hip-Hop', 112: 'Club-House', 118: 'Hardcore', 119: 'Terror', 123: 'Acappella', 124: 'Euro-House', 125: 'Dance Hall', 127: 'Drum & Bass', 129: 'Trance', 130: 'Goa' };
export function cleanGenreTag(raw: string): string {
    let s = (raw || '').replace(/\0/g, '').trim();
    const m = /^\(?(\d{1,3})\)?$/.exec(s) || /^\((\d{1,3})\)/.exec(s);
    if (m) { const n = +m[1]; const rest = s.replace(/^\(\d{1,3}\)/, '').trim(); s = rest || ID3V1[n] || ''; }
    return s.slice(0, 60);
}
export function genreFromTag(raw: string | undefined): Genre | null {
    const s = cleanGenreTag(raw || ''); if (!s) return null;
    return { name: s, confidence: 0.9, source: 'tag' };
}

/** A genre estimate is shown only when it is this sure. On the FMA sample the model was 60.8% accurate at 0.65 confidence or above, on 20.5% of tracks, and close to noise below it, so a weaker guess is shown as nothing at all. */
export const GENRE_SHOW_MIN_CONFIDENCE = 0.65;
/** the genre worth showing, or undefined when the estimate is too weak to display (a file's own tag counts as sure) */
export function shownGenre(g?: Genre | null): Genre | undefined {
    if (!g || !g.name) return undefined;
    return g.confidence >= GENRE_SHOW_MIN_CONFIDENCE ? g : undefined;
}

const NEIGHBOURS: Array<[Family, Family]> = [['house', 'techno'], ['techno', 'trance'], ['house', 'trance'], ['hip-hop', 'dubstep'], ['hip-hop', 'pop'], ['house', 'pop'], ['drum and bass', 'dubstep']];
/** soft pick factor for A -> B: a bit above 1 for the same family, 1 for neighbours or unknown, a bit below 1 for different families. Never a hard filter. */
export function genreFactor(a?: Genre, b?: Genre): { factor: number; note: string | null } {
    const fa = familyOf(a?.name), fb = familyOf(b?.name); if (!a || !b || !fa || !fb) return { factor: 1, note: null };
    const c = Math.min(a.confidence, b.confidence);
    if (fa === fb) return { factor: 1 + 0.05 * c, note: `same genre (${fa}, estimate)` };
    if (NEIGHBOURS.some(([x, y]) => (x === fa && y === fb) || (x === fb && y === fa))) return { factor: 1, note: `close genres (${fa} / ${fb}, estimate)` };
    return { factor: 1 - 0.1 * c, note: `different genres (${fa} / ${fb}, estimate)` };
}

export interface GenreFeatures { bpm: number; fourFloor: number; backbeat: number; kickPerBeat: number; hatsPerBeat: number; onsetsPerBeat: number; low: number; mid: number; high: number; sustainLow: number }

const tri = (x: number, a: number, b: number, c: number, d: number) => x <= a || x >= d ? 0 : x < b ? (x - a) / (b - a) : x <= c ? 1 : (d - x) / (d - c);

/** features measured on the middle part of the track (up to 90 s), given the grid's tempo and first beat */
export function genreFeatures(x: Float32Array, sr: number, bpm: number, firstBeat: number): GenreFeatures | null {
    if (!(bpm > 40 && bpm < 240) || x.length < sr * 20) return null;
    const len = Math.min(x.length, Math.floor(sr * 90)), s0 = Math.max(0, Math.floor((x.length - len) / 2));
    const hop = 256, n = Math.floor(len / hop), fps = sr / hop;
    const aL = Math.exp(-2 * Math.PI * 150 / sr), aM = Math.exp(-2 * Math.PI * 2500 / sr);
    let l1 = 0, l2 = 0, l3 = 0;
    const eL = new Float32Array(n), eM = new Float32Array(n), eH = new Float32Array(n);
    for (let f = 0; f < n; f++) {
        let sl = 0, sm = 0, sh = 0; const o = s0 + f * hop;
        for (let i = 0; i < hop; i++) { const v = x[o + i]; l1 += (1 - aL) * (v - l1); l2 += (1 - aM) * (v - l2); const lo = l1, mi = l2 - l1, hi = v - l2; l3 = lo; sl += lo * lo; sm += mi * mi; sh += hi * hi; }
        eL[f] = Math.sqrt(sl / hop); eM[f] = Math.sqrt(sm / hop); eH[f] = Math.sqrt(sh / hop);
    }
    const flux = (e: Float32Array) => { const o = new Float32Array(n); for (let i = 2; i < n; i++) { const prev = Math.max(e[i - 1], e[i - 2]); o[i] = Math.max(0, e[i] - prev); } return o; };
    const fL = flux(eL), fM = flux(eM), fH = flux(eH);
    const mean = (a: Float32Array) => { let s = 0; for (const v of a) s += v; return s / a.length; };
    const tL = mean(eL), tM = mean(eM), tH = mean(eH), tot = tL + tM + tH || 1;
    // beat positions, by the grid; the window starts at s0 so shift the first beat into it
    const beat = 60 / bpm, t0 = s0 / sr; let fb = ((firstBeat - t0) % beat + beat) % beat;
    const nb = Math.floor((len / sr - fb) / beat) - 1; if (nb < 16) return null;
    const at = (f: Float32Array, t: number) => { const c = Math.round(t * fps); let m = 0; for (let k = -2; k <= 3; k++) { const v = f[c + k]; if (v > m) m = v; } return m; };
    const pos = (f: Float32Array, frac: number, mod: number, phase: number) => { let s = 0, c = 0; for (let b = 0; b < nb; b++) { if (mod && b % mod !== phase) continue; s += at(f, fb + (b + frac) * beat); c++; } return c ? s / c : 0; };
    // kick on each of the 4 beats of a bar: which of the 4 grid phases is the bar start is unknown, so use all four and take their spread
    const k4 = [0, 1, 2, 3].map((p) => pos(fL, 0, 4, p)), kOff = pos(fL, 0.5, 0, 0);
    const kMax = Math.max(...k4, 1e-9), kMin = Math.min(...k4);
    const fourFloor = kMin / kMax * Math.min(1, Math.min(...k4) / (mean(fL) * 6 + 1e-9));
    // backbeat: mid-band hits on two of the four beats (snare / clap) with the other two quiet
    const m4 = [0, 1, 2, 3].map((p) => pos(fM, 0, 4, p)); const ms = [...m4].sort((a, b) => b - a);
    const backbeat = ms[0] > 0 ? Math.max(0, (ms[1] - ms[2]) / ms[1]) * Math.min(1, ms[1] / (mean(fM) * 4 + 1e-9)) : 0;
    // kicks per beat: low-band flux peaks above a threshold
    const peaks = (f: Float32Array, k: number) => { const th = mean(f) * k; let c = 0, last = -99; const gap = Math.max(2, Math.round(fps * 0.06)); for (let i = 2; i < n - 1; i++) if (f[i] > th && f[i] >= f[i - 1] && f[i] >= f[i + 1] && i - last >= gap) { c++; last = i; } return c; };
    const secs = n / fps, beats = secs / beat;
    const kickPerBeat = peaks(fL, 3) / beats, hatsPerBeat = peaks(fH, 3) / beats, onsetsPerBeat = (peaks(fL, 3) + peaks(fM, 3) + peaks(fH, 3)) / beats;
    // sustained low end: low-band level during the quietest 30% of frames relative to its mean (808 / sub bass holds, a plain kick does not)
    const sorted = Float32Array.from(eL).sort(); const sustainLow = tL > 0 ? sorted[Math.floor(n * 0.3)] / tL : 0;
    void kOff; void l3;
    return { bpm, fourFloor, backbeat, kickPerBeat, hatsPerBeat, onsetsPerBeat, low: tL / tot, mid: tM / tot, high: tH / tot, sustainLow };
}

/** score each family 0..1 from the features. Pure rules, readable on purpose. */
export function scoreFamilies(f: GenreFeatures): Record<Family, number> {
    const b = f.bpm, half = b / 2, dbl = b * 2;
    const ff = Math.min(1, f.fourFloor * 1.6), notFf = 1 - ff;
    const midR = Math.max(0, Math.min(1, (f.mid - 0.25) / 0.15)); // how rich the mid-range is: pads and leads (trance) vs drums and bass only (techno)
    const out = {} as Record<Family, number>;
    out.house = tri(b, 108, 118, 128, 134) * (0.25 + 0.75 * ff) * (0.6 + 0.4 * Math.min(1, f.hatsPerBeat));
    out.techno = tri(b, 120, 128, 148, 158) * (0.25 + 0.75 * ff) * (0.4 + 0.6 * (1 - midR));
    out.trance = tri(b, 128, 134, 144, 152) * (0.25 + 0.75 * ff) * (0.4 + 0.6 * midR);
    out['drum and bass'] = Math.max(tri(b, 156, 168, 180, 192), tri(dbl, 156, 168, 180, 192) * 0.5) * (0.3 + 0.7 * notFf) * (0.5 + 0.5 * Math.min(1, f.onsetsPerBeat / 2));
    out['hip-hop'] = Math.max(tri(b, 64, 76, 100, 110), tri(half, 64, 76, 100, 110) * 0.8) * (0.3 + 0.7 * notFf) * (0.4 + 0.6 * Math.min(1, f.backbeat * 1.5 + 0.3));
    out.dubstep = Math.max(tri(b, 136, 140, 146, 152), tri(half, 66, 70, 73, 76) * 0.9) * (0.3 + 0.7 * notFf) * (0.4 + 0.6 * Math.min(1, f.sustainLow * 2 + f.low));
    out.pop = tri(b, 90, 100, 124, 132) * (0.3 + 0.7 * notFf) * 0.55;
    return out;
}

/** the estimate. null when no family is clear enough: a wrong label is worse than none. Confidence is capped at 0.7 for audio. */
export function analyseGenre(x: Float32Array, sr: number, bpm: number, firstBeat: number, bpmConf = 0.7): Genre | null {
    try {
        const f = genreFeatures(x, sr, bpm, firstBeat); if (!f) return null;
        const ml = predictGenreML(f, x, sr, bpmConf);
        if (ml && ml.label !== 'not sure') return { name: ml.name, confidence: ml.confidence, source: 'audio' };
        const sc = scoreFamilies(f); const r = FAMILIES.map((k) => [k, sc[k]] as [Family, number]).sort((p, q) => q[1] - p[1]);
        const [best, second] = [r[0], r[1]]; if (best[1] < 0.3) return null;
        const margin = best[1] - second[1]; const near = NEIGHBOURS.some(([p, q]) => (p === best[0] && q === second[0]) || (q === best[0] && p === second[0]));
        const confidence = Math.min(0.7, best[1] * Math.min(1, margin / (near ? 0.5 : 0.3)));
        if (confidence < 0.15) return null;
        return { name: best[0], confidence: +confidence.toFixed(2), source: 'audio' };
    } catch { return null; }
}
