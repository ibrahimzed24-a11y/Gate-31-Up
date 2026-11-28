import type { CurvePoint, DeckCurves, TransitionCurves, TransitionSpec } from './studio';
// R25 The 32-bar transition (Ibrahim, 12:05am, WhatsApp via the parent). Fixed length: 32 bars = 128 beats, never shorter.
//  Bars 1-16:  track 2 starts on its first beat, its LOW closed, its volume rises gradually; at bar 16 both play, track 1 at full, track 2 at full volume with its low still closed.
//  Bars 17-32: track 1's mids and highs close gradually, fully closed by the end of bar 32.
//  Last beat of bar 32: lows swap: track 1 low closes, track 2 low opens.
// Judgement calls (his words leave them open, marked): the volume ramp and the close-down use a smooth S-curve; "closed" = -40 dB (the app's existing low-kill level); the swap is a 1/16-beat ramp starting at the START of the last beat of bar 32 (beat 127 of 128).
// Golden rule is NOT relaxed here: the whole 128-beat window must sit inside drum-backed spans of both tracks (see plainOnDrums / thirtyTwoBarOnDrums in autoset.ts).
export const BARS_32 = 32, BEATS_32 = BARS_32 * 4, CLOSED_DB = -40, SWAP_BEAT_32 = BEATS_32 - 1, SWAP_RAMP_BEATS = 1 / 16;
const ss = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
const per = (f: (b: number) => number): CurvePoint[] => Array.from({ length: BEATS_32 + 1 }, (_, b) => ({ beat: b, v: Math.round(f(b) * 1000) / 1000 }));
export function deckCurves32(swapBeat: number = SWAP_BEAT_32, closeStart: number = 64, bLiftDb: number = 0): DeckCurves {
    const flat = (v: number) => per(() => v);
    const swapDown: CurvePoint[] = [{ beat: 0, v: 0 }, { beat: swapBeat, v: 0 }, { beat: swapBeat + SWAP_RAMP_BEATS, v: CLOSED_DB }, { beat: BEATS_32, v: CLOSED_DB }];
    const swapUp: CurvePoint[] = [{ beat: 0, v: CLOSED_DB }, { beat: swapBeat, v: CLOSED_DB }, { beat: swapBeat + SWAP_RAMP_BEATS, v: 0 }, { beat: BEATS_32, v: 0 }];
    const lift = per((b) => bLiftDb * Math.min(ss((b - 64) / 16), 1 - ss((b - 112) / 16)));
    const close = per((b) => (b <= closeStart ? 0 : CLOSED_DB * ss((b - closeStart) / (BEATS_32 - closeStart))));
    return { gainA: flat(1), gainB: per((b) => ss(b / 64)), eqA: { low: swapDown, mid: close, high: close.map((p) => ({ ...p })) }, eqB: { low: swapUp, mid: lift, high: lift.map((p) => ({ ...p })) } };
}
/** curves for a 32-bar blend. The old coupled lanes are filled with a harmless even blend so any screen that still reads them shows something sensible. */
export function curves32(): TransitionCurves {
    const lin = per((b) => b / BEATS_32);
    return { xfade: lin, eqLow: lin.map((p) => ({ ...p })), eqMid: lin.map((p) => ({ ...p })), eqHigh: lin.map((p) => ({ ...p })), filter: per(() => 0), indep: deckCurves32() };
}
/** write the 32-bar rule into a transition: fixed length, own lanes, no effect blocks, no coupled bass swap, no phrase gate */
export function apply32(spec: TransitionSpec): TransitionSpec {
    return { ...spec, lengthBeats: BEATS_32, slideBeats: 0, plugins: [], curves: curves32(), bassSwapBeat: undefined, ...({ gateHighs: false } as object), name: spec.name, kindTitle: '32-bar blend', loudnessMatch: true };
}


// $$ R27 No dip, one track always carries (Ibrahim, 1:34am, after hearing pair 3: the last ~15 s went quiet because A's mids and highs had closed while B's bass was still closed).
// The rule: the summed level of the blend never falls more than DIP_MAX_DB under the level it has when both tracks are in (bar 17). The 32-bar shape stays, but the bass
// swap moves EARLIER than the last beat when the two tracks' own sound needs it. The level is predicted from each track's real bass / non-bass energy beat by beat
// (a model: band powers add, the lanes scale them), then the swap beat is the latest one that keeps the predicted level inside the limit.
export const DIP_MAX_DB = 3;
export interface BeatBands { low: number[]; mid: number[]; high: number[] }
/** mean-square energy per beat in the app's three EQ bands (low below ~250 Hz, high above ~4 kHz, mid = the rest), from n beats starting at tStart (source seconds; beat = beatSec source seconds) */
export function bandsPerBeat(buf: AudioBuffer, tStart: number, beatSec: number, n: number): BeatBands {
    const sr = buf.sampleRate, x = buf.getChannelData(0), aL = 1 - Math.exp(-2 * Math.PI * 575 / sr), aH = 1 - Math.exp(-2 * Math.PI * Math.min(4000, sr * 0.45) / sr), low: number[] = [], mid: number[] = [], high: number[] = [];
    let l1 = 0, l2 = 0, l3 = 0, l4 = 0, h1 = 0, h2 = 0;
    for (let b = 0; b < n; b++) {
        const i0 = Math.max(0, Math.floor((tStart + b * beatSec) * sr)), i1 = Math.min(x.length, Math.floor((tStart + (b + 1) * beatSec) * sr)); let el = 0, eh = 0, et = 0, c = 0;
        for (let i = i0; i < i1; i++) { l1 += aL * (x[i] - l1); l2 += aL * (l1 - l2); l3 += aL * (l2 - l3); l4 += aL * (l3 - l4); h1 += aH * (x[i] - h1); h2 += aH * (h1 - h2); const hp = x[i] - h2; el += l4 * l4; eh += hp * hp; et += x[i] * x[i]; c++; }
        const L = c ? el / c : 0, H = c ? eh / c : 0, T = c ? et / c : 0; low.push(L); high.push(H); mid.push(Math.max(T * 0.05, T - L - H));
    }
    return { low, mid, high };
}
const pw = (db: number) => Math.pow(10, db / 10);
const lerp = (pts: CurvePoint[], b: number) => { if (b <= pts[0].beat) return pts[0].v; for (let i = 1; i < pts.length; i++) if (b <= pts[i].beat) { const p = pts[i - 1], q = pts[i], u = q.beat === p.beat ? 1 : (b - p.beat) / (q.beat - p.beat); return p.v + (q.v - p.v) * u; } return pts[pts.length - 1].v; };
/** predicted summed level (mean-square) at every beat of the blend for these lanes */
export function predictedLevel(d: DeckCurves, A: BeatBands, B: BeatBands, bTrimDb = 0): number[] {
    const out: number[] = [];
    for (let b = 0; b < BEATS_32; b++) {
        const m = b + 0.5, gA = lerp(d.gainA, m) ** 2, gB = lerp(d.gainB, m) ** 2;
        const pa = gA * (A.low[b] * pw(lerp(d.eqA.low, m)) + A.mid[b] * pw(lerp(d.eqA.mid, m)) + A.high[b] * pw(lerp(d.eqA.high, m)));
        const pb = pw(bTrimDb) * gB * (B.low[b] * pw(lerp(d.eqB.low, m)) + B.mid[b] * pw(lerp(d.eqB.mid, m)) + B.high[b] * pw(lerp(d.eqB.high, m)));
        out.push(pa + pb);
    }
    return out;
}
/** worst drop in dB after bar 17 (beat 64) against the level at bar 17, smoothed over one bar so a single quiet beat does not count */
export function worstDipDb(level: number[]): number {
    const bar = (b0: number) => level.slice(b0, b0 + 4).reduce((s, v) => s + v, 0) / 4, ref = bar(60) || 1e-12; let worst = 0;
    for (let b = 64; b + 4 <= BEATS_32; b += 2) worst = Math.min(worst, 10 * Math.log10((bar(b) + 1e-12) / ref));
    return worst;
}
/** pick how the hand-over runs. Preferred: the plain R25 shape (A's mids/highs start closing at bar 17, bass swap on the last beat). If the predicted level dips more than DIP_MAX_DB,
 *  the bass swap moves earlier and A's mids/highs hold until the swap, then fade, so A carries the sound until B's bass is in. Latest swap and earliest close start that fit win;
 *  if nothing fits, the smallest dip. */
export function chooseHandover(A: BeatBands, B: BeatBands, bTrimDb = 0): { swapBeat: number; closeStart: number; bLiftDb: number; dipDb: number; ok: boolean } {
    let best = { swapBeat: SWAP_BEAT_32, closeStart: 64, bLiftDb: 0, dipDb: -Infinity, ok: false };
    for (const lift of BLIFTS) for (let s = SWAP_BEAT_32; s >= 64; s -= 4) for (let c = 64; c <= s; c += 4) {
        const dip = worstDipDb(predictedLevel(deckCurves32(s, c, lift), A, B, bTrimDb));
        if (dip >= -DIP_MAX_DB) return { swapBeat: s, closeStart: c, bLiftDb: lift, dipDb: dip, ok: true };
        if (dip > best.dipDb) best = { swapBeat: s, closeStart: c, bLiftDb: lift, dipDb: dip, ok: false };
    }
    return best;
}
/** how far B's mids and highs may be lifted while A is thin: 0, 3, 6 dB, smallest first (a lift is the last resort, after moving the swap) */
export const BLIFTS = [0, 3, 6];
export const chooseSwapBeat = chooseHandover;
/** the static trim the loudness helper gives B (A's and B's first 16 s of the blend matched, -9..+6 dB), predicted from the band energies */
export function predictedTrimDb(A: BeatBands, B: BeatBands): number {
    const m = (x: BeatBands) => { let t = 0; for (let b = 0; b < 32; b++) t += x.low[b] + x.mid[b] + x.high[b]; return t / 32 + 1e-12; };
    return Math.max(-9, Math.min(6, 10 * Math.log10(m(A) / m(B))));
}
/** apply R27 to a 32-bar transition using the two decoded tracks; any other transition is returned unchanged */
export function fitLevel32(spec: TransitionSpec, A: { buf: AudioBuffer; meta: { bpm: number; firstBeat: number; duration: number } }, B: { buf: AudioBuffer; meta: { bpm: number; firstBeat: number; duration: number } }): TransitionSpec {
    if (!spec.curves.indep || spec.lengthBeats !== BEATS_32 || (globalThis as { __g31nolevelfit?: boolean }).__g31nolevelfit) return spec;
    const bl = 60 / spec.masterBpm, rA = A.meta.bpm > 0 ? spec.masterBpm / A.meta.bpm : 1, rB = B.meta.bpm > 0 ? spec.masterBpm / B.meta.bpm : 1;
    const tA = A.meta.firstBeat + spec.startBeatA * (A.meta.bpm > 0 ? 60 / A.meta.bpm : bl), tB = B.meta.firstBeat + spec.bInBeat * (B.meta.bpm > 0 ? 60 / B.meta.bpm : bl);
    const a = bandsPerBeat(A.buf, tA, bl * rA, BEATS_32), b = bandsPerBeat(B.buf, tB, bl * rB, BEATS_32), trim = predictedTrimDb(a, b), pick = chooseHandover(a, b, trim);
    return { ...spec, curves: { ...spec.curves, indep: deckCurves32(pick.swapBeat, pick.closeStart, pick.bLiftDb) } };
}
