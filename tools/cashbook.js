// The owner's cash book: cash sales and cash expenses the owner declares in the app.
// Kept apart from the bank account: declared cash never changes the bank balance or the forecast.
import { r2, addDays, ToolError } from './lib.js';

export const CASH_CATEGORIES = {
  in: ['sales', 'other_income'],
  out: ['supplies', 'rent', 'salaries', 'fuel', 'transport', 'utilities', 'maintenance', 'personal', 'other'],
};

export function validateCashEntry(e, { today }) {
  const direction = e?.direction;
  if (!['in', 'out'].includes(direction)) throw new ToolError('invalid_args', 'direction must be in or out.');
  const amount = Number(e.amount);
  if (!Number.isFinite(amount) || amount < 1 || amount > 200000) throw new ToolError('invalid_args', 'amount must be between 1 and 200000 MAD.');
  if (!CASH_CATEGORIES[direction].includes(e.category)) throw new ToolError('invalid_args', `category must be one of: ${CASH_CATEGORIES[direction].join(', ')}`);
  const date = e.date || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || date < addDays(today, -60)) throw new ToolError('invalid_args', 'date must be within the last 60 days.');
  return { direction, amount: r2(amount), category: e.category, date };
}

export function getCashBook(acct, { from, to }) {
  const all = acct.cash || [];
  const entries = all.filter((e) => e.date >= from && e.date <= to);
  const by = {};
  for (const e of entries) {
    const k = `${e.direction}:${e.category}`;
    by[k] = r2((by[k] || 0) + e.amount);
  }
  const cashIn = r2(entries.filter((e) => e.direction === 'in').reduce((a, e) => a + e.amount, 0));
  const cashOut = r2(entries.filter((e) => e.direction === 'out').reduce((a, e) => a + e.amount, 0));
  const last = all.reduce((m, e) => (!m || e.created_at > m ? e.created_at : m), null);
  return {
    from,
    to,
    entries_count: entries.length,
    cash_in: cashIn,
    cash_out: cashOut,
    net: r2(cashIn - cashOut),
    by_category: Object.entries(by).map(([k, amount]) => ({ direction: k.split(':')[0], category: k.split(':')[1], amount })).sort((a, b) => b.amount - a.amount),
    recent: [...entries].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 10).map(({ id, date, direction, amount, category }) => ({ id, date, direction, amount, category })),
    updated_at: last,
    note: 'Declared by the owner. Not part of the bank balance.',
  };
}
