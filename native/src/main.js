'use strict';
// Gate 31 native shell. Offline by design: every non-local request is cancelled.
const { app, BrowserWindow, ipcMain, dialog, session } = require('electron');
const fs = require('fs');
const path = require('path');

let blockedCount = 0;
function createWindow() {
  const win = new BrowserWindow({
    width: 1100, height: 720, backgroundColor: '#14161a',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => {
    const ok = d.url.startsWith('file://') || d.url.startsWith('devtools://') || d.url.startsWith('data:');
    if (!ok) blockedCount++;
    cb({ cancel: !ok });
  });
  win.loadFile(path.join(__dirname, process.env.G31_MIXERTEST ? 'mixer-test.html' : process.env.G31_ENGINETEST ? 'engine-test.html' : 'index.html'));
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
  return { name: path.basename(file), bytes: buf };
});
ipcMain.handle('blocked-count', () => blockedCount);
ipcMain.handle('analyzer-path', () => {
  const p = path.join(__dirname, '..', 'vendor', 'analyzer.js');
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
});

app.whenReady().then(async () => {
  const win = createWindow();
  if (process.env.G31_ENGINETEST || process.env.G31_MIXERTEST) {
    const t = setInterval(async () => {
      if (win.webContents.getTitle() === 'done') { clearInterval(t);
        fs.writeFileSync(process.env.G31_ENGINETEST || process.env.G31_MIXERTEST, await win.webContents.executeJavaScript('document.getElementById("out").textContent')); app.quit(); }
    }, 300);
  } else if (process.env.G31_AUTOTEST) {
    // Test hook: open a file, wait for result, screenshot, exit.
    win.webContents.once('did-finish-load', async () => {
      await win.webContents.executeJavaScript(`window.__autoOpen(${JSON.stringify(process.env.G31_AUTOTEST)})`);
      await new Promise(r => setTimeout(r, 1500));
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.G31_SHOT, img.toPNG());
      const txt = await win.webContents.executeJavaScript('document.getElementById("out").textContent');
      fs.writeFileSync(process.env.G31_SHOT + '.txt', txt);
      app.quit();
    });
  }
});
app.on('window-all-closed', () => app.quit());
