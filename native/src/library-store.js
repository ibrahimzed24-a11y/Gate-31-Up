'use strict';
// Disk persistence for the Library (Node fs, Electron main process). Offline, no dependencies beyond the bundle.
// File: { format, fileVersion, savedAt, sha256, library } where sha256 covers JSON.stringify(library).
// Save: write temp file, fsync, keep the previous good file as .bak, rename temp over main (atomic on one volume).
// Load: main file, else .bak, else empty library. A damaged file is renamed to *.corrupt-<time>, never deleted, never silently ignored.
const nodefs = require('fs'), nodepath = require('path'), crypto = require('crypto');
const FORMAT = 'g31-library', FILE_VERSION = 1;
class StoreError extends Error {}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function createLibraryStore({ dir, bundle, fs = nodefs, now = Date.now, fileName = 'library.json' }) {
  const { Library } = bundle.library;
  const main = nodepath.join(dir, fileName), bak = main + '.bak', tmp = main + '.tmp';
  let queue = Promise.resolve(), timer = null, pending = null, lastSave = null;

  function fsyncDir() { try { const fd = fs.openSync(dir, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } catch (_) { /* not supported on Windows; the rename is still atomic */ } }
  function writeSync(lib) {
    fs.mkdirSync(dir, { recursive: true });
    const library = lib.toJSON(), body = JSON.stringify(library), text = JSON.stringify({ format: FORMAT, fileVersion: FILE_VERSION, savedAt: now(), sha256: sha(body), library });
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    // read back what we wrote: a short write or full disk must fail here, not at the next launch
    const back = fs.readFileSync(tmp, 'utf8'); if (back !== text) { try { fs.unlinkSync(tmp); } catch (_) {} throw new StoreError('verification of the temp file failed; the library file was not changed'); }
    if (fs.existsSync(main)) { const b2 = bak + '.new'; fs.copyFileSync(main, b2); fs.renameSync(b2, bak); }
    fs.renameSync(tmp, main); fsyncDir();
    lastSave = { at: now(), bytes: Buffer.byteLength(text), tracks: library.tracks.length };
    return lastSave;
  }
  /** serialised: saves never overlap, and each resolves with its own result or rejects with its own error */
  function save(lib) { const r = queue.then(() => writeSync(lib)); queue = r.catch(() => {}); return r; }
  /** coalesce rapid edits: the newest library state is written once, `ms` after the last call */
  function saveSoon(lib, ms = 500) { pending = lib; clearTimeout(timer); timer = setTimeout(() => { const l = pending; pending = null; timer = null; save(l).catch((e) => { if (store.onError) store.onError(e); }); }, ms); }
  function flush() { if (timer) { clearTimeout(timer); timer = null; const l = pending; pending = null; return save(l); } return queue; }

  function readFile(file) { // returns { lib } or { bad: reason } or throws for a newer schema
    let text; try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? { missing: true } : { bad: 'unreadable: ' + e.message }; }
    let env; try { env = JSON.parse(text); } catch (e) { return { bad: 'not valid JSON (truncated or damaged)' }; }
    if (!env || env.format !== FORMAT || typeof env.fileVersion !== 'number' || !env.library) return { bad: 'not a Gate 31 library file' };
    if (env.fileVersion > FILE_VERSION) throw new StoreError(`library file version ${env.fileVersion} is newer than this app understands (${FILE_VERSION}); not touching it`);
    if (sha(JSON.stringify(env.library)) !== env.sha256) return { bad: 'checksum mismatch (file was changed or damaged)' };
    try { return { lib: Library.fromJSON(env.library, now) }; } catch (e) {
      if (/newer than this app/.test(e.message)) throw new StoreError(e.message + '; not touching the file');
      return { bad: 'invalid contents: ' + e.message.split('\n')[0] };
    }
  }
  function quarantine(file) { const to = `${file}.corrupt-${now()}`; fs.renameSync(file, to); return to; }
  /** { library, source: 'main'|'backup'|'empty', recovered: [{file, reason, movedTo}] } */
  function load() {
    const recovered = [];
    try { fs.unlinkSync(tmp); } catch (_) { /* leftover from an interrupted save; main is still intact */ }
    for (const [src, file] of [['main', main], ['backup', bak]]) {
      const r = readFile(file);
      if (r.lib) return { library: r.lib, source: src, recovered };
      if (r.bad) recovered.push({ file, reason: r.bad, movedTo: quarantine(file) });
    }
    return { library: new Library(now), source: 'empty', recovered };
  }
  const store = { save, saveSoon, flush, load, paths: { main, bak }, lastSave: () => lastSave, onError: null };
  return store;
}
module.exports = { createLibraryStore, StoreError, FILE_VERSION };
