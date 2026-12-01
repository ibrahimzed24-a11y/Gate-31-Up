'use strict';
// Real files in a temp directory (no mocks except one injected failure). Library contents are SYNTHETIC.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const bundle = require('../vendor/g31-loops-library.js'), { createLibraryStore, StoreError } = require('../src/library-store.js');
const { Library } = bundle.library; const SR = 48000;
let n = 0, clock = 1e12; const now = () => ++clock; const jobs = [];
const t = (name, f) => jobs.push([name, f]);
const tmpdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'g31lib-'));
function lib(ids) { const l = new Library(now); for (const id of ids) { l.add({ id, file: { path: '/m/' + id, name: id, sizeBytes: 1, mtimeMs: 1 }, audio: { sampleRate: SR, durationSamples: SR * 60, channels: 2 }, tags: { title: id } }); l.addCueAt(id, 'c1', 'cue', 12345); } return l; }
t('save then load round-trips exactly (cues sample-exact)', async () => { const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }), l = lib(['a', 'b']); await s.save(l); const r = createLibraryStore({ dir, bundle, now }).load(); assert.strictEqual(r.source, 'main'); assert.deepStrictEqual(r.library.list(), l.list()); assert.strictEqual(r.library.get('a').cues[0].samplePosition, 12345); });
t('first launch: no file gives an empty library with nothing to report', () => { const r = createLibraryStore({ dir: tmpdir(), bundle, now }).load(); assert.strictEqual(r.source, 'empty'); assert.strictEqual(r.library.size, 0); assert.deepStrictEqual(r.recovered, []); });
t('interrupted save (stray .tmp, even garbage) leaves the main file loadable', async () => { const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }); await s.save(lib(['a'])); fs.writeFileSync(s.paths.main + '.tmp', '{"half'); const r = s.load(); assert.strictEqual(r.source, 'main'); assert.strictEqual(r.library.size, 1); assert.ok(!fs.existsSync(s.paths.main + '.tmp')); });
t('truncated main: recovers from the backup (previous save), quarantines the bad file, reports it', async () => {
  const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }); await s.save(lib(['a'])); await s.save(lib(['a', 'b'])); const txt = fs.readFileSync(s.paths.main, 'utf8'); fs.writeFileSync(s.paths.main, txt.slice(0, txt.length >> 1));
  const r = s.load(); assert.strictEqual(r.source, 'backup'); assert.strictEqual(r.library.size, 1); assert.strictEqual(r.recovered.length, 1); assert.match(r.recovered[0].reason, /JSON/); assert.ok(fs.existsSync(r.recovered[0].movedTo)); assert.ok(!fs.existsSync(s.paths.main));
  await s.save(r.library); assert.strictEqual(s.load().source, 'main');
});
t('one flipped character is caught by the checksum', async () => { const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }); await s.save(lib(['a'])); await s.save(lib(['a'])); fs.writeFileSync(s.paths.main, fs.readFileSync(s.paths.main, 'utf8').replace('"c1"', '"c2"')); const r = s.load(); assert.strictEqual(r.source, 'backup'); assert.match(r.recovered[0].reason, /checksum/); });
t('main and backup both damaged: empty library, both files kept as .corrupt-*, nothing deleted', async () => {
  const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }); await s.save(lib(['a'])); await s.save(lib(['a'])); fs.writeFileSync(s.paths.main, 'garbage'); fs.writeFileSync(s.paths.bak, '{"format":"other"}');
  const r = s.load(); assert.strictEqual(r.source, 'empty'); assert.strictEqual(r.recovered.length, 2); assert.strictEqual(fs.readdirSync(dir).filter((f) => f.includes('.corrupt-')).length, 2);
});
t('valid JSON with invalid cues (checksummed but bad data) is treated as damaged, not loaded', async () => {
  const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }), crypto = require('crypto'); const j = lib(['a']).toJSON(); j.tracks[0].cues[0].samplePosition = -5; const body = JSON.stringify(j);
  fs.writeFileSync(s.paths.main, JSON.stringify({ format: 'g31-library', fileVersion: 1, savedAt: 1, sha256: crypto.createHash('sha256').update(body).digest('hex'), library: j })); const r = s.load(); assert.strictEqual(r.source, 'empty'); assert.match(r.recovered[0].reason, /invalid contents/);
});
t('a file from a newer app is refused and left untouched', async () => { const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }); await s.save(lib(['a'])); const env = JSON.parse(fs.readFileSync(s.paths.main, 'utf8')); env.fileVersion = 99; const txt = JSON.stringify(env); fs.writeFileSync(s.paths.main, txt); assert.throws(() => s.load(), StoreError); assert.strictEqual(fs.readFileSync(s.paths.main, 'utf8'), txt); });
t('failed write (injected rename error) keeps the previous main file intact and rejects', async () => {
  const dir = tmpdir(); let fail = false; const fsx = Object.assign({}, fs, { renameSync: (a, b) => { if (fail && b.endsWith('library.json')) { const e = new Error('disk full'); e.code = 'ENOSPC'; throw e; } return fs.renameSync(a, b); } });
  const s = createLibraryStore({ dir, bundle, now, fs: fsx }); await s.save(lib(['a'])); const before = fs.readFileSync(s.paths.main, 'utf8'); fail = true;
  await assert.rejects(s.save(lib(['a', 'b'])), /disk full/); assert.strictEqual(fs.readFileSync(s.paths.main, 'utf8'), before); fail = false; assert.strictEqual(s.load().library.size, 1); await s.save(lib(['a', 'b'])); assert.strictEqual(s.load().library.size, 2);
});
t('short write is detected by read-back and never replaces the main file', async () => {
  const dir = tmpdir(); let cut = false; const fsx = Object.assign({}, fs, { writeSync: (fd, text) => fs.writeSync(fd, cut ? String(text).slice(0, 20) : text) });
  const s = createLibraryStore({ dir, bundle, now, fs: fsx }); await s.save(lib(['a'])); const before = fs.readFileSync(s.paths.main, 'utf8'); cut = true; await assert.rejects(s.save(lib(['a', 'b'])), /verification/); assert.strictEqual(fs.readFileSync(s.paths.main, 'utf8'), before);
});
t('50 overlapping saves are serialised; the last one wins', async () => { const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }), ps = []; for (let i = 1; i <= 50; i++) ps.push(s.save(lib(Array.from({ length: i % 7 + 1 }, (_, k) => 't' + k)))); await Promise.all(ps); assert.strictEqual(s.load().library.size, 50 % 7 + 1); });
t('saveSoon coalesces rapid edits into one write of the newest state; flush forces it', async () => {
  const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }); s.saveSoon(lib(['a']), 20); s.saveSoon(lib(['a', 'b']), 20); s.saveSoon(lib(['a', 'b', 'c']), 20); await new Promise((r) => setTimeout(r, 120)); await s.flush();
  assert.strictEqual(s.load().library.size, 3); s.saveSoon(lib(['z']), 10000); await s.flush(); assert.strictEqual(s.load().library.size, 1);
});
t('performance: 2000 tracks with cues save and load (SYNTHETIC, this machine)', async () => {
  const dir = tmpdir(), s = createLibraryStore({ dir, bundle, now }), l = lib(Array.from({ length: 2000 }, (_, i) => 'trk' + i)); let t0 = Date.now(); const info = await s.save(l), sv = Date.now() - t0; t0 = Date.now(); const r = s.load(); const ld = Date.now() - t0;
  console.log(`   2000 tracks: ${info.bytes} bytes, save ${sv} ms, load ${ld} ms`); assert.strictEqual(r.library.size, 2000);
});
(async () => { for (const [name, f] of jobs) { await f(); n++; console.log('ok', name); } console.log(n + ' library-store tests passed'); })().catch((e) => { console.error(e); process.exit(1); });
