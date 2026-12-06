// Shared helpers: data access, dates, errors, rounding.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export class ToolError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

// ---------- numbers ----------
export const r2 = (x) => Math.round(x * 100) / 100;
export const sum = (txs) => r2(txs.reduce((a, t) => a + t.amount, 0));
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
export const std = (arr) => {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
};

// ---------- dates (all ISO strings, UTC) ----------
const DAY = 86400000;
export const toDate = (s) => new Date(s + 'T00:00:00Z');
export const iso = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => iso(new Date(toDate(s).getTime() + n * DAY));
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);
export const ym = (s) => s.slice(0, 7);
export const monthStart = (m) => `${m}-01`;
export const monthEnd = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return iso(new Date(Date.UTC(y, mo, 0)));
};
export const addMonths = (m, n) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return iso(d).slice(0, 7);
};
export const dayOfMonth = (s) => Number(s.slice(8, 10));
export const weekday = (s) => toDate(s).getUTCDay();
export function* eachDay(from, to) {
  for (let d = from; d <= to; d = addDays(d, 1)) yield d;
}
export const isISODate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toDate(s).getTime()) && iso(toDate(s)) === s;
export const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

// Known seasonal events (approximate, ±1 day; Morocco follows local moon sighting).
export const EVENTS = [
  { key: 'ramadan', start: '2026-02-18', end: '2026-03-19' },
  { key: 'eid_al_fitr', start: '2026-03-20', end: '2026-03-21' },
  { key: 'eid_al_adha', start: '2026-05-27', end: '2026-05-28' },
  { key: 'back_to_school', start: '2026-09-07', end: '2026-09-07' },
  { key: 'ramadan', start: '2027-02-08', end: '2027-03-09' },
  { key: 'eid_al_fitr', start: '2027-03-10', end: '2027-03-11' },
];

// ---------- data access ----------
// Works locally and inside a bundled Netlify Function (files shipped via netlify.toml included_files).
export function dataDir() {
  const candidates = [process.env.MIZAN_DATA_DIR, join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'output'), join(process.cwd(), 'data', 'output'), '/var/task/data/output'].filter(Boolean);
  return candidates.find((d) => existsSync(join(d, 'businesses.json'))) || candidates[1];
}
const DEFAULT_DIR = dataDir();
let store = null;

// Load from disk (default) or inject pre-parsed data (useful for serverless bundles).
export function loadData({ dir = DEFAULT_DIR, businesses, transactions } = {}) {
  const b = businesses || JSON.parse(readFileSync(join(dir, 'businesses.json'), 'utf8'));
  const t = transactions || JSON.parse(readFileSync(join(dir, 'transactions.json'), 'utf8'));
  const byBiz = new Map(b.map((x) => [x.business_id, []]));
  for (const tx of t) byBiz.get(tx.business_id)?.push(tx);
  for (const arr of byBiz.values()) arr.sort((x, y) => (x.date === y.date ? (x.id < y.id ? -1 : 1) : x.date < y.date ? -1 : 1));
  store = { businesses: b, byBiz, loaded_at: new Date().toISOString(), source: 'synthetic' };
  return store;
}

export const dataInfo = () => (store ? { loaded_at: store.loaded_at, source: store.source } : null);

// ---------- declared cash (the owner's cash book, kept outside the bank account) ----------
const cashBooks = new Map();
export function setCashEntries(businessId, entries) {
  cashBooks.set(businessId, Array.isArray(entries) ? entries : []);
}

// ---------- carnet (money customers owe the shop, from the paper notebook; outside the bank account) ----------
const carnets = new Map();
export function setCarnet(businessId, debts) {
  carnets.set(businessId, Array.isArray(debts) ? debts : []);
}

// ---------- what the shop owes: supplier debts and declared loans (outflows: they feed the forecast) ----------
const payablesStore = new Map();
export function setPayables(businessId, p) {
  payablesStore.set(businessId, { suppliers: Array.isArray(p?.suppliers) ? p.suppliers : [], loans: Array.isArray(p?.loans) ? p.loans : [] });
}

// The ONLY way tools reach data: by the business id of the authenticated session.
export function getAccount(businessId) {
  if (!store) loadData();
  const profile = store.businesses.find((b) => b.business_id === businessId);
  if (!profile) throw new ToolError('unknown_business', 'No account for this session.');
  return { profile, txs: store.byBiz.get(businessId), cash: cashBooks.get(businessId) || [], carnet: carnets.get(businessId) || [], payables: payablesStore.get(businessId) || { suppliers: [], loans: [] } };
}

export const defaultAsOf = (acct) => addDays(acct.profile.data_end, 1);
