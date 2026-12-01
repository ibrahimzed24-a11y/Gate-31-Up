// Key classification: 24 hypotheses (12 tonics x major/minor) scored with rotation-tied learned profiles, then a calibrated confidence.
import { extractKeyFeatures, fold12, tuningOffset, type KeyFeatures } from './chroma';
import { KEY_MODEL, type KeyModel } from './model';

export const PITCH_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
export type Mode = 'major' | 'minor';
/** Camelot wheel number for the major key with this tonic (C = 8B) and for the minor key (A minor = 8A) */
const CAM_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
const CAM_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];
export const camelotOf = (tonic: number, mode: Mode) => (mode === 'major' ? CAM_MAJOR[tonic] + 'B' : CAM_MINOR[tonic] + 'A');

export interface KeyCandidate { tonic: number; mode: Mode; name: string; camelot: string; prob: number }
export interface KeyResult {
    /** null when the audio carries no usable key evidence (silence, bare sub-bass, noise): never a guessed key */
    key: KeyCandidate | null;
    /** calibrated probability that `key` is exactly right, measured on the GiantSteps key set (see KEY_MODEL.calibration). 0 when key is null. */
    confidence: number;
    /** 'sure' >= model.sureAt, 'check' >= model.checkAt, otherwise 'not sure' (key still returned when evidence exists) */
    verdict: 'sure' | 'check' | 'not sure' | 'no key';
    alternatives: KeyCandidate[];
    tuningCents: number;
    /** why the result looks the way it does, for the readout */
    evidence: { reason: string; segmentAgreement: number; tonalRatio: number; peaksPerFrame: number; energyAbove100: number; voicedFrames: number };
    modelVersion: string;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** log-odds scores for the 24 hypotheses, index = mode*12 + tonic (0 major, 1 minor) */
export function scoreHypotheses(all12: readonly number[], bass12: readonly number[], m: KeyModel): number[] {
    const s = new Array(24).fill(0);
    for (let mode = 0; mode < 2; mode++) for (let t = 0; t < 12; t++) {
        let v = m.bias[mode];
        for (let i = 0; i < 12; i++) v += m.W[mode][i] * all12[(i + t) % 12] * 12 + m.V[mode][i] * bass12[(i + t) % 12] * 12;
        s[mode * 12 + t] = v;
    }
    return s;
}
export const softmax = (s: readonly number[]) => { const mx = Math.max(...s); const e = s.map((v) => Math.exp(v - mx)); const z = e.reduce((a, b) => a + b, 0); return e.map((v) => v / z); };

export interface Folded { all12: number[]; bass12: number[]; tune: number }
export function foldFeatures(f: KeyFeatures): Folded {
    const tune = tuningOffset(f.all);
    return { all12: fold12(f.all, tune), bass12: fold12(f.bass, tune), tune };
}

/** confidence inputs shared by training and inference */
export function confidenceInputs(f: KeyFeatures, p: readonly number[], segAgree: number): number[] {
    const sorted = [...p].sort((a, b) => b - a);
    const ent = -p.reduce((a, v) => a + (v > 1e-12 ? v * Math.log(v) : 0), 0) / Math.log(24);
    return [Math.log(sorted[0] / (1 - Math.min(sorted[0], 1 - 1e-9))), Math.log((sorted[0] + 1e-9) / (sorted[1] + 1e-9)), segAgree, f.tonalRatio, 1 - ent];
}
export function calibrate(x: readonly number[], m: KeyModel): number {
    let z = m.calibration.b; for (let i = 0; i < x.length; i++) z += m.calibration.w[i] * x[i];
    return sigmoid(z);
}

/** top-level: analyse samples at any sample rate */
export function detectKey(samples: Float32Array, sampleRate: number, model: KeyModel = KEY_MODEL): KeyResult {
    return keyFromFeatures(extractKeyFeatures(samples, sampleRate), model);
}

export function keyFromFeatures(f: KeyFeatures, model: KeyModel = KEY_MODEL): KeyResult {
    const g = model.gate;
    const base = { alternatives: [] as KeyCandidate[], tuningCents: 0, modelVersion: model.version };
    const ev = (reason: string, seg = 0) => ({ reason, segmentAgreement: seg, tonalRatio: f.tonalRatio, peaksPerFrame: f.peaksPerFrame, energyAbove100: f.energyAbove100, voicedFrames: f.voicedFrames });
    if (f.voicedFrames < g.minVoicedFrames) return { ...base, key: null, confidence: 0, verdict: 'no key', evidence: ev('too short or silent') };
    if (f.energyAbove100 < g.minEnergyAbove100) return { ...base, key: null, confidence: 0, verdict: 'no key', evidence: ev('no pitched content above 100 Hz (sub-bass only)') };
    if (f.peaksPerFrame < g.minPeaksPerFrame) return { ...base, key: null, confidence: 0, verdict: 'no key', evidence: ev('too few spectral peaks to hold a key') };
    if (f.tonalRatio < g.minTonalRatio) return { ...base, key: null, confidence: 0, verdict: 'no key', evidence: ev('noise-like spectrum, no tonal content') };
    const { all12, bass12, tune } = foldFeatures(f);
    const p = softmax(scoreHypotheses(all12, bass12, model));
    const order = p.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
    const cand = ([v, i]: readonly [number, number]): KeyCandidate => { const mode: Mode = i >= 12 ? 'minor' : 'major', t = i % 12; return { tonic: t, mode, name: `${PITCH_NAMES[t]} ${mode}`, camelot: camelotOf(t, mode), prob: v }; };
    // stability: how many equal segments of the track pick the same key, using the whole-track tuning
    let agree = 0, used = 0;
    for (const seg of f.segments) {
        if (seg.every((v) => v === 0)) continue;
        const ps = scoreHypotheses(fold12(seg, tune), bass12, model); const bi = ps.indexOf(Math.max(...ps)); used++; if (bi === order[0][1]) agree++;
    }
    const segAgree = used ? agree / used : 0;
    const confidence = calibrate(confidenceInputs(f, p, segAgree), model);
    const verdict = confidence >= model.sureAt ? 'sure' : confidence >= model.checkAt ? 'check' : 'not sure';
    return {
        key: cand(order[0]), confidence, verdict, alternatives: order.slice(1, 4).map(cand), tuningCents: Math.round(tune * 33.3),
        evidence: ev(verdict === 'not sure' ? 'weak or conflicting key evidence' : 'tonal evidence found', segAgree), modelVersion: model.version,
    };
}

/** parse a label like "Db minor", "F# major" or a Camelot code ("8A") into tonic and mode */
export function parseKey(label: string): { tonic: number; mode: Mode } | null {
    const t = label.trim();
    const cam = /^(\d{1,2})([AB])$/i.exec(t);
    if (cam) { const n = +cam[1], mode: Mode = cam[2].toUpperCase() === 'A' ? 'minor' : 'major'; const tab = mode === 'major' ? CAM_MAJOR : CAM_MINOR; const i = tab.indexOf(n); return i < 0 ? null : { tonic: i, mode }; }
    const m = /^([A-Ga-g])([#b♯♭]?)\s*(major|minor|maj|min|m)?$/.exec(t);
    if (!m) return null;
    const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase() as 'C'];
    const acc = m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0;
    const mode: Mode = /^(minor|min|m)$/.test(m[3] || '') ? 'minor' : 'major';
    return { tonic: (base + acc + 12) % 12, mode };
}

/** MIREX weighted score for one estimate against one reference: exact 1, fifth 0.5, relative 0.3, parallel 0.2 */
export function mirexScore(est: { tonic: number; mode: Mode }, ref: { tonic: number; mode: Mode }): { score: number; kind: 'exact' | 'fifth' | 'relative' | 'parallel' | 'other' } {
    if (est.tonic === ref.tonic && est.mode === ref.mode) return { score: 1, kind: 'exact' };
    if (est.mode === ref.mode && ((est.tonic - ref.tonic + 12) % 12 === 7 || (ref.tonic - est.tonic + 12) % 12 === 7)) return { score: 0.5, kind: 'fifth' };
    const relOf = (k: { tonic: number; mode: Mode }) => (k.mode === 'major' ? (k.tonic + 9) % 12 : (k.tonic + 3) % 12);
    if (est.mode !== ref.mode && relOf(ref) === est.tonic) return { score: 0.3, kind: 'relative' };
    if (est.tonic === ref.tonic && est.mode !== ref.mode) return { score: 0.2, kind: 'parallel' };
    return { score: 0, kind: 'other' };
}
