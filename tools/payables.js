// What the shop OWES ("je dois"): supplier purchases bought on credit, and loans.
//  - Supplier debts: entered by the owner (or proposed by Mizan and confirmed). Untrusted text: sanitized.
//  - Loans: CIH loans are detected from the account (loan_repayment instalments); other loans
//    (micro-credit association, family, supplier credit line) are entered by the owner.
// Unlike the carnet, these ARE future cash outflows: supplier dues and manual loan instalments go into
// the cash forecast, and how debts are repaid counts in the Mizan Score ("credit" factor).
import { r2, addDays, daysBetween, isISODate, ToolError, median, ym, addMonths, dayOfMonth, monthEnd } from './lib.js';
import { sanitizeText } from './sanitize.js';

export const MAX_OPEN_SUPPLIER_DEBTS = 200;
export const MAX_LOANS = 20;
const GRACE_DAYS = 3; // paid up to 3 days after the due date still counts as on time

const clean = (v, max, label) => {
  const n = sanitizeText(v, { max });
  if (n.text === null) throw new ToolError('invalid_args', `This ${label} looks suspicious. Please type it again.`);
  if (!n.text || n.text === '[link removed]') throw new ToolError('invalid_args', `${label} is required.`);
  return n.text;
};
const money = (v, max, label) => {
  const x = Number(v);
  if (typeof v === 'boolean' || !Number.isFinite(x) || x < 1 || x > max) throw new ToolError('invalid_args', `${label} must be between 1 and ${max} MAD.`);
  return r2(x);
};

/** One supplier purchase on credit. */
export function validateSupplierDebt(e, { today }) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) throw new ToolError('invalid_args', 'A supplier debt must be an object.');
  for (const k of Object.keys(e)) if (!['supplier_name', 'amount', 'purchase_date', 'due_date', 'note'].includes(k)) throw new ToolError('invalid_args', `Unknown field: ${String(k).slice(0, 30)}`);
  const purchase_date = e.purchase_date || today;
  if (!isISODate(purchase_date) || purchase_date > today || purchase_date < addDays(today, -365)) throw new ToolError('invalid_args', 'purchase_date must be within the last 365 days.');
  const due_date = e.due_date || addDays(purchase_date, 30);
  if (!isISODate(due_date) || due_date < purchase_date || due_date > addDays(today, 365)) throw new ToolError('invalid_args', 'due_date must be after the purchase and within a year.');
  const out = { supplier_name: clean(e.supplier_name, 60, 'supplier_name'), amount: money(e.amount, 200000, 'amount'), purchase_date, due_date, note: null };
  if (e.note) {
    const n = sanitizeText(e.note, { max: 80 });
    out.note = n.text;
  }
  return out;
}

/** A payment the owner made to a supplier (full or partial). */
export function validatePayment(p, debt, { today }) {
  const left = r2(debt.amount - (debt.paid || 0));
  const amount = p?.amount === undefined || p?.amount === null || p?.amount === '' ? left : money(p.amount, 200000, 'amount');
  if (amount > left + 0.005) throw new ToolError('invalid_args', `Only ${left} MAD is left to pay.`);
  const date = p?.date || today;
  if (!isISODate(date) || date > today || date < debt.purchase_date) throw new ToolError('invalid_args', 'date must be between the purchase and today.');
  return { amount: r2(amount), date };
}

/** A loan the owner declares (not a CIH loan, those are detected). */
export function validateLoan(e, { today }) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) throw new ToolError('invalid_args', 'A loan must be an object.');
  for (const k of Object.keys(e)) if (!['lender', 'remaining_amount', 'monthly_payment', 'day_of_month'].includes(k)) throw new ToolError('invalid_args', `Unknown field: ${String(k).slice(0, 30)}`);
  const remaining_amount = money(e.remaining_amount, 1000000, 'remaining_amount');
  const monthly_payment = money(e.monthly_payment, 100000, 'monthly_payment');
  if (monthly_payment > remaining_amount) throw new ToolError('invalid_args', 'monthly_payment cannot be more than what is left.');
  const day = e.day_of_month === undefined || e.day_of_month === null || e.day_of_month === '' ? dayOfMonth(today) : Number(e.day_of_month);
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new ToolError('invalid_args', 'day_of_month must be 1 to 31.');
  return { lender: clean(e.lender, 60, 'lender'), remaining_amount, monthly_payment, day_of_month: day };
}

const leftOf = (d) => r2(d.amount - (d.paid || 0));

/** CIH loans found in the account: monthly loan_repayment instalments. */
export function detectBankLoans(acct, as_of) {
  const end = addDays(as_of, -1);
  const from = addDays(as_of, -185);
  const txs = acct.txs.filter((t) => t.category === 'loan_repayment' && t.amount < 0 && t.date >= from && t.date <= end);
  const groups = new Map();
  for (const t of txs) {
    const k = t.counterparty || 'Bank';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(t);
  }
  const out = [];
  for (const [lender, list] of groups) {
    const months = new Set(list.map((t) => ym(t.date)));
    if (months.size < 2) continue;
    const day = Math.round(median(list.map((t) => dayOfMonth(t.date))));
    const last3 = [1, 2, 3].map((i) => addMonths(ym(as_of), -i)).filter((m) => m >= ym(acct.profile.data_start));
    let paid = 0;
    let onTime = 0;
    for (const m of last3) {
      const t = list.find((x) => ym(x.date) === m);
      if (!t) continue;
      paid += 1;
      if (Math.abs(dayOfMonth(t.date) - day) <= 5) onTime += 1;
    }
    const last = list.reduce((a, t) => (t.date > a ? t.date : a), list[0].date);
    out.push({
      lender,
      source: 'cih_account',
      monthly_payment: r2(median(list.map((t) => -t.amount))),
      day_of_month: day,
      months_checked: last3.length,
      months_paid: paid,
      months_on_time: onTime,
      last_payment: last,
      active: daysBetween(last, as_of) <= 45,
      memo: list[list.length - 1].memo || null,
    });
  }
  return out;
}

/** Outflows the forecast must include: supplier dues and declared-loan instalments in [as_of, as_of+days). */
export function payableSchedule(acct, as_of, days) {
  const p = acct.payables || {};
  const end = addDays(as_of, days - 1);
  const out = [];
  for (const d of p.suppliers || []) {
    if (d.status === 'paid') continue;
    const left = leftOf(d);
    if (left <= 0) continue;
    const when = d.due_date < as_of ? as_of : d.due_date; // overdue: treat as due today
    if (when <= end) out.push({ date: when, counterparty: d.supplier_name, category: 'supplier_debt', amount: -left, debt_id: d.id, overdue: d.due_date < as_of });
  }
  for (const l of p.loans || []) {
    let left = l.remaining_amount;
    for (let i = 0; i < Math.ceil(days / 28) + 1 && left > 0; i++) {
      const m = addMonths(ym(as_of), i);
      const last = dayOfMonth(monthEnd(m));
      const date = `${m}-${String(Math.min(l.day_of_month, last)).padStart(2, '0')}`;
      if (date < as_of || date > end) continue;
      const amt = Math.min(l.monthly_payment, left);
      left = r2(left - amt);
      out.push({ date, counterparty: l.lender, category: 'loan_repayment', amount: -r2(amt), loan_id: l.id });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Supplier repayment behaviour, used by the score and the tab. */
export function supplierDiscipline(acct, as_of) {
  const list = acct.payables?.suppliers || [];
  const since = addDays(as_of, -180);
  const paid = list.filter((d) => d.status === 'paid' && d.paid_at && d.paid_at.slice(0, 10) >= since);
  const paidOnTime = paid.filter((d) => d.paid_at.slice(0, 10) <= addDays(d.due_date, GRACE_DAYS)).length;
  const overdue = list.filter((d) => d.status !== 'paid' && addDays(d.due_date, GRACE_DAYS) < as_of);
  return { paid: paid.length, paid_on_time: paidOnTime, overdue_count: overdue.length, overdue_amount: r2(overdue.reduce((a, d) => a + leftOf(d), 0)) };
}

/** Everything the shop owes, for the agent, the tab and the dashboard. */
export function getPayables(acct, { as_of }) {
  const p = acct.payables || {};
  const open = (p.suppliers || []).filter((d) => d.status !== 'paid' && leftOf(d) > 0);
  const total = r2(open.reduce((a, d) => a + leftOf(d), 0));
  const row = (d) => ({ debt_id: d.id, supplier_name: d.supplier_name, amount: d.amount, left: leftOf(d), purchase_date: d.purchase_date, due_date: d.due_date, days_to_due: daysBetween(as_of, d.due_date), overdue: d.due_date < as_of });
  const bySupplier = {};
  for (const d of open) bySupplier[d.supplier_name] = r2((bySupplier[d.supplier_name] || 0) + leftOf(d));
  const due7 = open.filter((d) => d.due_date <= addDays(as_of, 7));
  const due30 = open.filter((d) => d.due_date <= addDays(as_of, 30));
  const bankLoans = detectBankLoans(acct, as_of).filter((l) => l.active);
  const manual = (p.loans || []).map((l) => ({ loan_id: l.id, lender: l.lender, source: 'declared', monthly_payment: l.monthly_payment, remaining_amount: l.remaining_amount, day_of_month: l.day_of_month }));
  const monthlyLoans = r2([...bankLoans, ...manual].reduce((a, l) => a + l.monthly_payment, 0));
  const last = [...(p.suppliers || []), ...(p.loans || [])].reduce((m, d) => {
    const t = [d.paid_at, d.updated_at, d.created_at].filter(Boolean).sort().pop();
    return !m || (t && t > m) ? t : m;
  }, null);
  return {
    as_of,
    suppliers: {
      total_owed: total,
      count_open: open.length,
      overdue: open.filter((d) => d.due_date < as_of).map(row),
      due_next_7_days: r2(due7.reduce((a, d) => a + leftOf(d), 0)),
      due_next_30_days: r2(due30.reduce((a, d) => a + leftOf(d), 0)),
      next_due: open.length ? row([...open].sort((a, b) => (a.due_date < b.due_date ? -1 : 1))[0]) : null,
      by_supplier: Object.entries(bySupplier).map(([supplier_name, amount]) => ({ supplier_name, amount })).sort((a, b) => b.amount - a.amount),
      discipline: supplierDiscipline(acct, as_of),
    },
    loans: { cih_detected: bankLoans, declared: manual, monthly_payments: monthlyLoans },
    monthly_debt_service: r2(monthlyLoans + due30.reduce((a, d) => a + leftOf(d), 0)),
    updated_at: last,
    note: 'Money the shop owes. Supplier dues and declared loan instalments are included in the cash forecast.',
  };
}
