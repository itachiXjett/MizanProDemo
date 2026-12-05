// Identity protection.
//
// 1. Serialization: a CIH username is first put in one canonical form (Unicode NFKC, trimmed,
//    lower case, strict character set) and wrapped in a versioned envelope, so the same person
//    always gives the same bytes ("Fatima.Bennani " and "fatima.bennani" are the same user).
// 2. Hashing: the serialized username is then hashed with HMAC-SHA256 and a secret key.
//    Without the key, a hash cannot be linked back to a person, even by someone who reads the
//    logs, the storage or the network traffic.
//
// Two different keys are used on purpose:
//   MIZAN_ID_SALT     -> storageKey(): how MizanPro files its own memory and audit log
//   CIH_PROXY_ID_KEY  -> proxySubject(): the pseudonym sent to CIH's data proxy (key shared with CIH)
// A leak of one key does not expose the other system.
import { createHmac, timingSafeEqual } from 'node:crypto';

const DEV_SALT = 'mizanpro-dev-salt-change-me';
const DEV_PROXY_KEY = 'mizanpro-dev-proxy-id-key-change-me';
const salt = () => process.env.MIZAN_ID_SALT || DEV_SALT;
const proxyKey = () => process.env.CIH_PROXY_ID_KEY || DEV_PROXY_KEY;

const USERNAME = /^[a-z0-9][a-z0-9._@-]{2,63}$/;

export function canonicalUsername(username) {
  const u = String(username ?? '').normalize('NFKC').trim().toLowerCase();
  if (!USERNAME.test(u)) throw new Error('INVALID_USERNAME');
  return u;
}

// Versioned, canonical envelope -> base64url. Field order is fixed, so the output is stable.
export function serializeUsername(username) {
  const envelope = JSON.stringify({ v: 1, typ: 'cih-username', sub: canonicalUsername(username) });
  return Buffer.from(envelope, 'utf8').toString('base64url');
}

export function deserializeUsername(serialized) {
  const o = JSON.parse(Buffer.from(String(serialized), 'base64url').toString('utf8'));
  if (o?.v !== 1 || o?.typ !== 'cih-username') throw new Error('INVALID_ENVELOPE');
  return canonicalUsername(o.sub);
}

const hmacHex = (key, data) => createHmac('sha256', key).update(data).digest('hex');

// Pseudonym sent to the CIH data proxy: HMAC(serialized username).
export function proxySubject(username, key = proxyKey()) {
  return `sub_${hmacHex(key, serializeUsername(username)).slice(0, 40)}`;
}

// Key used for MizanPro's own storage and logs.
export function hashId(id) {
  return `u_${hmacHex(salt(), String(id)).slice(0, 32)}`;
}

// Request signature between MizanPro and the proxy (proves the caller holds the signing key).
export function signRequest({ method, path, timestamp, key }) {
  return hmacHex(key, `${timestamp}.${method.toUpperCase()}.${path}`);
}
export function verifySignature({ method, path, timestamp, signature, key, maxSkewSeconds = 300, now = Date.now() }) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > maxSkewSeconds) return false;
  const expected = Buffer.from(signRequest({ method, path, timestamp, key }), 'hex');
  const given = Buffer.from(String(signature ?? ''), 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const usingDevSalt = () => salt() === DEV_SALT || proxyKey() === DEV_PROXY_KEY;
