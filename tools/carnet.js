// The carnet ("l-kridi"): money customers owe the shop, copied from the owner's paper notebook.
// Kept apart from the bank account: debts never change the bank balance or the forecast.
// Customer names and notes are UNTRUSTED text (handwriting read by an AI, or typed): always sanitized.
import { r2, addDays, daysBetween, isISODate, ToolError } from './lib.js';
import { sanitizeText } from './sanitize.js';
import { forecastCash } from './forecast.js';

export const DEBT_STATUSES = ['open', 'reminded', 'paid'];
export const MAX_OPEN_DEBTS = 200;
const FIELDS = ['customer_name', 'amount', 'date', 'note', 'source'];

/** Validates one debt from the owner or a scan. Throws ToolError on bad input. */
export function validateDebt(e, { today, partial = false } = {}) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) throw new ToolError('invalid_args', 'A debt must be an object.');
  for (const k of Object.keys(e)) if (!FIELDS.includes(k)) throw new ToolError('invalid_args', `Unknown field: ${String(k).slice(0, 30)}`);
  const out = {};
  if (!partial || e.customer_name !== undefined) {
    const n = sanitizeText(e.customer_name, { max: 60 });
    if (n.text === null) throw new ToolError('invalid_args', 'This name looks suspicious. Please type it again.');
    if (!n.text || n.text === '[link removed]') throw new ToolError('invalid_args', 'customer_name is required.');
    out.customer_name = n.text;
  }
  if (!partial || e.amount !== undefined) {
    const amount = Number(e.amount);
    if (typeof e.amount === 'boolean' || !Number.isFinite(amount) || amount < 1 || amount > 50000) throw new ToolError('invalid_args', 'amount must be between 1 and 50000 MAD.');
    out.amount = r2(amount);
  }
  if (!partial || e.date !== undefined) {
    const date = e.date || today;
    if (!isISODate(date) || date > today || date < addDays(today, -365)) throw new ToolError('invalid_args', 'date must be within the last 365 days, not in the future.');
    out.date = date;
  }
  if (e.note !== undefined && e.note !== null && e.note !== '') {
    const n = sanitizeText(e.note, { max: 80 });
    out.note = n.text; // null when withheld
    if (n.text === null) out.note_withheld = true;
  } else if (!partial) out.note = null;
  if (!partial) out.source = e.source === 'scan' ? 'scan' : 'manual';
  return out;
}

/** Summary of money owed to the shop, for the agent and the dashboard. */
export function getReceivables(acct, { as_of }) {
  const all = acct.carnet || [];
  const open = all.filter((d) => d.status !== 'paid');
  const total = r2(open.reduce((a, d) => a + d.amount, 0));
  const age = (d) => Math.max(0, daysBetween(d.date, as_of));
  const buckets = { d0_30: 0, d31_90: 0, d90_plus: 0 };
  for (const d of open) {
    const a = age(d);
    const k = a <= 30 ? 'd0_30' : a <= 90 ? 'd31_90' : 'd90_plus';
    buckets[k] = r2(buckets[k] + d.amount);
  }
  const paid30 = all.filter((d) => d.status === 'paid' && d.paid_at && d.paid_at.slice(0, 10) >= addDays(as_of, -30));
  const fc = forecastCash(acct, { as_of, days: 30 });
  let covers_shortfall = null;
  if (fc.shortfall) {
    const missing = r2(Math.max(0, -fc.projected_min.balance));
    covers_shortfall = { shortfall_date: fc.shortfall.first_date, lowest_balance: fc.projected_min.balance, money_missing: missing, owed_to_you: total, covers: total >= missing };
  }
  const last = all.reduce((m, d) => {
    const t = d.paid_at && d.paid_at > (d.updated_at || d.created_at) ? d.paid_at : d.updated_at || d.created_at;
    return !m || t > m ? t : m;
  }, null);
  return {
    as_of,
    total_open: total,
    count_open: open.length,
    customers_open: new Set(open.map((d) => d.customer_name.toLowerCase())).size,
    oldest: [...open]
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount))
      .slice(0, 5)
      .map((d) => ({ debt_id: d.id, customer_name: d.customer_name, amount: d.amount, date: d.date, age_days: age(d), status: d.status })),
    by_age: buckets,
    paid_last_30_days: { count: paid30.length, amount: r2(paid30.reduce((a, d) => a + d.amount, 0)) },
    covers_shortfall,
    updated_at: last,
    note: 'Money owed to you. Not part of the bank balance.',
  };
}
