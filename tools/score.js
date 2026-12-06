// Mizan Score: an explainable 0–100 business health score.
// Advisory only. Every point comes from a named factor the owner can act on.
import { r2, clamp, addDays, mean, std, ym, addMonths } from './lib.js';
import { inRange, dailyBalances } from './kpi.js';
import { detectBankLoans, supplierDiscipline, payableSchedule } from './payables.js';

// Loans are scored on their own (factor 7), so they are not counted twice here.
const OBLIGATIONS = new Set(['rent', 'salaries', 'taxes_social', 'insurance']);

export const BANDS = [
  { min: 80, key: 'strong' },
  { min: 60, key: 'healthy' },
  { min: 40, key: 'building' },
  { min: 0, key: 'fragile' },
];

export function computeScore(acct, asOf) {
  const end = addDays(asOf, -1);
  const from90 = addDays(asOf, -90);
  const from30 = addDays(asOf, -30);
  const start = acct.profile.data_start;
  const win90 = inRange(acct.txs, from90 < start ? start : from90, end);
  const bals90 = dailyBalances(acct, from90 < start ? start : from90, end);
  const bals30 = bals90.filter((b) => b.date >= from30);
  const days90 = Math.max(1, bals90.length);

  // 1. Cash buffer: average balance vs average daily business spending (days of cover)
  const bizOut = -win90.filter((t) => t.amount < 0 && t.is_business === true).reduce((a, t) => a + t.amount, 0);
  const dailyBizOut = bizOut / days90;
  const coverDays = dailyBizOut ? mean(bals30.map((b) => b.balance)) / dailyBizOut : 0;
  const f1 = clamp(coverDays / 30, 0, 1) * 15;

  // 2. Overdraft days in the last 90 days
  const od = bals90.filter((b) => b.balance < 0).length;
  const f2 = 15 * Math.max(0, 1 - od / 30);

  // 3. Deposit regularity: weeks with sales income, and stability of weekly income
  const weekly = [];
  for (let w = 0; w < 13; w++) {
    const a = addDays(asOf, -91 + w * 7);
    const b = addDays(a, 6);
    if (b < start) continue;
    weekly.push(win90.filter((t) => t.date >= a && t.date <= b && t.category === 'sales').reduce((s, t) => s + t.amount, 0));
  }
  const activeShare = weekly.length ? weekly.filter((x) => x > 0).length / weekly.length : 0;
  const cv = mean(weekly) ? std(weekly) / mean(weekly) : 1;
  const f3 = activeShare * 10 + clamp(1 - cv, 0, 1) * 5;

  // 4. Separation of business and personal money
  const allOut = -win90.filter((t) => t.amount < 0 && t.category !== 'savings').reduce((a, t) => a + t.amount, 0);
  const mixedOut = -win90.filter((t) => t.amount < 0 && t.category !== 'savings' && t.is_business !== true).reduce((a, t) => a + t.amount, 0);
  const mixedShare = allOut ? mixedOut / allOut : 0;
  const f4 = 10 * (1 - clamp(mixedShare / 0.3, 0, 1));

  // 5. Revenue trend: last 90 days vs the 90 before (per-day averages)
  const prevFrom = addDays(asOf, -180);
  const prevTo = addDays(asOf, -91);
  const revNow = win90.filter((t) => t.category === 'sales').reduce((a, t) => a + t.amount, 0) / days90;
  const prevStart = prevFrom < start ? start : prevFrom;
  const prevDays = Math.max(0, Math.round((new Date(prevTo) - new Date(prevStart)) / 86400000) + 1);
  const revPrev = prevDays >= 30 ? inRange(acct.txs, prevStart, prevTo).filter((t) => t.category === 'sales').reduce((a, t) => a + t.amount, 0) / prevDays : null;
  const ratio = revPrev ? revNow / revPrev : 1;
  const f5 = revPrev ? clamp((ratio - 0.8) / 0.3, 0, 1) * 15 : 7.5;

  // 6. Obligations paid every month (rent, salaries, social charges, loans, insurance)
  const months = [1, 2, 3].map((i) => addMonths(ym(asOf), -i)).filter((m) => m >= ym(start));
  const lookback = [1, 2, 3, 4, 5, 6].map((i) => addMonths(ym(asOf), -i)).filter((m) => m >= ym(start));
  const obligationCats = [...new Set(acct.txs.filter((t) => OBLIGATIONS.has(t.category) && t.amount < 0).map((t) => t.category))].filter((c) => {
    const seen = lookback.filter((m) => acct.txs.some((t) => ym(t.date) === m && t.category === c && t.amount < 0)).length;
    return seen >= Math.max(2, lookback.length - 1); // monthly obligations only (quarterly ones are skipped)
  });
  let expected = 0;
  let met = 0;
  for (const m of months) {
    for (const c of obligationCats) {
      expected += 1;
      if (acct.txs.some((t) => ym(t.date) === m && t.category === c && t.amount < 0)) met += 1;
    }
  }
  const f6 = expected ? (met / expected) * 15 : 7.5;

  // 7. Loans and credit: are debts repaid on time, and is the debt load affordable?
  //    Repayment record (8 pts): CIH loan instalments paid on schedule + supplier debts paid by their due date;
  //    every supplier debt left overdue counts against. No credit history yet: neutral 4 pts.
  //    Debt load (7 pts): monthly loan instalments + supplier dues of the next 30 days vs monthly sales.
  const loans = detectBankLoans(acct, asOf).filter((l) => l.active || l.months_paid > 0);
  const sup = supplierDiscipline(acct, asOf);
  const loanEvents = loans.reduce((a, l) => a + l.months_checked, 0);
  const loanGood = loans.reduce((a, l) => a + l.months_on_time, 0);
  const events = loanEvents + sup.paid + sup.overdue_count;
  const good = loanGood + sup.paid_on_time;
  const record = events ? (good / events) * 8 : 4;
  const monthlySales = win90.filter((t) => t.category === 'sales').reduce((a, t) => a + t.amount, 0) / Math.max(1, days90 / 30);
  const declared = acct.payables?.loans || [];
  const loanService = loans.filter((l) => l.active).reduce((a, l) => a + l.monthly_payment, 0) + declared.reduce((a, l) => a + l.monthly_payment, 0);
  const supplierDue = -payableSchedule({ ...acct, payables: { suppliers: acct.payables?.suppliers || [], loans: [] } }, asOf, 30).reduce((a, s) => a + s.amount, 0);
  const service = loanService + supplierDue;
  const debtRatio = monthlySales ? service / monthlySales : service ? 1 : 0;
  const load = 7 * (1 - clamp((debtRatio - 0.15) / 0.35, 0, 1));
  const f7 = record + load;

  const factors = [
    { key: 'cash_buffer', points: r2(f1), max: 15, value: { days_of_cover: r2(coverDays) } },
    { key: 'overdraft', points: r2(f2), max: 15, value: { overdraft_days_90d: od } },
    { key: 'deposit_regularity', points: r2(f3), max: 15, value: { active_weeks_share: r2(activeShare), weekly_income_cv: r2(cv) } },
    { key: 'separation', points: r2(f4), max: 10, value: { personal_or_unclassified_share: r2(mixedShare) } },
    { key: 'revenue_trend', points: r2(f5), max: 15, value: { ratio_vs_previous_90d: revPrev ? r2(ratio) : null } },
    { key: 'obligations', points: r2(f6), max: 15, value: { months_checked: months.length, met, expected } },
    { key: 'credit', points: r2(f7), max: 15, value: { loan_instalments_checked: loanEvents, loan_instalments_on_time: loanGood, supplier_debts_paid: sup.paid, supplier_debts_paid_on_time: sup.paid_on_time, supplier_debts_overdue: sup.overdue_count, monthly_debt_service: r2(service), debt_to_sales: r2(debtRatio), no_credit_history: events === 0 } },
  ];
  const score = Math.round(factors.reduce((a, f) => a + f.points, 0));
  const band = BANDS.find((b) => score >= b.min).key;
  const tips = factors
    .map((f) => ({ factor: f.key, potential_gain: r2(f.max - f.points) }))
    .filter((t) => t.potential_gain >= 2)
    .sort((a, b) => b.potential_gain - a.potential_gain)
    .slice(0, 3);
  return { as_of: asOf, score, band, factors, tips };
}

export function getMizanScore(acct, { as_of, history_months = 6 }) {
  const current = computeScore(acct, as_of);
  const history = [];
  for (let i = history_months; i >= 1; i--) {
    const m = addMonths(ym(as_of), -i);
    const d = `${m}-01`;
    if (addDays(d, -30) < acct.profile.data_start) continue;
    history.push({ as_of: d, score: computeScore(acct, d).score });
  }
  history.push({ as_of, score: current.score });
  return {
    ...current,
    history,
    disclaimer: 'Advisory indicator for the business owner. Not a credit decision; any credit decision is made by CIH staff.',
  };
}
