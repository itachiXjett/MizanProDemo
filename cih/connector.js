// CIH BaaS Pro/TPE connector.
// Implements the interface contract from "Documentation API BaaS Pro/TPE v1.0" (University Hackathon Tour 2026).
//
// Modes (env CIH_MODE):
//   mock  (default) — an in-process CIH sandbox: same paths, envelopes and error codes as the contract,
//                     serving MizanPro's synthetic accounts. No network.
//   http            — real HTTP calls to a CIH sandbox mock (e.g. Prism on http://127.0.0.1:4010) using OAuth2.
//   proxy           — account data (balance, transactions) read through CIH's read-only data proxy in
//                     front of the operational DB, addressed by an HMAC-hashed serialized username
//                     (cih/proxy.js). Other services (consent, financing, links) use the gateway or the mock.
//
// All data is fictitious. Nothing here touches production banking services.
import { randomUUID } from 'node:crypto';
import { loadData, getAccount, addDays } from '../tools/lib.js';
import { forecastCash } from '../tools/forecast.js';
import { computeScore } from '../tools/score.js';
import { summarize } from '../tools/kpi.js';
import { ProxyCih } from './proxy.js';

export const BASE_PATH = '/gateway/external/baas-pro/1.0';
export const SANDBOX_OTP = '123456';

export class CihError extends Error {
  constructor(status, code, message, details) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// ---------- account mapping (fictitious IDs, contract format) ----------
export const ACCOUNTS = {
  biz_fatima: { accountId: 'acc_FAT1M4FS', personId: 'per_FAT1M4B1', onboardingId: 'onb_FAT1M4FS', iban: 'MA64230780000011122233344401', sectorCode: 'ARTISANAT', region: 'FES_MEKNES', sizeBand: '0_2' },
  biz_hanout: { accountId: 'acc_H4N0UT1D', personId: 'per_1DD3RAG4', onboardingId: 'onb_H4N0UT1D', iban: 'MA64230780000011122233344402', sectorCode: 'COMMERCE_DETAIL', region: 'SOUSS_MASSA', sizeBand: '0_2' },
  biz_cafe: { accountId: 'acc_C4FEW4H4', personId: 'per_K4R1MC4S', onboardingId: 'onb_C4FEW4H4', iban: 'MA64230780000011122233344403', sectorCode: 'RESTAURATION', region: 'CASABLANCA_SETTAT', sizeBand: '3_10' },
  biz_taxi: { accountId: 'acc_T4X1Y0SS', personId: 'per_Y0U55EFM', onboardingId: 'onb_T4X1Y0SS', iban: 'MA64230780000011122233344404', sectorCode: 'TRANSPORT', region: 'MARRAKECH_SAFI', sizeBand: '0_2' },
};
const bizOfAccount = (accountId) => Object.keys(ACCOUNTS).find((b) => ACCOUNTS[b].accountId === accountId);

// MizanPro internal category -> CIH-style category label (taxonomy assumed for the sandbox; the
// contract only shows ENCAISSEMENT_CLIENT and PAIEMENT_FOURNISSEUR).
export const CIH_CATEGORY = {
  sales: 'ENCAISSEMENT_CLIENT', supplies: 'PAIEMENT_FOURNISSEUR', rent: 'LOYER', salaries: 'SALAIRES', utilities: 'FACTURES_EAU_ELECTRICITE',
  telecom: 'TELECOM', taxes_social: 'IMPOTS_CHARGES_SOCIALES', fuel: 'CARBURANT', insurance: 'ASSURANCE', maintenance: 'ENTRETIEN',
  loan_repayment: 'ECHEANCE_CREDIT', bank_fees: 'FRAIS_BANCAIRES', personal: 'DEPENSE_PERSONNELLE', owner_draw: 'PRELEVEMENT_GERANT',
  savings: 'EPARGNE', cash_withdrawal: 'RETRAIT_ESPECES', other: 'AUTRE',
};

const money = (v) => ({ value: Math.abs(v).toFixed(2), currency: 'MAD' });
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const shortId = (prefix) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`;

// ---------- integration status (shown to judges) ----------
// status: functional (works end-to-end in the prototype), simulated (contract-exact mock), future (designed, not built)
export function integrationStatus(mode = process.env.CIH_MODE || 'mock') {
  const sim = mode === 'http' ? 'functional (CIH sandbox mock)' : 'simulated';
  const viaProxy = mode === 'proxy' ? 'functional (read-only proxy, hashed username)' : sim;
  return [
    { service: 'CIH data proxy (operational DB replica)', path: 'GET /v1/subjects/{hmac(serialized username)}/…', use: 'Read balance and transactions without sending any username or account number', status: mode === 'proxy' ? 'functional' : 'functional (tested; turn on with CIH_MODE=proxy)' },
    { service: 'getOauth2Token', path: '/invoke/pub.apigateway.oauth2/getAccessToken', use: 'Scoped bearer token per call', status: sim },
    { service: 'GetAccountTransactions', path: '/accounts/{accountId}/transactions', use: 'Source of every KPI, score and alert', status: viaProxy },
    { service: 'GetAccountBalance', path: '/accounts/{accountId}/balance', use: 'Live balance and authorised overdraft', status: viaProxy },
    { service: 'CreateConsent', path: '/consent', use: 'Owner opt-in before analysis and scoring', status: sim },
    { service: 'GetCashFlowForecast', path: '/insights/cash-flow-forecast', use: 'CIH forecast shown next to MizanPro’s', status: sim },
    { service: 'GetSectorBenchmarks', path: '/insights/sector-benchmarks', use: '“You vs your sector” insights', status: sim },
    { service: 'CheckFinancingEligibility', path: '/financing/eligibility', use: 'CIH decides eligibility; Mizan Score only explains', status: sim },
    { service: 'RequestOverdraft', path: '/financing/overdraft', use: 'Executed only after owner approval + OTP', status: sim },
    { service: 'CreatePaymentLink', path: '/payment-links', use: 'Agent prepares links to collect from clients', status: sim },
    { service: 'CreateQrCode', path: '/qr-codes', use: 'In-shop QR collection', status: sim },
    { service: 'CheckIban', path: '/iban-check', use: 'Verify a supplier before any payment', status: sim },
    { service: 'Batch scheduler (nightly import + 08:00 check)', path: 'Netlify scheduled function', use: 'Pulls new transactions through the proxy and runs the agent every morning', status: 'functional' },
    { service: 'Wallet API — GetClientHistoric / merchant QR', path: '/gateway/external/wallets/1.0/wallet/operations', use: 'Merchant wallet flows for small shops (e.g. Hanout Idder)', status: 'future' },
    { service: 'Payments (CreateInstantPayment, CreateTransfer)', path: '/payments/*', use: 'Deliberately NOT exposed to the agent', status: 'excluded by design' },
  ];
}

// ---------- the in-process CIH sandbox ----------
class MockCih {
  constructor() {
    this.consents = new Map();
    this.eligibilities = new Map();
    this.links = new Map();
    this.idempotency = new Map();
    this.financings = new Map();
    loadData();
  }

  idem(key, body, fn) {
    if (!key) throw new CihError(400, 'INVALID_REQUEST', 'Idempotency-Key header is required.');
    const prev = this.idempotency.get(key);
    const sig = JSON.stringify(body);
    if (prev) {
      if (prev.sig !== sig) throw new CihError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key already used with a different body.');
      return prev.result;
    }
    const result = fn();
    this.idempotency.set(key, { sig, result });
    return result;
  }

  account(accountId) {
    const biz = bizOfAccount(accountId);
    if (!biz) throw new CihError(404, 'RESOURCE_NOT_FOUND', 'Account not found.');
    return { biz, acct: getAccount(biz), meta: ACCOUNTS[biz] };
  }

  activeConsent(subjectId, purpose) {
    for (const c of this.consents.values()) {
      if (c.subjectId === subjectId && c.status === 'GRANTED' && c.purposes.includes(purpose) && c.expiresAt > nowIso()) return c;
    }
    return null;
  }

  async request(method, path, { query = {}, body, headers = {} } = {}) {
    const m = path.match(/^\/accounts\/([^/]+)\/(balance|transactions)$/);
    if (method === 'GET' && m) return m[2] === 'balance' ? this.balance(m[1]) : this.transactions(m[1], query);
    if (method === 'POST' && path === '/consent') return this.createConsent(body);
    if (method === 'GET' && path === '/insights/cash-flow-forecast') return this.forecast(query);
    if (method === 'GET' && path === '/insights/sector-benchmarks') return this.benchmarks(query);
    if (method === 'POST' && path === '/financing/eligibility') return this.eligibility(body);
    if (method === 'POST' && path === '/financing/overdraft') return this.idem(headers['Idempotency-Key'], body, () => this.overdraft(body));
    if (method === 'POST' && path === '/payment-links') return this.idem(headers['Idempotency-Key'], body, () => this.paymentLink(body));
    if (method === 'POST' && path === '/qr-codes') return this.idem(headers['Idempotency-Key'], body, () => this.qrCode(body));
    if (method === 'POST' && path === '/iban-check') return this.ibanCheck(body);
    throw new CihError(404, 'RESOURCE_NOT_FOUND', `No such route in sandbox: ${method} ${path}`);
  }

  balance(accountId) {
    const { acct, meta } = this.account(accountId);
    const last = acct.txs[acct.txs.length - 1];
    const booked = last ? last.balance_after : acct.profile.opening_balance;
    return { result: { accountId: meta.accountId, availableBalance: money(Math.max(booked, 0)), bookedBalance: { value: booked.toFixed(2), currency: 'MAD' }, authorizedOverdraft: money(0), asOf: `${addDays(acct.profile.data_end, 1)}T00:00:00Z` } };
  }

  transactions(accountId, { fromDate, toDate, direction, page = 1, pageSize = 20 }) {
    const { acct, meta } = this.account(accountId);
    pageSize = Math.min(Number(pageSize) || 20, 100);
    page = Math.max(Number(page) || 1, 1);
    const to = toDate || acct.profile.data_end;
    const from = fromDate || addDays(to, -30);
    let items = acct.txs.filter((t) => t.date >= from && t.date <= to);
    if (direction) items = items.filter((t) => t.direction === direction.toLowerCase());
    const totalItems = items.length;
    const slice = items.slice((page - 1) * pageSize, page * pageSize).map((t) => ({
      transactionId: t.id,
      bookingDate: t.date,
      valueDate: t.date,
      direction: t.direction.toUpperCase(),
      amount: money(t.amount),
      label: t.memo,
      category: CIH_CATEGORY[t.category] || 'AUTRE',
      counterparty: { name: t.counterparty, iban: null },
      reference: null,
    }));
    return { result: { accountId: meta.accountId, items: slice, pagination: { page, pageSize, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / pageSize)) } } };
  }

  createConsent({ subjectId, purposes, durationDays, channel, proof } = {}) {
    const allowed = ['PARTAGE_DONNEES_COMPTE', 'AGREGATION_MULTIBANQUE', 'SCORING_FINANCEMENT', 'COMMUNICATION_COMMERCIALE'];
    if (!subjectId || !Array.isArray(purposes) || !purposes.length || purposes.some((p) => !allowed.includes(p))) throw new CihError(422, 'VALIDATION_ERROR', 'Invalid consent request.');
    if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365) throw new CihError(422, 'VALIDATION_ERROR', 'durationDays must be 1–365.');
    if (!['APP_PARTENAIRE', 'WEB', 'AGENCE'].includes(channel)) throw new CihError(422, 'VALIDATION_ERROR', 'Invalid channel.');
    const grantedAt = nowIso();
    const c = { consentId: shortId('cns'), subjectId, status: 'GRANTED', purposes, grantedAt, expiresAt: new Date(Date.now() + durationDays * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z'), proof: proof || null };
    this.consents.set(c.consentId, c);
    return { result: { consentId: c.consentId, status: c.status, purposes, grantedAt, expiresAt: c.expiresAt } };
  }

  forecast({ accountId, horizonDays, granularity = 'WEEK' }) {
    const { acct, meta } = this.account(accountId);
    if (!this.activeConsent(meta.personId, 'PARTAGE_DONNEES_COMPTE')) throw new CihError(403, 'CONSENT_REQUIRED', 'Consent PARTAGE_DONNEES_COMPTE missing or expired.');
    const h = Number(horizonDays);
    if (![30, 60, 90].includes(h)) throw new CihError(422, 'VALIDATION_ERROR', 'horizonDays must be 30, 60 or 90.');
    const asOf = addDays(acct.profile.data_end, 1);
    const f = forecastCash(acct, { as_of: asOf, days: h });
    const step = granularity === 'DAY' ? 1 : 7;
    const points = [];
    for (let i = step - 1; i < f.path.length; i += step) {
      const p = f.path[i];
      points.push({ periodStart: granularity === 'DAY' ? p.date : addDays(p.date, -(step - 1)), expected: p.balance.toFixed(2), low: p.low.toFixed(2), high: p.high.toFixed(2) });
    }
    const alerts = f.shortfall ? [{ type: 'TENSION_TRESORERIE', periodStart: f.shortfall.first_date, message: 'Solde projeté sous zéro' }] : [];
    const drivers = f.scheduled_payments.slice(0, 5).map((s) => ({ label: `${s.counterparty} ${s.date.slice(8)}/${s.date.slice(5, 7)}`, amount: s.amount.toFixed(2) }));
    return { result: { accountId: meta.accountId, horizonDays: h, granularity, currency: 'MAD', startingBalance: f.start_balance.toFixed(2), points, alerts, drivers, generatedAt: nowIso() } };
  }

  benchmarks({ sectorCode, region, sizeBand }) {
    // Fictitious sandbox medians, as the contract states ("FICTIF_SANDBOX").
    const T = {
      ARTISANAT: { rev: 32000, ticket: 450, dso: 31, dpo: 27, digital: 0.22 },
      COMMERCE_DETAIL: { rev: 70000, ticket: 85, dso: 2, dpo: 12, digital: 0.15 },
      RESTAURATION: { rev: 62000, ticket: 38, dso: 1, dpo: 20, digital: 0.35 },
      TRANSPORT: { rev: 16000, ticket: 25, dso: 0, dpo: 5, digital: 0.05 },
    }[sectorCode];
    if (!T) throw new CihError(422, 'VALIDATION_ERROR', 'Unknown sectorCode.');
    return { result: { sectorCode, region: region || null, sizeBand: sizeBand || null, sampleSize: 400, medians: { monthlyRevenue: money(T.rev), averageTicket: money(T.ticket), dsoDays: T.dso, dpoDays: T.dpo, digitalCollectionShare: T.digital }, dataStatus: 'FICTIF_SANDBOX' } };
  }

  eligibility({ accountId, product, requestedAmount, consentId } = {}) {
    const { acct, meta } = this.account(accountId);
    if (!['DECOUVERT', 'AVANCE_FACTURE'].includes(product)) throw new CihError(422, 'VALIDATION_ERROR', 'Invalid product.');
    const c = this.consents.get(consentId);
    if (!c || c.status !== 'GRANTED' || !c.purposes.includes('SCORING_FINANCEMENT') || c.subjectId !== meta.personId) throw new CihError(403, 'CONSENT_REQUIRED', 'Consent SCORING_FINANCEMENT missing or expired.');
    const asOf = addDays(acct.profile.data_end, 1);
    const s = computeScore(acct, asOf).score;
    const monthly = summarize(acct, addDays(asOf, -90), addDays(asOf, -1)).revenue / 3;
    const score = Math.round(300 + s * 5.5);
    const max = Math.round((monthly * (s >= 70 ? 0.6 : 0.4)) / 500) * 500;
    const req = Number(requestedAmount?.value || 0);
    const eligible = s >= 55 && req <= max;
    const e = {
      eligibilityId: shortId('elg'), eligible, score, riskBand: s >= 80 ? 'A' : s >= 65 ? 'B' : s >= 55 ? 'C' : 'D',
      maxAmount: money(max), indicativeAnnualRate: s >= 80 ? 8.5 : 9.5, rateStatus: 'FICTIF_SANDBOX',
      validUntil: new Date(Date.now() + 7 * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z'),
      reasons: eligible ? ['Encaissements réguliers', 'Obligations payées chaque mois'] : [s < 55 ? 'Flux insuffisamment stables' : 'Montant demandé supérieur au maximum'],
      accountId, product,
    };
    this.eligibilities.set(e.eligibilityId, e);
    const { accountId: _a, product: _p, ...out } = e;
    return { result: out };
  }

  overdraft({ eligibilityId, accountId, amount, durationMonths, signerId, otp } = {}) {
    const e = this.eligibilities.get(eligibilityId);
    if (!e || e.accountId !== accountId || !e.eligible) throw new CihError(422, 'ELIGIBILITY_EXPIRED', 'Eligibility expired, invalid or not eligible.');
    if (Number(amount?.value) > Number(e.maxAmount.value)) throw new CihError(422, 'ELIGIBILITY_EXPIRED', 'Amount above maximum.');
    if (![3, 6, 12].includes(durationMonths)) throw new CihError(422, 'VALIDATION_ERROR', 'durationMonths must be 3, 6 or 12.');
    if (otp !== SANDBOX_OTP) throw new CihError(422, 'OTP_INVALID', 'OTP invalid or expired.');
    const start = new Date().toISOString().slice(0, 10);
    const f = { financingId: shortId('fin'), product: 'DECOUVERT', status: 'ACTIVE', authorizedAmount: money(Number(amount.value)), startDate: start, endDate: addDays(start, durationMonths * 30), indicativeAnnualRate: e.indicativeAnnualRate, signerId };
    this.financings.set(f.financingId, f);
    return { result: f };
  }

  paymentLink({ accountId, amount, description, customer, reference, expiresAt, allowedMethods } = {}) {
    this.account(accountId);
    if (!amount || !(Number(amount.value) > 0) || !description) throw new CihError(422, 'VALIDATION_ERROR', 'amount and description are required.');
    const id = shortId('plk');
    const link = { paymentLinkId: id, status: 'ACTIVE', url: `https://pay.sandbox.test/l/${id}`, amount: money(Number(amount.value)), expiresAt: expiresAt || new Date(Date.now() + 7 * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z'), createdAt: nowIso(), reference: reference || null, customer: customer || null, allowedMethods: allowedMethods || ['CARD', 'INSTANT_TRANSFER'] };
    this.links.set(id, link);
    const { reference: _r, customer: _c, allowedMethods: _m, ...out } = link;
    return { result: out };
  }

  qrCode({ accountId, type, amount, reference, expiresAt } = {}) {
    this.account(accountId);
    if (!['STATIC', 'DYNAMIC'].includes(type)) throw new CihError(422, 'VALIDATION_ERROR', 'type must be STATIC or DYNAMIC.');
    if (type === 'DYNAMIC' && !(Number(amount?.value) > 0)) throw new CihError(422, 'VALIDATION_ERROR', 'amount required for a dynamic QR.');
    return { result: { qrCodeId: shortId('qr'), type, status: 'ACTIVE', payload: '000201010212...SANDBOX...6304A1B2', imagePngBase64: '<base64>', expiresAt: expiresAt || null, reference: reference || null } };
  }

  ibanCheck({ iban, holderName } = {}) {
    const formatValid = typeof iban === 'string' && /^MA\d{26}$/.test(iban);
    return { result: { iban, formatValid, bankCode: formatValid ? iban.slice(4, 7) : null, nameMatch: formatValid ? (holderName ? 'MATCH' : 'UNAVAILABLE') : 'UNAVAILABLE', riskSignals: [], checkedAt: nowIso() } };
  }
}

// ---------- HTTP client for a real CIH sandbox mock (Prism / Postman) ----------
class HttpCih {
  constructor({ baseUrl, clientId, clientSecret }) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.token = null;
  }

  async getToken() {
    if (this.token && this.token.exp > Date.now() + 60000) return this.token.value;
    const res = await fetch(`${this.baseUrl}/invoke/pub.apigateway.oauth2/getAccessToken`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.clientId || 'mizanpro', client_secret: this.clientSecret || 'sandbox', scope: 'accounts:read insights:read consent:write financing:write collect:write controls:write' }),
    });
    if (!res.ok) throw new CihError(res.status, 'UNAUTHORIZED', 'Could not get an OAuth2 token.');
    const j = await res.json();
    this.token = { value: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
    return this.token.value;
  }

  async request(method, path, { query = {}, body, headers = {} } = {}) {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString();
    const prefix = /^https?:\/\/(127\.0\.0\.1|localhost)/.test(this.baseUrl) ? '' : BASE_PATH;
    const res = await fetch(`${this.baseUrl}${prefix}${path}${qs ? `?${qs}` : ''}`, {
      method,
      headers: { Authorization: `Bearer ${await this.getToken()}`, 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new CihError(res.status, j?.error?.code || 'INTERNAL_ERROR', j?.error?.message || `HTTP ${res.status}`);
    return j;
  }
}

// ---------- public client ----------
let singleton = null;
export function getCih() {
  if (singleton) return singleton;
  const mode = process.env.CIH_MODE || 'mock';
  const useHttp = mode === 'http' || (mode === 'proxy' && process.env.CIH_BASE_URL);
  const impl = useHttp ? new HttpCih({ baseUrl: process.env.CIH_BASE_URL || 'http://127.0.0.1:4010', clientId: process.env.CIH_CLIENT_ID, clientSecret: process.env.CIH_CLIENT_SECRET }) : new MockCih();
  const proxy = mode === 'proxy' ? new ProxyCih({ baseUrl: process.env.CIH_PROXY_URL || 'http://127.0.0.1:4020' }) : null;
  const call = (method, path, opts) => impl.request(method, path, opts);
  const idem = () => ({ 'Idempotency-Key': randomUUID() });
  singleton = {
    mode,
    _impl: useHttp ? null : impl,
    accountFor: (businessId) => ACCOUNTS[businessId] || null,
    // Data reads: `ref` is the accountId (mock/http) or the session business id (proxy, hashed inside).
    dataRef: (businessId) => (proxy ? businessId : ACCOUNTS[businessId].accountId),
    getAccountBalance: (ref) => (proxy ? proxy.getAccountBalance(ref) : call('GET', `/accounts/${ref}/balance`)),
    getAccountTransactions: (ref, q = {}) => (proxy ? proxy.getAccountTransactions(ref, q) : call('GET', `/accounts/${ref}/transactions`, { query: q })),
    createConsent: (body) => call('POST', '/consent', { body }),
    getCashFlowForecast: (q) => call('GET', '/insights/cash-flow-forecast', { query: q }),
    getSectorBenchmarks: (q) => call('GET', '/insights/sector-benchmarks', { query: q }),
    checkFinancingEligibility: (body) => call('POST', '/financing/eligibility', { body }),
    requestOverdraft: (body, key) => call('POST', '/financing/overdraft', { body, headers: key ? { 'Idempotency-Key': key } : idem() }),
    createPaymentLink: (body, key) => call('POST', '/payment-links', { body, headers: key ? { 'Idempotency-Key': key } : idem() }),
    createQrCode: (body, key) => call('POST', '/qr-codes', { body, headers: key ? { 'Idempotency-Key': key } : idem() }),
    checkIban: (body) => call('POST', '/iban-check', { body }),
  };
  return singleton;
}

export function resetCih() {
  singleton = null;
}

