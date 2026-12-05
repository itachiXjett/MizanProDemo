// CIH data proxy: serialized + HMAC-hashed usernames, signed read-only requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MIZAN_STATE_FILE = join(tmpdir(), `mizan-proxy-test-${process.pid}.json`);
const { serializeUsername, deserializeUsername, proxySubject, signRequest } = await import('../../agent/identity.js');
const { createProxyHandler, DEMO_USERNAMES, signingKey } = await import('../proxy.js');
const { getCih, resetCih, ACCOUNTS } = await import('../connector.js');
const { fetchLedger } = await import('../source.js');
const { loadData, getAccount } = await import('../../tools/lib.js');

test('usernames are serialized in one canonical form before hashing', () => {
  assert.equal(serializeUsername('  Fatima.Atelier.FES '), serializeUsername('fatima.atelier.fes'));
  assert.equal(deserializeUsername(serializeUsername('Karim.Cafe.Casa')), 'karim.cafe.casa');
  for (const bad of ['', 'ab', 'a b c', 'x'.repeat(80), '../etc', '<script>']) assert.throws(() => serializeUsername(bad));
});

test('the proxy pseudonym is an HMAC: stable, keyed, and does not contain the username', () => {
  const a = proxySubject('fatima.atelier.fes', 'key-1');
  assert.match(a, /^sub_[0-9a-f]{40}$/);
  assert.equal(a, proxySubject('FATIMA.atelier.fes', 'key-1'));
  assert.notEqual(a, proxySubject('fatima.atelier.fes', 'key-2'));
  assert.notEqual(a, proxySubject('karim.cafe.casa', 'key-1'));
  assert.doesNotMatch(a, /fatima/);
});

function startProxy(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const r = await handler({ method: req.method, url: req.url, headers: req.headers });
      res.writeHead(r.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(r.body));
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

test('the proxy refuses unsigned, expired, raw-username and write requests', async () => {
  process.env.CIH_MODE = 'mock';
  resetCih();
  const handler = createProxyHandler({ backend: getCih(), accounts: ACCOUNTS });
  const sub = proxySubject(DEMO_USERNAMES.biz_fatima);
  const path = `/v1/subjects/${sub}/balance`;
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = signRequest({ method: 'GET', path, timestamp: ts, key: signingKey() });
  assert.equal((await handler({ method: 'GET', url: path, headers: {} })).status, 401);
  assert.equal((await handler({ method: 'GET', url: path, headers: { 'X-Mizan-Timestamp': String(Number(ts) - 3600), 'X-Mizan-Signature': signRequest({ method: 'GET', path, timestamp: String(Number(ts) - 3600), key: signingKey() }) } })).status, 401);
  assert.equal((await handler({ method: 'GET', url: path, headers: { 'X-Mizan-Timestamp': ts, 'X-Mizan-Signature': sig.replace(/^./, (c) => (c === 'a' ? 'b' : 'a')) } })).status, 401);
  const rawPath = '/v1/subjects/fatima.atelier.fes/balance';
  assert.equal((await handler({ method: 'GET', url: rawPath, headers: { 'X-Mizan-Timestamp': ts, 'X-Mizan-Signature': signRequest({ method: 'GET', path: rawPath, timestamp: ts, key: signingKey() }) } })).status, 400);
  assert.equal((await handler({ method: 'POST', url: path, headers: {} })).status, 405);
  const ok = await handler({ method: 'GET', url: path, headers: { 'X-Mizan-Timestamp': ts, 'X-Mizan-Signature': sig } });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.result.bookedBalance);
});

test('CIH_MODE=proxy rebuilds the same ledger as the direct CIH API, with no username or account id on the wire', async () => {
  loadData();
  const profile = getAccount('biz_fatima').profile;
  process.env.CIH_MODE = 'mock';
  resetCih();
  const backend = getCih();
  const direct = await fetchLedger('biz_fatima', profile);

  const seen = [];
  const handler = createProxyHandler({ backend, accounts: ACCOUNTS });
  const srv = await startProxy(async (req) => {
    seen.push(req.url);
    return handler(req);
  });
  process.env.CIH_MODE = 'proxy';
  process.env.CIH_PROXY_URL = `http://127.0.0.1:${srv.address().port}`;
  resetCih();
  try {
    const viaProxy = await fetchLedger('biz_fatima', profile);
    assert.equal(viaProxy.txs.length, direct.txs.length);
    assert.deepEqual(viaProxy.txs.map((t) => t.balance_after), direct.txs.map((t) => t.balance_after));
    assert.ok(seen.length > 1);
    for (const u of seen) {
      assert.doesNotMatch(u, /fatima|biz_|acc_/i);
      assert.match(u, /\/v1\/subjects\/sub_[0-9a-f]{40}\//);
    }
  } finally {
    srv.close();
    process.env.CIH_MODE = 'mock';
    delete process.env.CIH_PROXY_URL;
    resetCih();
  }
});
