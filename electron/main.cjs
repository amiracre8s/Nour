// Nour desktop shell: serves the built site from dist/ over a private app:// address
const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const dist = path.join(__dirname, '..', 'dist');

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    const file = path.normalize(path.join(dist, p === '/' ? 'index.html' : p));
    if (!file.startsWith(dist)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const win = new BrowserWindow({ width: 1360, height: 900, title: 'Nour', backgroundColor: '#0b1220' });
  win.webContents.setWindowOpenHandler(({ url }) => (shell.openExternal(url), { action: 'deny' }));
  win.loadURL('app://ayah/');
});

app.on('window-all-closed', () => app.quit());
