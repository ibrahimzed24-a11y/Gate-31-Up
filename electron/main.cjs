// Gate 31 desktop: Electron main process.
// Serves the static Next.js export (out/) over a private app:// scheme so workers,
// IndexedDB and audio behave exactly like the web version, fully offline.
const { app, BrowserWindow, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const OUT = path.join(__dirname, '..', 'out');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);


// ---- Generate engine (local music generator): a child process on 127.0.0.1:8787 ----
// Packaged: the frozen engine in resources/engine. Repo checkout: generator/.venv python + server.py.
// Weights live in the app's data folder. The window never waits for the engine.
let engine = null;
function enginePaths() {
  const exe = process.platform === 'win32' ? 'gate31-engine.exe' : 'gate31-engine';
  const packaged = path.join(process.resourcesPath || '', 'engine', exe);
  if (fs.existsSync(packaged)) return { cmd: packaged, args: [], cwd: path.dirname(packaged) };
  const gen = path.join(__dirname, '..', 'generator');
  const py = process.platform === 'win32' ? path.join(gen, '.venv', 'Scripts', 'python.exe') : path.join(gen, '.venv', 'bin', 'python');
  if (fs.existsSync(py) && fs.existsSync(path.join(gen, 'server.py'))) return { cmd: py, args: [path.join(gen, 'server.py')], cwd: gen };
  return null;
}
function startEngine() {
  if (engine) return;
  const p = enginePaths(); if (!p) return;
  const data = app.getPath('userData');
  try { fs.mkdirSync(data, { recursive: true }); } catch { /* ignore */ }
  const log = fs.openSync(path.join(data, 'engine.log'), 'a');
  const env = { ...process.env, GATE31_WEIGHTS: path.join(data, 'engine-weights'), PYTHONUNBUFFERED: '1' };
  try {
    engine = spawn(p.cmd, p.args, { cwd: p.cwd, env, stdio: ['ignore', log, log] });
    engine.on('exit', () => { engine = null; });
    engine.on('error', () => { engine = null; });
  } catch { engine = null; }
}
function stopEngine() { if (engine) { try { engine.kill('SIGTERM'); } catch { /* ignore */ } engine = null; } }
app.on('before-quit', stopEngine);
app.on('will-quit', stopEngine);

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 360,
    minHeight: 600,
    backgroundColor: '#E8EEF6',
    title: 'Gate 31',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const allow = ['midi', 'midiSysex', 'audioCapture', 'media', 'clipboard-sanitized-write'];
  win.webContents.session.setPermissionRequestHandler((_wc, permission, cb) => cb(allow.includes(permission)));
  win.webContents.session.setPermissionCheckHandler((_wc, permission) => allow.includes(permission));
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
  startEngine();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
