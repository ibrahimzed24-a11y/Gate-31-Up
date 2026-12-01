// minimal vitest stand-in so the arranger's own tests run unchanged in node (no network, no install)
const assert = require('assert'); let pass = 0, fail = 0; const q = [];
exports.describe = (n, f) => { q.push(['describe', n]); f(); };
exports.it = (n, f) => { try { f(); pass++; console.log('ok', n); } catch (e) { fail++; console.log('FAIL', n, '\n  ', e.message.split('\n')[0]); } };
const mk = (v, neg) => { const t = (c, m) => assert.ok(neg ? !c : c, m); return {
  toBe: (x) => t(Object.is(v, x), `expected ${x}, got ${v}`), toEqual: (x) => neg ? assert.notDeepStrictEqual(v, x) : assert.deepStrictEqual(v, x), toMatch: (r) => t(r.test(v), `${v} !~ ${r}`),
  toHaveLength: (n) => t(v.length === n, `length ${v.length} != ${n}`), toBeNull: () => t(v === null, `${v} not null`), toBeCloseTo: (x, d = 2) => t(Math.abs(v - x) < Math.pow(10, -d) / 2, `${v} !~ ${x}`), toContain: (x) => t(v.includes(x), `missing ${x}`) }; };
exports.expect = (v) => Object.assign(mk(v, false), { not: mk(v, true) });
process.on('exit', () => { console.log(`${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1; });
