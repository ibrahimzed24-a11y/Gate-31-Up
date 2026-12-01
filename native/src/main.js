'use strict';
// Gate 31 native shell. Offline by design: every non-local request is cancelled.
const { app, BrowserWindow, ipcMain, dialog, session } = require('electron');
const fs = require('fs');
const path = require('path');

let blockedCount = 0, store = null, lib = null, libInfo = { source: 'none', recovered: [], size: 0 };
const ANALYSIS_SR = 22050;
function initLibrary() {
  try {
    const { createLibraryStore } = require('./library-store'), bundle = require('../vendor/g31-loops-library.js');
    store = createLibraryStore({ dir: app.getPath('userData'), bundle });
    const r = store.load(); lib = r.library; libInfo = { source: r.source, recovered: r.recovered, size: lib.size };
    store.onError = (e) => { libInfo.saveError = String(e && e.message || e); };
  } catch (e) { libInfo = { source: 'error', recovered: [], size: 0, error: String(e && e.message || e) }; lib = null; }
}
function createWindow() {
  const win = new BrowserWindow({
    width: 1180, height: 900, backgroundColor: '#14161a',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => {
    const ok = d.url.startsWith('file://') || d.url.startsWith('devtools://') || d.url.startsWith('data:') || d.url.startsWith('blob:');
    if (!ok) blockedCount++;
    cb({ cancel: !ok });
  });
  const file = process.env.G31_PROBE ? 'ctxprobe.html' : process.env.G31_MIXERTEST ? 'mixer-test.html' : process.env.G31_ENGINETEST ? 'engine-test.html' : 'index.html';
  win.loadFile(path.join(__dirname, file), (process.env.G31_E2E || process.env.G31_PANELS) ? { search: 'e2e' } : undefined);
  return win;
}

ipcMain.handle('open-audio', async (_e, forced) => {
  let file = forced;
  if (!file) {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac', 'aiff'] }] });
    if (r.canceled) return null;
    file = r.filePaths[0];
  }
  const buf = await fs.promises.readFile(file);
  return { name: path.basename(file), path: file, bytes: buf };
});
ipcMain.handle('lib-info', () => Object.assign({}, libInfo, { json: lib ? lib.toJSON() : null }));
// the renderer owns the live Library (its edit API is synchronous); every change comes here as a full JSON, is validated by strict fromJSON, then saved atomically
ipcMain.handle('lib-save', (_e, json) => { if (!store) return { ok: false, reason: libInfo.error || 'library not available' }; try { lib = require('../vendor/g31-loops-library.js').library.Library.fromJSON(json); store.saveSoon(lib); return { ok: true, tracks: lib.size }; } catch (e) { return { ok: false, reason: String(e && e.message || e) }; } });
ipcMain.handle('blocked-count', () => blockedCount);
ipcMain.handle('analyzer-path', () => {
  const p = path.join(__dirname, '..', 'vendor', 'analyzer.js');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
});

const waitTitle = (win, cb) => { const t = setInterval(async () => { if (win.webContents.getTitle() === 'done') { clearInterval(t); await cb(); app.quit(); } }, 300); };
let flushed = false;
app.on('before-quit', (e) => { if (store && !flushed) { e.preventDefault(); flushed = true; Promise.resolve(store.flush()).catch(() => {}).then(() => app.quit()); } });
app.whenReady().then(() => {
  initLibrary();
  const win = createWindow();
  const out = process.env.G31_ENGINETEST || process.env.G31_MIXERTEST || process.env.G31_PROBE;
  if (out) waitTitle(win, async () => fs.writeFileSync(out, await win.webContents.executeJavaScript('document.getElementById("out").textContent')));
  else if (process.env.G31_PANELS) {
    win.webContents.once('did-finish-load', async () => {
      const script = fs.readFileSync(path.join(__dirname, '..', 'test', 'panels-renderer.js'), 'utf8').replace('__A__', JSON.stringify(process.env.G31_A));
      let txt; try { txt = await win.webContents.executeJavaScript(script); } catch (e) { txt = 'PANELS ERROR ' + (e && e.stack || e); }
      fs.writeFileSync(process.env.G31_PANELS, txt); await new Promise((r) => setTimeout(r, 800)); const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.G31_PANELS + '.png', img.toPNG()); app.quit();
    });
  }
  else if (process.env.G31_E2E) {
    win.webContents.once('did-finish-load', async () => {
      const script = fs.readFileSync(path.join(__dirname, '..', 'test', 'e2e-renderer.js'), 'utf8').replace('__A__', JSON.stringify(process.env.G31_A)).replace('__B__', JSON.stringify(process.env.G31_B));
      try { const txt = await win.webContents.executeJavaScript(script); fs.writeFileSync(process.env.G31_E2E, txt); }
      catch (e) { fs.writeFileSync(process.env.G31_E2E, 'E2E ERROR ' + (e && e.stack || e)); }
      const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.G31_E2E + '.png', img.toPNG()); app.quit();
    });
  } else if (process.env.G31_SMOKE) { // packaged-app smoke test: window loads, UI initialises, analyzer loads, no network
    win.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 3000));
      const r = await win.webContents.executeJavaScript('(async()=>JSON.stringify({deckPanels: document.querySelectorAll(".deck").length, buttons: document.querySelectorAll("button").length, ready: typeof window.__g31, lat: document.getElementById("lat").textContent, libmsg: document.getElementById("libmsg").textContent, analyzerBytes: (await window.g31.analyzerSource() || "").length}))()');
      fs.writeFileSync(process.env.G31_SMOKE, r + '\nblocked ' + blockedCount); const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.G31_SMOKE + '.png', img.toPNG()); app.quit();
    });
  }
});
app.on('window-all-closed', () => app.quit());
