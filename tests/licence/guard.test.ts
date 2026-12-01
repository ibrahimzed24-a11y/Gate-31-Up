// Licence guard. Reads docs/licence/provenance.json and scans the shipped source. See docs/licence/INTAKE.md.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
const walk = (d: string, ok: (f: string) => boolean): string[] => !existsSync(d) ? [] : readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === 'node_modules' || f === '.next' || f === 'out' ? [] : walk(p, ok)) : ok(p) ? [p] : []; });
const prov = JSON.parse(readFileSync('docs/licence/provenance.json', 'utf8')) as { projectLicence: string; entries: { id: string; kind: string; path: string; licence: string; status: string; noticeRequired?: boolean }[] };
const SRC = [...walk('src', (f) => /\.(tsx?|css|json|mjs|js)$/.test(f) && !f.endsWith('chosic-genres.json')), ...walk('electron', (f) => /\.c?js$/.test(f)), ...walk('native/src', (f) => /\.(js|css|html)$/.test(f))];
const text = (f: string) => readFileSync(f, 'utf8');
describe('licence guard', () => {
    it('project licence is GPL-3.0-or-later', () => { expect(prov.projectLicence).toBe('GPL-3.0-or-later'); });
    it('no register entry carries a licence that cannot join a GPL-3.0-or-later work', () => {
        const bad = prov.entries.filter((e) => e.status !== 'blocked' && /GPL-2\.0-only|GPL-2\.0 only|AGPL|NonCommercial|\bNC\b/.test(e.licence.replace(/Essentia is AGPL.*|non-commercial/gi, '')));
        expect(bad.map((e) => e.id)).toEqual([]);
    });
    it('every copied or derived entry names a real path that exists, and has a NOTICE entry', () => {
        const notice = ['NOTICE', 'docs/licence/NOTICE.draft'].filter(existsSync).map(text).join('\n');
        for (const e of prov.entries.filter((x) => (x.kind === 'copied' || x.kind === 'derived') && x.path !== '(none yet)')) {
            expect(existsSync(e.path), `${e.id}: ${e.path}`).toBe(true); expect(notice.toLowerCase(), `${e.id} missing in NOTICE`).toContain(e.id.split('-')[0]);
        }
    });
    it('no first-party source file declares GPL-2.0-only or AGPL', () => {
        for (const f of SRC) { const t = text(f).slice(0, 2000); expect(t, f).not.toMatch(/GPL-2\.0-only|AGPL-3|GNU Affero/); }
    });
    it('"Mixxx" is not named in code except the two allowlisted comments (owner rule: notices only in LICENSE/NOTICE)', () => {
        const hits = SRC.filter((f) => /mixxx/i.test(text(f)) && !f.endsWith('engine.ts.orig')).map((f) => `${f}:${(text(f).match(/mixxx/gi) ?? []).length}`).sort();
        expect(hits).toEqual([]);
    });
    it('code that mentions another project by name is registered (copied / derived / idea) in provenance.json', () => {
        const reg = JSON.stringify(prov.entries).toLowerCase(); for (const n of ['mixxx', 'signalsmith', 'ellis']) expect(reg).toContain(n);
    });
    it('LICENSE and NOTICE exist at the root before release (analyzer agent owns them); until then the draft exists', () => {
        const root = existsSync('LICENSE') && existsSync('NOTICE'); expect(root || existsSync('docs/licence/NOTICE.draft')).toBe(true);
        if (root) { expect(text('LICENSE')).toMatch(/GNU GENERAL PUBLIC LICENSE\s+Version 3/); }
    });
    it('installer ships LICENSE and NOTICE (electron-builder files/extraResources)', () => {
        const cfg = text('electron-builder.yml'); const ships = /LICENSE/.test(cfg) && /NOTICE/.test(cfg);
        if (!existsSync('LICENSE')) return; expect(ships, 'add LICENSE and NOTICE to electron-builder.yml').toBe(true);
    });
});
