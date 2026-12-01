import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
// Local-only rule: the app loads no third-party script, iframe, stylesheet or font. Citation strings in knowledge files are plain text, not loaded.
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === 'data' || f === 'knowledge' ? [] : walk(p)) : /\.(tsx?|css)$/.test(f) && !/\.test\./.test(f) ? [p] : []; });
describe('no external loads (local only)', () => {
    it('no source file loads a third-party URL, script tag helper or GTM', () => {
        for (const f of walk('src')) {
            const t = readFileSync(f, 'utf8');
            expect(t, f).not.toMatch(/googletagmanager|google-analytics|next\/script/);
            expect(t, f).not.toMatch(/<(script|iframe|link|img)[^>]*(src|href)=[{`'"]*https?:\/\//i);
            expect(t, f).not.toMatch(/@import\s+url\(\s*['"]?https?:/i);
        }
    });
});
