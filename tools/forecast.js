// Cash forecast: known recurring payments + weekday-based baseline for variable flows.
// Simple, explainable, and honest about uncertainty.
import { r2, addDays, ym, addMonths, dayOfMonth, weekday, median, mean, std, eachDay, EVENTS, monthEnd } from './lib.js';
import { payableSchedule } from './payables.js';
import { inRange, balanceAt } from './kpi.js';

const RECURRING_CATEGORIES = new Set(['rent', 'salaries', 'supplies', 'utilities', 'telecom', 'taxes_social', 'loan_repayment', 'insurance', 'personal', 'bank_fees', 'cash_withdrawal']);

// A debit stream is recurring if the same counterparty+category appears in >= 3 of the last 4 full months.
export function detectRecurring(acct, asOf) {
  const lastFull = addMonths(ym(asOf), -1);
  const months = [0, 1, 2, 3].map((i) => addMonths(lastFull, -i));
  const groups = new Map();
  for (const t of acct.txs) {
    if (t.amount >= 0 || !months.includes(ym(t.date)) || !RECURRING_CATEGORIES.has(t.category)) continue;
    const key = `${t.counterparty}||${t.category}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const out = [];
  for (const [key, txs] of groups) {
    const perMonth = new Map();
    for (const t of txs) {
      const m = ym(t.date);
      if (!perMonth.has(m)) perMonth.set(m, []);
      perMonth.get(m).push(t);
    }
    if (perMonth.size < 3) continue;
    const counts = [...perMonth.values()].map((a) => a.length);
    if (median(counts) > 2) continue; // weekly-ish streams are handled by the variable baseline
    const [counterparty, category] = key.split('||');
    const days = txs.map((t) => dayOfMonth(t.date));
    // Up to two payment days per month (e.g. supplier on the 1st and 15th)
    const perMonthCount = Math.round(median(counts));
    const sortedDays = [...new Set(days)].sort((a, b) => a - b);
    let payDays;
    if (perMonthCount === 2) {
      const pairs = [...perMonth.values()].filter((a) => a.length === 2).map((a) => a.map((t) => dayOfMonth(t.date)).sort((x, y) => x - y));
      payDays = [Math.round(median(pairs.map((p) => p[0]))), Math.round(median(pairs.map((p) => p[1])))];
    } else {
      payDays = [Math.round(median(days))];
    }
    out.push({
      counterparty,
      category,
      day_of_month: payDays.length ? payDays : [sortedDays[0]],
      typical_amount: r2(median(txs.map((t) => -t.amount))),
      months_seen: perMonth.size,
    });
  }
  return out.sort((a, b) => b.typical_amount - a.typical_amount);
}

export function forecastCash(acct, { as_of, days = 30 }) {
  const recurring = detectRecurring(acct, as_of);
  const recurringKeys = new Set(recurring.map((r) => `${r.counterparty}||${r.category}`));
  const histFrom = addDays(as_of, -56);
  const histTo = addDays(as_of, -1);
  const hist = inRange(acct.txs, histFrom, histTo);

  // Variable flows by weekday over the last 8 weeks (excludes recurring streams and savings moves)
  const variable = hist.filter((t) => !recurringKeys.has(`${t.counterparty}||${t.category}`) && t.category !== 'savings');
  const byWeekday = Array.from({ length: 7 }, () => []);
  for (const d of eachDay(histFrom, histTo)) {
    const net = variable.filter((t) => t.date === d).reduce((a, t) => a + t.amount, 0);
    byWeekday[weekday(d)].push(net);
  }
  const wdMean = byWeekday.map((v) => mean(v));
  // Weekly noise drives the uncertainty band
  const weeklyNets = [];
  for (let w = 0; w < 8; w++) {
    const a = addDays(histFrom, w * 7);
    const b = addDays(a, 6);
    weeklyNets.push(variable.filter((t) => t.date >= a && t.date <= b).reduce((s, t) => s + t.amount, 0));
  }
  const weeklyStd = std(weeklyNets);

  const start = balanceAt(acct, histTo);
  let bal = start;
  const path = [];
  const scheduled = [];
  // What the owner told us she owes: supplier dues and declared loans (CIH loans are already recurring streams)
  const owed = payableSchedule(acct, as_of, days);
  for (let i = 0; i < days; i++) {
    const d = addDays(as_of, i);
    let dayNet = wdMean[weekday(d)];
    const dom = dayOfMonth(d);
    const lastDom = dayOfMonth(monthEnd(ym(d)));
    for (const r of recurring) {
      for (const pd of r.day_of_month) {
        if (dom === Math.min(pd, lastDom)) {
          dayNet -= r.typical_amount;
          scheduled.push({ date: d, counterparty: r.counterparty, category: r.category, amount: -r.typical_amount });
        }
      }
    }
    for (const o of owed) {
      if (o.date !== d) continue;
      dayNet += o.amount;
      scheduled.push(o);
    }
    bal += dayNet;
    const band = weeklyStd * Math.sqrt((i + 1) / 7);
    path.push({ date: d, balance: r2(bal), low: r2(bal - band), high: r2(bal + band) });
  }

  const min = path.reduce((m, p) => (p.balance < m.balance ? p : m), path[0]);
  const firstNegative = path.find((p) => p.balance < 0) || null;
  const trigger = firstNegative ? scheduled.filter((s) => s.date <= firstNegative.date).slice(-1)[0] || null : null;
  const horizonEnd = addDays(as_of, days - 1);
  const upcoming_events = EVENTS.filter((e) => e.start >= as_of && e.start <= addDays(as_of, 60)).map((e) => ({ ...e, days_away: Math.round((new Date(e.start) - new Date(as_of)) / 86400000) }));

  return {
    as_of,
    horizon_days: days,
    start_balance: start,
    projected_end_balance: path[path.length - 1].balance,
    projected_min: { date: min.date, balance: min.balance },
    shortfall: firstNegative ? { first_date: firstNegative.date, projected_balance: firstNegative.balance, likely_trigger: trigger } : null,
    scheduled_payments: scheduled,
    upcoming_events,
    path,
    method: 'Recurring payments detected over the last 4 months + supplier dues and declared loan instalments + average variable cash flow per weekday over the last 8 weeks. Band = ±1 weekly standard deviation.',
    caveats: ['Does not model seasonal peaks automatically; see upcoming_events.', `Horizon ends ${horizonEnd}.`],
  };
}
