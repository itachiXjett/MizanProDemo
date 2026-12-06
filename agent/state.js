// Everything the dashboard needs in one call.
import { executeTool } from '../tools/registry.js';
import { getAccount, defaultAsOf, addDays, addMonths, setCashEntries, setCarnet, dataInfo } from '../tools/lib.js';
import { getCashBook } from '../tools/cashbook.js';
import { ensureData } from './data.js';
import { integrationStatus, getCih } from '../cih/connector.js';
import { loadMemory } from './memory.js';
import { providerChain } from './llm.js';
import { syncPayables } from './payables.js';

export const BUSINESSES = ['biz_fatima', 'biz_hanout', 'biz_cafe', 'biz_taxi'];

export async function getState(businessId) {
  await ensureData();
  const mem0 = await loadMemory(businessId);
  setCashEntries(businessId, mem0.cash_entries);
  setCarnet(businessId, mem0.carnet);
  syncPayables(mem0, businessId);
  const acct = getAccount(businessId);
  const as_of = defaultAsOf(acct);
  const s = { business_id: businessId, as_of };
  const t = (name, args = {}) => {
    const r = executeTool(name, args, s);
    return r.ok ? r.data : null;
  };
  const mem = mem0;
  // "Last updated on …": bank figures come from the last CIH import; the cash book from the last declaration.
  const info = dataInfo();
  const bankUpdated = info?.loaded_at || null;
  const stamp = (o) => (o ? { ...o, updated_at: bankUpdated } : o);
  const cashBook = getCashBook(acct, { from: addDays(as_of, -30), to: addDays(as_of, -1) });
  const lastMonth = t('get_monthly_summary').months[0];
  const prevM = addMonths(lastMonth.month, -1);
  const prevMonth = prevM >= acct.profile.data_start.slice(0, 7) ? t('get_monthly_summary', { from_month: prevM }).months[0] : null;
  return {
    as_of,
    profile: t('get_business_profile'),
    freshness: { bank_updated_at: bankUpdated, bank_data_until: acct.profile.data_end, source: info?.source || null, cash_updated_at: cashBook.updated_at },
    kpis: { last_month: stamp(lastMonth), previous_month: prevMonth, balance: { value: t('forecast_cash').start_balance, updated_at: bankUpdated } },
    score: stamp(t('get_mizan_score')),
    alerts: t('detect_alerts').alerts,
    alerts_updated_at: bankUpdated,
    forecast: stamp(t('forecast_cash')),
    cash_book: cashBook,
    charts: {
      revenue: stamp(t('build_chart_spec', { metric: 'revenue', from: acct.profile.data_start, to: acct.profile.data_end })),
      expenses: stamp(t('build_chart_spec', { metric: 'expenses_by_category', from: addDays(as_of, -30), to: addDays(as_of, -1) })),
      cash_forecast: stamp(t('build_chart_spec', { metric: 'cash_forecast' })),
      score_history: stamp(t('build_chart_spec', { metric: 'score_history' })),
    },
    agent: {
      pending_actions: mem.actions.filter((a) => a.status === 'pending'),
      recent_actions: mem.actions.filter((a) => a.status !== 'pending').slice(-10).reverse(),
      notifications: mem.notifications.slice(-10).reverse(),
      tasks: mem.tasks.slice(-10).reverse(),
      consents: mem.consents,
      audit: mem.audit.slice(-15).reverse(),
      brain_chain: providerChain(),
    },
    cih: { mode: getCih().mode, integration: integrationStatus(getCih().mode) },
  };
}
