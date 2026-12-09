import { describe, it, expect } from 'vitest';
import { render, meta, PLAN, SR } from './fixture';
import { buildAnalysisObject, generateAnalysisReport } from '../../src/engine/core/analysisobject';
import { mapTrack } from '../../src/engine/position';

// P2 publication: the structure the pipeline measures has to reach the analysis object, not stop inside position.ts.
describe('structure and per-bar energy reach the analysis object (SYNTHETIC audio)', () => {
    const { x, truth } = render(128);
    const m = meta(x);
    const o = buildAnalysisObject(m, SR);
    const mp = mapTrack(m)!;

    it('publishes a per-bar energy list with one value per bar', () => {
        expect(o.energy.value).not.toBeNull();
        expect(o.energy.value!.perBar.length).toBe(mp.bars.length);
        expect(o.energy.value!.perBar.every((v) => v >= 0 && v <= 1)).toBe(true);
    });

    it('publishes the section labels, in order, on phrase boundaries', () => {
        expect(o.structure.value).not.toBeNull();
        const v = o.structure.value!;
        expect(v.labelled).toBe(true);
        const seq = v.sections.map((s) => s.section);
        expect(seq[0]).toBe('intro');
        expect(seq).toContain('build');
        expect(seq).toContain('drop');
        expect(seq).toContain('breakdown');
        expect(seq[seq.length - 1]).toBe('outro');
        expect(v.sections.every((s) => s.bar % 8 === 0)).toBe(true);
        expect(v.sections.length).toBe(mp.phrases.length);
        // every ground-truth section start is a published section start
        for (const t of truth) expect(v.sections.some((s) => Math.abs(s.bar - t.bar) <= 8)).toBe(true);
    });

    it('says so in the plain-words report instead of claiming no labels', () => {
        const r = generateAnalysisReport(o);
        expect(r).toContain('0:intro');
        expect(r).not.toContain('no build/drop/breakdown labels');
    });
});
