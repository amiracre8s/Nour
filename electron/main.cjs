// Nour desktop shell: serves the built site from dist/ over a private app:// address
const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const dist = path.join(__dirname, '..', 'dist');

// Recognition model files: downloaded from Hugging Face once, kept in the user's app folder, reused on every start.
async function modelFile(rel) {
  const root = path.join(app.getPath('userData'), 'models');
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
  if (fs.existsSync(file)) return net.fetch(pathToFileURL(file).toString());
  const up = await net.fetch('https://huggingface.co/' + rel);
  if (!up.ok || !up.body) return new Response(up.body, { status: up.status });
  const headers = {};
  for (const h of ['content-type', 'content-length']) if (up.headers.get(h)) headers[h] = up.headers.get(h);
  const [toApp, toDisk] = up.body.tee();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = file + '.part';
  const out = fs.createWriteStream(part);
  Readable.fromWeb(toDisk).pipe(out);
  out.on('finish', () => fs.renameSync(part, file)); // only a complete download is kept
  out.on('error', () => fs.rmSync(part, { force: true }));
  return new Response(toApp, { status: 200, headers });
}

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    if (p.startsWith('/hf/')) return modelFile(p.slice(4));
    const file = path.normalize(path.join(dist, p === '/' ? 'index.html' : p));
    if (!file.startsWith(dist)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const win = new BrowserWindow({ width: 1360, height: 900, title: 'Nour', backgroundColor: '#0b1220' });
  win.webContents.setWindowOpenHandler(({ url }) => (shell.openExternal(url), { action: 'deny' }));
  win.loadURL('app://ayah/');
});

app.on('window-all-closed', () => app.quit());
