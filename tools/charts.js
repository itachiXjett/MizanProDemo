// Builds chart SPECS (plain JSON), never code or HTML. The app renders them.
import { getCashflow, getExpensesByCategory } from './kpi.js';
import { forecastCash } from './forecast.js';
import { getMizanScore } from './score.js';

export const METRICS = ['revenue', 'expenses', 'net', 'balance', 'expenses_by_category', 'cash_forecast', 'score_history'];

export function buildChartSpec(acct, { metric, from, to, granularity = 'month', as_of }) {
  const base = { type: 'chart', unit: 'MAD', metric };
  if (['revenue', 'expenses', 'net', 'balance'].includes(metric)) {
    const cf = getCashflow(acct, { from, to, granularity });
    const pick = { revenue: (s) => s.revenue, expenses: (s) => s.outflows, net: (s) => s.net, balance: (s) => s.end_balance }[metric];
    return {
      ...base,
      chart_type: metric === 'balance' ? 'line' : 'bar',
      title_key: `chart.${metric}`,
      x: cf.series.map((s) => s.period),
      series: [{ name_key: `series.${metric}`, values: cf.series.map(pick) }],
      source: { tool: 'get_cashflow', from, to, granularity },
    };
  }
  if (metric === 'expenses_by_category') {
    const e = getExpensesByCategory(acct, { from, to, scope: 'all' });
    const top = e.categories.slice(0, 7);
    const rest = e.categories.slice(7).reduce((a, c) => a + c.amount, 0);
    const cats = rest > 0 ? [...top, { category: 'other', amount: Math.round(rest * 100) / 100 }] : top;
    return {
      ...base,
      chart_type: 'bar_horizontal',
      title_key: 'chart.expenses_by_category',
      x: cats.map((c) => `category.${c.category}`),
      series: [{ name_key: 'series.expenses', values: cats.map((c) => c.amount) }],
      source: { tool: 'get_expenses_by_category', from, to },
    };
  }
  if (metric === 'cash_forecast') {
    const f = forecastCash(acct, { as_of, days: 30 });
    return {
      ...base,
      chart_type: 'line_band',
      title_key: 'chart.cash_forecast',
      x: f.path.map((p) => p.date),
      series: [
        { name_key: 'series.projected_balance', values: f.path.map((p) => p.balance) },
        { name_key: 'series.low', values: f.path.map((p) => p.low), style: 'band_low' },
        { name_key: 'series.high', values: f.path.map((p) => p.high), style: 'band_high' },
      ],
      annotations: f.shortfall ? [{ x: f.shortfall.first_date, label_key: 'annotation.shortfall' }] : [],
      source: { tool: 'forecast_cash', as_of, days: 30 },
    };
  }
  if (metric === 'score_history') {
    const s = getMizanScore(acct, { as_of, history_months: 6 });
    return {
      ...base,
      unit: 'points',
      chart_type: 'line',
      title_key: 'chart.score_history',
      x: s.history.map((h) => h.as_of),
      series: [{ name_key: 'series.mizan_score', values: s.history.map((h) => h.score) }],
      y_range: [0, 100],
      source: { tool: 'get_mizan_score', as_of },
    };
  }
  throw new Error('unreachable');
}
