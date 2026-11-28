import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { RULES, labelOf, labelText } from '../src/knowledge/rules';
import { BEAT_SOURCES } from '../src/knowledge/beatsources';
import { EQ_NOTES, EQ_SOURCE } from '../src/knowledge/eq';
import { BEAT_TRUST } from '../src/analysis/beattrust';
import { MAX_STRETCH_PCT, KEY_SURE } from '../src/engine/autoset';
describe('DJ rules in code', () => {
    const doc = readFileSync('docs/knowledge/DJ-RULES.md', 'utf8');
    it('every rule is in the doc and the doc names no unknown rule', () => {
        for (const r of RULES) expect(doc).toContain(r.id);
        for (const m of doc.matchAll(/^- (R\d+-[a-z-]+)/gm)) expect(RULES.some((r) => r.id === m[1])).toBe(true);
    });
    it('enforced rules point to real files', () => {
        for (const r of RULES.filter((x) => x.status === 'enforced')) {
            expect(r.source, r.id).toBeTruthy(); expect(r.test, r.id).toBeTruthy();
            for (const f of (r.source || '').match(/src\/[\w/.-]+\.tsx?/g) || []) expect(existsSync(f), r.id + ' ' + f).toBe(true);
            for (const f of (r.test || '').match(/tests\/[\w.-]+\.ts/g) || []) expect(existsSync(f), r.id + ' ' + f).toBe(true);
        }
    });
    it('values listed are the live constants', () => {
        expect(RULES.find((r) => r.id === 'R4-beat-trust')!.values!.BEAT_TRUST).toBe(BEAT_TRUST);
        expect(RULES.find((r) => r.id === 'R6-stretch-limit')!.values!.MAX_STRETCH_PCT).toBe(MAX_STRETCH_PCT);
        expect(RULES.find((r) => r.id === 'R3-labels')!.values!.KEY_SURE).toBe(KEY_SURE);
    });
    it('labels: unknown confidence is NOT SURE', () => {
        expect(labelOf(undefined)).toBe('not sure'); expect(labelOf(0.8)).toBe('sure'); expect(labelOf(0.5)).toBe('check'); expect(labelOf(0.1)).toBe('not sure'); expect(labelText('not sure')).toBe('NOT SURE');
    });
    it('every rule is mandatory and says why', () => { for (const r of RULES) { expect(r.mandatory).toBe(true); expect(r.why.length, r.id).toBeGreaterThan(10); } });
    it('every rule not fully built says what is missing', () => { for (const r of RULES.filter((x) => x.status !== 'enforced')) expect(r.gap, r.id).toBeTruthy(); });
    it('EQ notes keep their source and the doc names it', () => { expect(EQ_SOURCE).toContain('sonarworks.com'); expect(doc).toContain(EQ_SOURCE); for (const n of EQ_NOTES) { expect(n.fromArticle.length).toBeGreaterThan(20); expect(n.useHere.length).toBeGreaterThan(20); } });
    it('beat sources keep their URL and say what is used', () => { for (const b of BEAT_SOURCES) { expect(b.url).toMatch(/^https:\/\//); expect(b.says.length).toBeGreaterThan(30); expect(b.usedHere.length).toBeGreaterThan(20); } });
});
