// Nour desktop shell: serves the built site from dist/ over a private app:// address
const { app, BrowserWindow, protocol, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const dist = path.join(__dirname, '..', 'dist');

// Recognition model files: downloaded from Hugging Face once, kept in the user's app folder, reused on every start.
// Served from a tiny server on this computer only (127.0.0.1), because the model loader only accepts http(s) addresses.
const http = require('http');
let modelPort = 0;
function startModelServer() {
  const root = path.join(app.getPath('userData'), 'models');
  const server = http.createServer(async (req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': 'content-length, content-range, content-type' };
    try {
      if (req.method === 'OPTIONS') return (res.writeHead(204, cors), res.end());
      const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
      const file = path.normalize(path.join(root, rel));
      if (!rel || !file.startsWith(root + path.sep)) return (res.writeHead(404, cors), res.end());
      const type = rel.endsWith('.json') ? 'application/json' : 'application/octet-stream';
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (fs.existsSync(file)) {
        const size = fs.statSync(file).size;
        let start = 0, end = size - 1, code = 200;
        const h = { ...cors, 'Content-Type': type, 'Accept-Ranges': 'bytes' };
        if (range && size) {
          start = range[1] ? +range[1] : 0;
          end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
          code = 206;
          h['Content-Range'] = `bytes ${start}-${end}/${size}`;
        }
        h['Content-Length'] = size ? end - start + 1 : 0;
        res.writeHead(code, h);
        if (!size) return res.end();
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
      if (range) {
        // size/exists probe for a file we do not have yet: ask Hugging Face, save nothing
        const up = await fetch('https://huggingface.co/' + rel, { headers: { Range: req.headers.range } });
        const h = { ...cors, 'Content-Type': up.headers.get('content-type') || type };
        for (const k of ['content-length', 'content-range']) if (up.headers.get(k)) h[k] = up.headers.get(k);
        res.writeHead(up.status, h);
        if (up.body) up.body.cancel();
        return res.end();
      }
      const up = await fetch('https://huggingface.co/' + rel);
      const h = { ...cors, 'Content-Type': up.headers.get('content-type') || type };
      if (up.headers.get('content-length')) h['Content-Length'] = up.headers.get('content-length');
      res.writeHead(up.status, h);
      if (!up.ok || !up.body) return res.end();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const part = file + '.' + process.pid + '.part';
      const out = fs.createWriteStream(part);
      let ok = true;
      for await (const chunk of up.body) { out.write(chunk); if (!res.write(chunk)) await new Promise((r) => res.once('drain', r)); }
      out.end();
      await new Promise((r) => out.once('finish', r));
      if (!fs.existsSync(file)) fs.renameSync(part, file); // only a complete download is kept
      else fs.rmSync(part, { force: true });
      res.end();
    } catch (e) {
      try { res.writeHead(500, cors); } catch (_) {}
      res.end();
    }
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => { modelPort = server.address().port; r(); }));
}

app.whenReady().then(async () => {
  await startModelServer();
  protocol.handle('app', (req) => {
    const p = decodeURIComponent(new URL(req.url).pathname);
    if (p === '/model-port') return new Response(String(modelPort));
    const file = path.normalize(path.join(dist, p === '/' ? 'index.html' : p));
    if (!file.startsWith(dist)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  const win = new BrowserWindow({ width: 1360, height: 900, title: 'Nour', backgroundColor: '#0b1220' });
  win.webContents.setWindowOpenHandler(({ url }) => (shell.openExternal(url), { action: 'deny' }));
  win.loadURL('app://ayah/');
});

app.on('window-all-closed', () => app.quit());
