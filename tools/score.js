// Mizan Score: an explainable 0–100 business health score.
// Advisory only. Every point comes from a named factor the owner can act on.
import { r2, clamp, addDays, mean, std, ym, addMonths } from './lib.js';
import { inRange, dailyBalances } from './kpi.js';

const OBLIGATIONS = new Set(['rent', 'salaries', 'taxes_social', 'loan_repayment', 'insurance']);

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
  const f1 = clamp(coverDays / 30, 0, 1) * 20;

  // 2. Overdraft days in the last 90 days
  const od = bals90.filter((b) => b.balance < 0).length;
  const f2 = 20 * Math.max(0, 1 - od / 30);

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
  const f4 = 15 * (1 - clamp(mixedShare / 0.3, 0, 1));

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

  const factors = [
    { key: 'cash_buffer', points: r2(f1), max: 20, value: { days_of_cover: r2(coverDays) } },
    { key: 'overdraft', points: r2(f2), max: 20, value: { overdraft_days_90d: od } },
    { key: 'deposit_regularity', points: r2(f3), max: 15, value: { active_weeks_share: r2(activeShare), weekly_income_cv: r2(cv) } },
    { key: 'separation', points: r2(f4), max: 15, value: { personal_or_unclassified_share: r2(mixedShare) } },
    { key: 'revenue_trend', points: r2(f5), max: 15, value: { ratio_vs_previous_90d: revPrev ? r2(ratio) : null } },
    { key: 'obligations', points: r2(f6), max: 15, value: { months_checked: months.length, met, expected } },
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
