// Local server without the Netlify CLI: serves web/ and routes /api/* to the Netlify Functions.
//   node scripts/serve.mjs   ->  http://localhost:8888
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';

if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*([^#\s]*)/);
  if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const ROUTES = {
  '/api/agent': '../netlify/functions/agent.mjs',
  '/api/approve': '../netlify/functions/approve.mjs',
  '/api/state': '../netlify/functions/state.mjs',
  '/api/cash': '../netlify/functions/cash.mjs',
  '/api/webhook': '../netlify/functions/webhook.mjs',
  '/api/simulate-event': '../netlify/functions/simulate-event.mjs',
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const PORT = Number(process.env.PORT || 8888);

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (ROUTES[url.pathname]) {
      const mod = await import(new URL(ROUTES[url.pathname], import.meta.url));
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const r = await mod.default(new Request(url, { method: req.method, headers: req.headers, body: req.method === 'GET' ? undefined : body }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      res.end(Buffer.from(await r.arrayBuffer()));
      return;
    }
    // folders serve their index.html (e.g. /demo -> web/demo/index.html)
    let path = url.pathname.endsWith('/') ? `${url.pathname}index.html` : url.pathname;
    if (path === '/demo') path = '/demo/index.html';
    const rel = normalize(path).replace(/^(\.\.[/\\])+/, '');
    const file = join('web', rel);
    if (!file.startsWith('web') || !existsSync(file)) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(await readFile(file));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: String(e.message).slice(0, 200) } }));
  }
}).listen(PORT, () => console.log(`MizanPro running on http://localhost:${PORT}`));
