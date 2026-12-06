// Proactive alerts: what MizanPro says before the owner asks.
// Returns structured alerts (type + data). Wording comes from i18n templates, not the LLM.
import { r2, addDays, daysBetween, EVENTS, ym, addMonths, monthStart, monthEnd } from './lib.js';
import { inRange, balanceAt, summarize } from './kpi.js';
import { forecastCash } from './forecast.js';
import { computeScore } from './score.js';
import { safetyCushion } from './purchase.js';
import { getPayables } from './payables.js';

// Suggestion attached to each alert: what MizanPro can do about it (an action type the agent may
// propose, or simple advice). Wording is written by templates or the LLM, never invented numbers.
const SUGGEST = {
  overdraft_now: { advice: 'deposit_cash_or_collect', action: 'SEND_PAYMENT_LINK' },
  cash_shortfall: { advice: 'collect_or_overdraft', action: 'REQUEST_DATA_CONSENT' },
  low_cash_ahead: { advice: 'delay_non_urgent_spending' },
  possible_duplicate: { advice: 'ask_refund', action: 'CONTACT_SUPPLIER_ABOUT_DUPLICATE' },
  spending_spike: { advice: 'check_prices_or_supplier' },
  seasonal_event: { advice: 'plan_stock_and_cash' },
  score_milestone: { advice: 'celebrate_keep_going' },
  mixed_spending: { advice: 'separate_home_and_shop' },
  sales_drop: { advice: 'call_regular_clients_send_links', action: 'SEND_PAYMENT_LINK' },
  upcoming_payment: { advice: 'keep_money_ready' },
  idle_cash: { advice: 'set_aside_savings', action: 'SET_CASH_RESERVE_GOAL' },
  high_bank_fees: { advice: 'ask_advisor_about_fees' },
  many_cash_withdrawals: { advice: 'pay_suppliers_by_transfer' },
  mostly_cash_sales: { advice: 'offer_qr_payment', action: 'CREATE_QR_CODE' },
  no_recent_deposit: { advice: 'deposit_cash_sales' },
  declare_cash_reminder: { advice: 'declare_cash_in_app', action: 'DECLARE_CASH_ENTRY' },
  best_month: { advice: 'celebrate_keep_going' },
  supplier_overdue: { advice: 'pay_or_call_supplier' },
  supplier_due_soon: { advice: 'keep_money_for_supplier' },
  money_owed: { advice: 'remind_customers_with_payment_link', action: 'SEND_PAYMENT_LINK' },
};

export function detectAlerts(acct, { as_of }) {
  const alerts = [];
  const end = addDays(as_of, -1);

  // 1. Overdraft right now
  const bal = balanceAt(acct, end);
  if (bal < 0) alerts.push({ type: 'overdraft_now', severity: 'high', data: { balance: bal } });

  // 2. Projected shortfall in the next 30 days
  const fc = forecastCash(acct, { as_of, days: 30 });
  if (fc.shortfall) {
    alerts.push({
      type: 'cash_shortfall',
      severity: 'high',
      data: {
        date: fc.shortfall.first_date,
        days_away: daysBetween(as_of, fc.shortfall.first_date),
        projected_balance: fc.shortfall.projected_balance,
        likely_trigger: fc.shortfall.likely_trigger,
      },
    });
  } else if (fc.projected_min.balance < 0.25 * Math.abs(fc.start_balance) && fc.projected_min.balance < 3000) {
    alerts.push({ type: 'low_cash_ahead', severity: 'medium', data: fc.projected_min });
  }

  // 3. Possible duplicate payment: same counterparty and amount within 3 days, in the last 30 days
  const recent = inRange(acct.txs, addDays(as_of, -30), end).filter((t) => t.amount < 0 && Math.abs(t.amount) >= 200);
  for (let i = 0; i < recent.length; i++) {
    for (let j = i + 1; j < recent.length; j++) {
      const a = recent[i];
      const b = recent[j];
      if (a.counterparty === b.counterparty && a.amount === b.amount && daysBetween(a.date, b.date) <= 3 && !['fuel', 'salaries', 'bank_fees'].includes(a.category)) {
        alerts.push({ type: 'possible_duplicate', severity: 'high', data: { counterparty: a.counterparty, amount: a.amount, dates: [a.date, b.date], transaction_ids: [a.id, b.id] } });
      }
    }
  }

  // 4. Category spending spike: last full month vs the average of the 3 months before it
  const lastM = addMonths(ym(as_of), -1);
  const lastMonth = summarize(acct, monthStart(lastM), monthEnd(lastM)).expenses_by_category;
  const prevMonths = [2, 3, 4].map((i) => addMonths(ym(as_of), -i));
  const prevAvg = {};
  for (const m of prevMonths) for (const c of summarize(acct, monthStart(m), monthEnd(m)).expenses_by_category) prevAvg[c.category] = (prevAvg[c.category] || 0) + c.amount / 3;
  for (const c of lastMonth) {
    if (['savings', 'cash_withdrawal'].includes(c.category)) continue;
    const avg = prevAvg[c.category] || 0;
    const nPayments = inRange(acct.txs, monthStart(lastM), monthEnd(lastM)).filter((t) => t.category === c.category && t.amount < 0).length;
    if (avg > 0 && c.amount > 1.4 * avg && c.amount - avg >= 1000 && nPayments >= 2) {
      alerts.push({ type: 'spending_spike', severity: 'medium', data: { category: c.category, month: lastM, amount: c.amount, usual_monthly: r2(avg), increase_pct: Math.round((c.amount / avg - 1) * 100) } });
    }
  }

  // 5. Seasonal event coming up, with what happened last time
  for (const e of EVENTS) {
    const away = daysBetween(as_of, e.start);
    if (away <= 0 || away > 75) continue;
    const last = EVENTS.filter((x) => x.key === e.key && x.end < as_of).slice(-1)[0];
    let lastImpact = null;
    if (last) {
      const len = daysBetween(last.start, last.end) + 1;
      const during = summarize(acct, last.start, last.end).revenue / len;
      const before = summarize(acct, addDays(last.start, -30), addDays(last.start, -1)).revenue / 30;
      if (before > 0) lastImpact = { period: [last.start, last.end], revenue_change_pct: Math.round((during / before - 1) * 100) };
    }
    alerts.push({ type: 'seasonal_event', severity: 'info', data: { event: e.key, starts: e.start, days_away: away, last_time: lastImpact } });
  }

  // 6. Score milestone (crossed 60 or 70 in the last 30 days)
  const now = computeScore(acct, as_of).score;
  const before = computeScore(acct, addDays(as_of, -30)).score;
  for (const threshold of [70, 60]) {
    if (before < threshold && now >= threshold) {
      alerts.push({ type: 'score_milestone', severity: 'positive', data: { threshold, score: now, previous: before } });
      break;
    }
  }

  // 7. Personal spending share is high (mixing money)
  const s = summarize(acct, addDays(as_of, -30), end);
  const spent = s.outflows - (s.expenses_by_category.find((c) => c.category === 'savings')?.amount || 0);
  const mixedShare = spent ? (s.personal_spending + s.unclassified_spending) / spent : 0;
  if (mixedShare > 0.2) alerts.push({ type: 'mixed_spending', severity: 'low', data: { personal_or_unclassified_share: r2(mixedShare), amount: r2(s.personal_spending + s.unclassified_spending) } });

  // ---------- more suggestion cases ----------
  const historyDays = daysBetween(acct.profile.data_start, as_of);
  const cushion = safetyCushion(acct, as_of);

  // 8. Sales dropping: last 30 days vs the average 30 days of the 90 before (needs 4 months of data)
  if (historyDays >= 120) {
    const now30 = summarize(acct, addDays(as_of, -30), end).revenue;
    const prev = summarize(acct, addDays(as_of, -120), addDays(as_of, -31)).revenue / 3;
    if (prev > 0 && now30 < 0.75 * prev && prev - now30 >= 1000) {
      const nearSeason = EVENTS.some((e) => Math.abs(daysBetween(e.start, as_of)) <= 30);
      alerts.push({ type: 'sales_drop', severity: 'medium', confidence: nearSeason ? 'medium' : 'high', data: { last_30_days: r2(now30), usual_30_days: r2(prev), drop_pct: Math.round((1 - now30 / prev) * 100), near_season: nearSeason } });
    }
  }

  // 9. Big payment in the next 7 days (a reminder, even when there is enough money)
  if (!fc.shortfall) {
    const soon = fc.scheduled_payments.filter((p) => daysBetween(as_of, p.date) <= 7 && Math.abs(p.amount) >= 1000);
    if (soon.length) alerts.push({ type: 'upcoming_payment', severity: 'info', data: { date: soon[0].date, counterparty: soon[0].counterparty, category: soon[0].category, amount: Math.abs(soon[0].amount), enough_money: fc.projected_min.balance >= 0 } });
  }

  // 10. Money sleeping on the account: well above the cushion all month
  if (fc.projected_min.balance > 3 * cushion && bal > 3 * cushion) {
    const weekly = Math.max(50, Math.round((fc.projected_min.balance - 2 * cushion) / 4 / 50) * 50);
    alerts.push({ type: 'idle_cash', severity: 'positive', data: { balance: bal, lowest_next_30_days: fc.projected_min.balance, safety_cushion: cushion, suggested_weekly_saving: weekly } });
  }

  // 11. Bank fees high (last 30 days)
  const fees = s.expenses_by_category.find((c) => c.category === 'bank_fees')?.amount || 0;
  if (fees >= 150) alerts.push({ type: 'high_bank_fees', severity: 'low', data: { amount: fees } });

  // 12. Many cash withdrawals: money leaves the bank and becomes invisible
  const withdrawals = inRange(acct.txs, addDays(as_of, -30), end).filter((t) => t.category === 'cash_withdrawal');
  const wTotal = r2(-withdrawals.reduce((a, t) => a + t.amount, 0));
  if (withdrawals.length >= 4 && wTotal >= 3000) alerts.push({ type: 'many_cash_withdrawals', severity: 'low', data: { count: withdrawals.length, total: wTotal } });

  // 13. Most sales arrive as cash deposits: suggest QR / payment links
  const sales = inRange(acct.txs, addDays(as_of, -60), end).filter((t) => t.category === 'sales');
  const salesTotal = sales.reduce((a, t) => a + t.amount, 0);
  const cashShare = salesTotal ? sales.filter((t) => t.channel === 'cash_deposit').reduce((a, t) => a + t.amount, 0) / salesTotal : 0;
  if (sales.length >= 10 && cashShare >= 0.6) alerts.push({ type: 'mostly_cash_sales', severity: 'low', data: { cash_share: r2(cashShare), has_pos_terminal: acct.profile.has_pos_terminal } });

  // 14. No sales deposit for a while although the owner usually deposits every week
  const lastDeposit = [...sales].reverse().find((t) => t.channel === 'cash_deposit');
  const depositsPerWeek = sales.filter((t) => t.channel === 'cash_deposit').length / (60 / 7);
  if (lastDeposit && depositsPerWeek >= 1 && daysBetween(lastDeposit.date, as_of) >= 10) alerts.push({ type: 'no_recent_deposit', severity: 'low', data: { last_deposit: lastDeposit.date, days_since: daysBetween(lastDeposit.date, as_of) } });

  // 15. Remind to declare cash (only if the owner started a cash book and stopped)
  const cash = acct.cash || [];
  if (cash.length) {
    const lastCash = cash.reduce((m, e) => (e.date > m ? e.date : m), '0000');
    if (daysBetween(lastCash, as_of) >= 7) alerts.push({ type: 'declare_cash_reminder', severity: 'info', data: { last_entry: lastCash, days_since: daysBetween(lastCash, as_of) } });
  }

  // 15b. Money owed to the shop (the carnet): worth collecting, especially before a shortfall
  const open = (acct.carnet || []).filter((d) => d.status !== 'paid');
  if (open.length) {
    const total = r2(open.reduce((a, d) => a + d.amount, 0));
    const oldest = [...open].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount))[0];
    const oldestAge = daysBetween(oldest.date, as_of);
    if (total >= 500 || oldestAge > 60) {
      const missing = fc.shortfall ? r2(Math.max(0, -fc.projected_min.balance)) : 0;
      const covers = Boolean(fc.shortfall) && total >= missing;
      alerts.push({
        type: 'money_owed',
        severity: fc.shortfall ? 'high' : 'medium',
        data: {
          total_open: total,
          customers: new Set(open.map((d) => d.customer_name.toLowerCase())).size,
          oldest: { debt_id: oldest.id, customer_name: oldest.customer_name, amount: oldest.amount, age_days: oldestAge, status: oldest.status },
          shortfall_date: fc.shortfall ? fc.shortfall.first_date : null,
          money_missing: fc.shortfall ? missing : null,
          covers_shortfall: covers,
        },
      });
    }
  }

  // 16. Best month (positive)
  if (historyDays >= 180) {
    const months = [];
    for (let i = 1; i <= 12; i++) {
      const m = addMonths(ym(as_of), -i);
      if (monthStart(m) < acct.profile.data_start) break;
      months.push({ m, rev: summarize(acct, monthStart(m), monthEnd(m)).revenue });
    }
    if (months.length >= 6 && months[0].rev > 0 && months[0].rev >= Math.max(...months.map((x) => x.rev))) alerts.push({ type: 'best_month', severity: 'positive', data: { month: months[0].m, revenue: months[0].rev, months_compared: months.length } });
  }

  // 17. Supplier debts: overdue, or due within 7 days (paying on time protects the score)
  const pay = getPayables(acct, { as_of });
  if (pay.suppliers.overdue.length) {
    const o = pay.suppliers.overdue;
    alerts.push({ type: 'supplier_overdue', severity: 'medium', confidence: 'high', data: { count: o.length, amount: o.reduce((a, d) => r2(a + d.left), 0), oldest: o.sort((a, b) => (a.due_date < b.due_date ? -1 : 1))[0] } });
  } else if (pay.suppliers.next_due && pay.suppliers.next_due.days_to_due <= 7) {
    const n = pay.suppliers.next_due;
    const p = fc.path.find((x) => x.date === n.due_date);
    alerts.push({ type: 'supplier_due_soon', severity: 'info', confidence: 'high', data: { supplier_name: n.supplier_name, amount: n.left, due_date: n.due_date, days: n.days_to_due, enough_money: p ? p.balance >= 0 : null } });
  }

  // ---------- careful insights: confidence, data basis, notify policy ----------
  for (const a of alerts) {
    if (!a.confidence) {
      if (a.type === 'cash_shortfall') {
        const p = fc.path.find((x) => x.date === a.data.date);
        a.confidence = p && p.high < 0 ? 'high' : 'medium'; // even the optimistic path is negative -> high
        a.data.certainty = a.confidence === 'high' ? 'likely' : 'possible';
      } else if (a.type === 'spending_spike') a.confidence = historyDays >= 150 ? 'high' : 'medium';
      else if (a.type === 'possible_duplicate') a.confidence = 'medium'; // could be two real orders
      else a.confidence = 'high';
    }
    a.basis = { history_days: historyDays, data_until: acct.profile.data_end };
    a.suggestion = SUGGEST[a.type] || null;
    // Only confident, important alerts may be pushed as notifications; the rest wait in the app.
    a.may_notify = ['high', 'medium'].includes(a.severity) && a.confidence !== 'low';
  }
  // Not enough history: drop trend-based insights instead of guessing
  const filtered = historyDays < 60 ? alerts.filter((a) => !['spending_spike', 'sales_drop', 'best_month', 'seasonal_event'].includes(a.type)) : alerts;

  const order = { high: 0, medium: 1, positive: 2, info: 3, low: 4 };
  return { as_of, data_until: acct.profile.data_end, alerts: filtered.sort((a, b) => order[a.severity] - order[b.severity]), rules: 'Notify only when may_notify is true. Say "possible" when confidence is medium. Max one push a day.' };
}

