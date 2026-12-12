// Gate 31 desktop: Electron main process.
// Serves the static Next.js export (out/) over a private app:// scheme so workers,
// IndexedDB and audio behave exactly like the web version, fully offline.
const { app, BrowserWindow, protocol, net } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const OUT = path.join(__dirname, '..', 'out');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    // the shell is designed at 1280x800 and the deck panels are the first thing to collapse below it;
    // the window refuses to go smaller so that state is unreachable
    minWidth: 1180,
    minHeight: 800,
    backgroundColor: '#0E1013',
    title: 'Gate 31',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const allow = ['midi', 'midiSysex', 'audioCapture', 'media', 'clipboard-sanitized-write'];
  win.webContents.session.setPermissionRequestHandler((_wc, permission, cb) => cb(allow.includes(permission)));
  win.webContents.session.setPermissionCheckHandler((_wc, permission) => allow.includes(permission));
  // a file dropped outside the app surface must never navigate the window to file://
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.loadURL('app://localhost/');
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const u = new URL(req.url);
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(OUT, p));
    if (file !== OUT && !file.startsWith(OUT + path.sep)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
