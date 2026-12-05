// CIH data proxy: MizanPro reads account data through a read-only proxy that sits in front of
// CIH's operational database (a replica). MizanPro never sends a username or account number:
//   username -> serialized (canonical envelope) -> HMAC-SHA256 with a key shared with CIH -> "sub_…"
// Every request is also signed (HMAC of timestamp + method + path) so the proxy knows it is MizanPro.
//
// The proxy answers with the same envelopes as the BaaS Pro contract ({ result: … }), so the rest
// of MizanPro does not change.
//
// Proxy API (read-only, GET only):
//   GET /v1/subjects/{subject}/balance
//   GET /v1/subjects/{subject}/transactions?fromDate&toDate&page&pageSize
import { proxySubject, signRequest, verifySignature } from '../agent/identity.js';
import { CihError } from './connector.js';

const DEV_SIGNING_KEY = 'mizanpro-dev-proxy-signing-key-change-me';
export const signingKey = () => process.env.CIH_PROXY_SIGNING_KEY || DEV_SIGNING_KEY;

// Fictitious CIH usernames of the 4 demo customers. In production the username comes from the
// customer's CIH Mobile session; MizanPro keeps only its hashed form.
export const DEMO_USERNAMES = {
  biz_fatima: 'fatima.atelier.fes',
  biz_hanout: 'idder.hanout.agadir',
  biz_cafe: 'karim.cafe.casa',
  biz_taxi: 'youssef.taxi.marrakech',
};

export class ProxyCih {
  constructor({ baseUrl, clientId = 'mizanpro', fetchFn = fetch }) {
    this.baseUrl = String(baseUrl).replace(/\/$/, '');
    this.clientId = clientId;
    this.fetchFn = fetchFn;
  }

  async get(path, query = {}) {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString();
    const timestamp = String(Math.floor(Date.now() / 1000));
    const res = await this.fetchFn(`${this.baseUrl}${path}${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      headers: {
        'X-Mizan-Client': this.clientId,
        'X-Mizan-Timestamp': timestamp,
        'X-Mizan-Signature': signRequest({ method: 'GET', path, timestamp, key: signingKey() }),
      },
      signal: AbortSignal.timeout(10000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new CihError(res.status, j?.error?.code || 'PROXY_ERROR', j?.error?.message || `Proxy HTTP ${res.status}`);
    return j;
  }

  // `ref` is the business id of the session; it is turned into the pseudonym here and never sent.
  subjectFor(ref) {
    const username = DEMO_USERNAMES[ref];
    if (!username) throw new CihError(404, 'UNKNOWN_SUBJECT', 'No CIH username for this session.');
    return proxySubject(username);
  }

  getAccountBalance(ref) {
    return this.get(`/v1/subjects/${this.subjectFor(ref)}/balance`);
  }

  getAccountTransactions(ref, q = {}) {
    return this.get(`/v1/subjects/${this.subjectFor(ref)}/transactions`, q);
  }
}

// ---------- the proxy side (runs at CIH; here a mock for the demo and tests) ----------
// `directory` maps pseudonym -> accountId in the operational DB; `backend` answers contract calls.
export function createProxyHandler({ backend, usernames = DEMO_USERNAMES, accounts, idKey, key = signingKey(), now = () => Date.now() }) {
  const directory = new Map(Object.entries(usernames).map(([biz, u]) => [proxySubject(u, idKey), accounts[biz].accountId]));
  const err = (status, code, message) => ({ status, body: { error: { code, message } } });
  return async function handle({ method, url, headers }) {
    const u = new URL(url, 'http://proxy.local');
    if (method !== 'GET') return err(405, 'READ_ONLY', 'The proxy is read-only.');
    const h = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (!verifySignature({ method, path: u.pathname, timestamp: h['x-mizan-timestamp'], signature: h['x-mizan-signature'], key, now: now() })) return err(401, 'BAD_SIGNATURE', 'Missing, wrong or expired signature.');
    const m = u.pathname.match(/^\/v1\/subjects\/([^/]+)\/(balance|transactions)$/);
    if (!m) return err(404, 'NOT_FOUND', 'Unknown route.');
    const [, subject, what] = m;
    if (!/^sub_[0-9a-f]{40}$/.test(subject)) return err(400, 'NOT_A_PSEUDONYM', 'Only hashed subjects are accepted.');
    const accountId = directory.get(subject);
    if (!accountId) return err(404, 'UNKNOWN_SUBJECT', 'Unknown subject.');
    try {
      const q = Object.fromEntries(u.searchParams);
      const r = what === 'balance' ? await backend.getAccountBalance(accountId) : await backend.getAccountTransactions(accountId, { ...q, page: q.page && Number(q.page), pageSize: q.pageSize && Number(q.pageSize) });
      return { status: 200, body: r };
    } catch (e) {
      return err(e.status || 500, e.code || 'INTERNAL_ERROR', 'Backend error.');
    }
  };
}
