// A stand-in for CIH's read-only data proxy (in front of the operational DB), for the demo.
//   node scripts/mock-proxy.mjs        -> http://127.0.0.1:4020
// Then run MizanPro with CIH_MODE=proxy CIH_PROXY_URL=http://127.0.0.1:4020
// Both sides must share CIH_PROXY_ID_KEY (username hashing) and CIH_PROXY_SIGNING_KEY (request signing).
import http from 'node:http';
import { createProxyHandler } from '../cih/proxy.js';
import { getCih, ACCOUNTS } from '../cih/connector.js';

process.env.CIH_MODE = 'mock'; // the proxy's own backend is the in-process sandbox
const handle = createProxyHandler({ backend: getCih(), accounts: ACCOUNTS });
const PORT = Number(process.env.PROXY_PORT || 4020);

http.createServer(async (req, res) => {
  const r = await handle({ method: req.method, url: req.url, headers: req.headers });
  console.log(`${new Date().toISOString()} ${req.method} ${req.url.replace(/sub_[0-9a-f]{8}[0-9a-f]+/, (m) => `${m.slice(0, 12)}…`)} -> ${r.status}`);
  res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(r.body));
}).listen(PORT, '127.0.0.1', () => console.log(`Mock CIH data proxy on http://127.0.0.1:${PORT} (read-only, hashed subjects only)`));
