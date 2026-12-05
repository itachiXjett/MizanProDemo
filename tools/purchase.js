// "Can I buy this?" — a careful, explainable affordability check.
// Uses the cash forecast (with its uncertainty band) and keeps a safety cushion of one week of
// business spending (one week). Never says "yes" if the cautious path would go below the cushion.
import { r2, addDays, ToolError } from './lib.js';
import { summarize } from './kpi.js';
import { forecastCash } from './forecast.js';

export const PURPOSES = ['equipment', 'stock', 'rent_or_bills', 'personal', 'other'];

export function safetyCushion(acct, as_of) {
  const s = summarize(acct, addDays(as_of, -90), addDays(as_of, -1));
  const daily = s.business_expenses / 90;
  return Math.max(500, Math.round((daily * 7) / 100) * 100);
}

// Average money left at the end of a month (inflows - outflows, without savings moves), last 3 months.
export function monthlyFreeCash(acct, as_of) {
  const s = summarize(acct, addDays(as_of, -90), addDays(as_of, -1));
  const savings = s.expenses_by_category.find((c) => c.category === 'savings')?.amount || 0;
  return r2((s.net + savings) / 3);
}

export function checkPurchase(acct, { as_of, amount, purpose = 'other' }) {
  if (!(amount > 0)) throw new ToolError('invalid_args', 'amount must be positive.');
  const fc = forecastCash(acct, { as_of, days: 30 });
  const cushion = safetyCushion(acct, as_of);
  const path = fc.path;

  // If bought today
  const minAfter = r2(Math.min(...path.map((p) => p.balance)) - amount);
  const minAfterCautious = r2(Math.min(...path.map((p) => p.low)) - amount);
  const lowest = path.reduce((m, p) => (p.balance < m.balance ? p : m), path[0]);
  const alreadyShort = lowest.balance < 0; // the account goes below zero even without this purchase

  let verdict;
  if (minAfterCautious >= cushion) verdict = 'yes';
  else if (minAfter >= 0) verdict = 'careful';
  else verdict = 'no';

  // Earliest day in the next 30 days where buying keeps the balance above the cushion afterwards
  let bestDate = null;
  if (verdict !== 'yes') {
    for (let i = 1; i < path.length; i++) {
      const after = Math.min(...path.slice(i).map((p) => p.balance)) - amount;
      if (after >= cushion) {
        bestDate = path[i].date;
        break;
      }
    }
  }

  const missing = verdict === 'yes' ? 0 : Math.ceil(Math.max(0, cushion - minAfter) / 100) * 100;
  const free = monthlyFreeCash(acct, as_of);
  const weeklyFree = r2(free / 4.3);
  const weeksToSave = verdict !== 'yes' && weeklyFree > 0 ? Math.ceil(missing / weeklyFree) : null;
  const nextBig = fc.scheduled_payments.find((x) => Math.abs(x.amount) >= 1000) || null;
  const cashInHand = r2((acct.cash || []).reduce((a, e) => a + (e.direction === 'in' ? e.amount : -e.amount), 0));

  return {
    as_of,
    amount,
    purpose,
    verdict, // yes | careful | no
    already_short_without_purchase: alreadyShort,
    lowest_balance_without_purchase: lowest.balance,
    balance_today: fc.start_balance,
    lowest_balance_if_bought_today: minAfter,
    lowest_balance_date: lowest.date,
    safety_cushion: cushion,
    missing_to_stay_safe: missing,
    best_date_to_buy: bestDate,
    weekly_free_cash: weeklyFree,
    weeks_to_save: weeksToSave,
    next_big_payment: nextBig ? { date: nextBig.date, counterparty: nextBig.counterparty, amount: Math.abs(nextBig.amount) } : null,
    declared_cash_in_hand: cashInHand > 0 ? cashInHand : 0,
    should_look_at_credit: verdict !== 'yes' && purpose !== 'personal',
    certainty: verdict === 'yes' || minAfter < 0 ? 'clear' : 'uncertain',
    method: 'Forecast of the next 30 days (cautious path = low band) minus the purchase, compared with a cushion of one week of business spending.',
  };
}
