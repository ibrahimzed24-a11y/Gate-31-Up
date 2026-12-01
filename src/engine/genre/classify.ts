// Genre classification: linear softmax over standardised audio features -> structured, explainable result (primary, secondary, subgenre, confidences, characteristics, evidence).
import { extractGenreFeatures, GENRE_FEATURE_VERSION, type GenreFeatures } from './features';
import { GENRE_MODEL } from './model';
import type { GenreModel } from './model';
import { byId, FAMILY_NAMES, LEGACY_FAMILY, type FamilyId } from './taxonomy';

export interface GenreRef { id: string; name: string; confidence: number }
export interface GenreAnalysis {
    genre: {
        /** null when the model cannot give any answer (clip too short, no model); never a guess */
        primary: (GenreRef & { family: FamilyId; familyName: string; legacyFamily: string | null }) | null;
        /** other genres the audio also resembles (hybrid tracks) */
        secondary: GenreRef[];
        /** the sub-genre is the primary leaf id; `family` is the parent in the taxonomy */
        subgenre: { id: string; name: string } | null;
        /** share of probability on genres of the primary's family: how sure the family is even when the leaf is not */
        familyConfidence: number;
        verdict: 'sure' | 'check' | 'not sure' | 'unavailable'; /* 'unavailable' also means: audio outside what the model was trained on */
        /** descriptive tags from measured features, with the values behind them. Not validated against labels. */
        characteristics: string[];
        /** the features that moved the decision most, with measured values */
        evidence: { feature: string; value: number; effect: number }[];
        classificationVersion: string;
    };
    measured: { bpm: number; tempoStrength: number };
}
const softmax = (s: number[]) => { const m = Math.max(...s), e = s.map((v) => Math.exp(v - m)), z = e.reduce((a, b) => a + b, 0); return e.map((v) => v / z); };

export function describe(st: Record<string, number>): string[] {
    const t: string[] = [];
    if (st['ac_low_1.00'] > 0.45 && st['ac_low_0.50'] < st['ac_low_1.00']) t.push('four_on_the_floor');
    if (st['ac_all_0.75'] > 0.25 || st['ac_all_0.67'] > 0.3) t.push('syncopated');
    if (st.lowShare > 0.7) t.push('bass_heavy');
    if (st.highShare > 0.04 && st.centroidMean > 2.5) t.push('bright');
    if (st.centroidMean < 1.3) t.push('dark');
    if (st.lowSustain > 0.6) t.push('sustained_sub');
    if (st.rmsCv < 0.25) t.push('steady_energy'); else if (st.rmsCv > 0.6) t.push('dynamic');
    if (st.flatnessMean < 0.002) t.push('tonal');
    if (st.log2bpm > Math.log2(160 / 125)) t.push('fast'); else if (st.log2bpm < Math.log2(100 / 125)) t.push('slow');
    return t;
}

export function classifyFeatures(f: GenreFeatures, model: GenreModel | null = GENRE_MODEL): GenreAnalysis {
    const measured = { bpm: f.bpm, tempoStrength: f.tempoStrength };
    const none = (): GenreAnalysis => ({ genre: { primary: null, secondary: [], subgenre: null, familyConfidence: 0, verdict: 'unavailable', characteristics: describe(f.stats), evidence: [], classificationVersion: model?.version ?? 'none' }, measured });
    if (!model) return none();
    if (model.featureVersion !== GENRE_FEATURE_VERSION || model.featureNames.length !== f.values.length) throw new Error('genre model and feature extractor versions differ');
    const z = f.values.map((v, i) => Math.max(-6, Math.min(6, (v - model.mean[i]) / (model.sd[i] || 1))));
    // out-of-distribution guard: the model only knows full-band music. If the track's features sit outside the range seen in training, abstain instead of guessing.
    const meanAbsZ = z.reduce((a, v) => a + Math.abs(v), 0) / z.length, outFrac = z.filter((v) => Math.abs(v) > 4).length / z.length;
    const fullBand = f.stats.midShare + f.stats.highShare >= 0.02;
    if (meanAbsZ > model.ood.meanAbsZ || outFrac > model.ood.outFrac || !fullBand) { const r = none(); r.genre.evidence = [{ feature: !fullBand ? 'midShare+highShare' : meanAbsZ > model.ood.meanAbsZ ? 'meanAbsZ' : 'outFrac', value: +(!fullBand ? f.stats.midShare + f.stats.highShare : meanAbsZ > model.ood.meanAbsZ ? meanAbsZ : outFrac).toFixed(3), effect: 0 }]; return r; }
    const logits = model.W.map((w, c) => model.b[c] + w.reduce((a, wi, i) => a + wi * z[i], 0));
    const p = softmax(logits.map((l) => l / model.temperature));
    const order = p.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
    const top = order[0], id = model.classes[top[1]], node = byId(id)!;
    const verdict = top[0] >= model.sureAt ? 'sure' : top[0] >= model.checkAt ? 'check' : 'not sure';
    const famP = model.classes.reduce((a, c, i) => a + (byId(c)?.family === node.family ? p[i] : 0), 0);
    const runner = order[1][1];
    const contrib = z.map((zi, i) => ({ feature: model.featureNames[i], value: f.values[i], effect: (model.W[top[1]][i] - model.W[runner][i]) * zi })).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect)).slice(0, 4).map((e) => ({ ...e, effect: +e.effect.toFixed(3), value: +e.value.toFixed(4) }));
    return {
        genre: {
            primary: { id, name: node.name, confidence: +top[0].toFixed(3), family: node.family, familyName: FAMILY_NAMES[node.family], legacyFamily: LEGACY_FAMILY[id] ?? null },
            secondary: order.slice(1, 4).filter(([v]) => v >= model.secondaryAt).map(([v, i]) => ({ id: model.classes[i], name: byId(model.classes[i])!.name, confidence: +v.toFixed(3) })),
            subgenre: { id, name: node.name }, familyConfidence: +famP.toFixed(3), verdict, characteristics: describe(f.stats), evidence: contrib, classificationVersion: model.version,
        },
        measured,
    };
}
export function analyseGenre(samples: Float32Array, sampleRate: number, model: GenreModel | null = GENRE_MODEL): GenreAnalysis | null {
    const f = extractGenreFeatures(samples, sampleRate); return f ? classifyFeatures(f, model) : null;
}
