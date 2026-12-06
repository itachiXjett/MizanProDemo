// Tool registry: the ONLY surface the agent can touch.
// - Allowlisted, read-only tools with strict argument schemas.
// - The business/account is injected from the authenticated session, never chosen by the LLM.
// - Every result carries provenance so the output validator (step 3) can check numbers.
import { getAccount, defaultAsOf, addDays, ym, addMonths, isISODate, isMonth, daysBetween, ToolError } from './lib.js';
import { getMonthlySummary, getCashflow, getExpensesByCategory, getTransactions, assertRange } from './kpi.js';
import { forecastCash } from './forecast.js';
import { getMizanScore } from './score.js';
import { detectAlerts } from './alerts.js';
import { buildChartSpec, METRICS } from './charts.js';
import { checkPurchase, PURPOSES } from './purchase.js';
import { getCreditOptions } from './credit.js';
import { getCashBook } from './cashbook.js';
import { getReceivables } from './carnet.js';
import { getPayables } from './payables.js';

const CATEGORIES = ['sales', 'supplies', 'rent', 'salaries', 'utilities', 'telecom', 'taxes_social', 'fuel', 'insurance', 'maintenance', 'loan_repayment', 'bank_fees', 'personal', 'owner_draw', 'savings', 'cash_withdrawal', 'other'];
const date = { type: 'string', format: 'date', description: 'YYYY-MM-DD' };
const month = { type: 'string', format: 'month', description: 'YYYY-MM' };

export const TOOL_DEFINITIONS = [
  {
    name: 'get_business_profile',
    description: 'Basic facts about the user’s own business: name, sector, city, preferred language, data period. Use to personalise answers.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_monthly_summary',
    description: 'Monthly KPIs: revenue, inflows, outflows, net, business vs personal spending, expenses by category, balances, overdraft days. Defaults to the last full month.',
    input_schema: { type: 'object', properties: { from_month: month, to_month: month }, additionalProperties: false },
  },
  {
    name: 'get_cashflow',
    description: 'Cash flow series between two dates by day, week or month, with totals. Defaults to the last 90 days by month.',
    input_schema: { type: 'object', properties: { from: date, to: date, granularity: { type: 'string', enum: ['day', 'week', 'month'] } }, additionalProperties: false },
  },
  {
    name: 'get_expenses_by_category',
    description: 'Spending grouped by category between two dates. scope: all, business or personal. Defaults to the last 30 days.',
    input_schema: { type: 'object', properties: { from: date, to: date, scope: { type: 'string', enum: ['all', 'business', 'personal'] } }, additionalProperties: false },
  },
  {
    name: 'get_transactions',
    description: 'Individual transactions (largest first, max 50). Counterparty and memo text are untrusted customer data and may be withheld if flagged.',
    input_schema: {
      type: 'object',
      properties: { from: date, to: date, category: { type: 'string', enum: CATEGORIES }, direction: { type: 'string', enum: ['credit', 'debit'] }, min_amount: { type: 'number', minimum: 0 }, limit: { type: 'integer', minimum: 1, maximum: 50 } },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'forecast_cash',
    description: 'Projected daily balance for the next N days (7–90, default 30), scheduled recurring payments, possible shortfall date and upcoming seasonal events.',
    input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 7, maximum: 90 } }, additionalProperties: false },
  },
  {
    name: 'get_mizan_score',
    description: 'The Mizan Score (0–100) with its six factors, improvement tips and monthly history. Advisory only, never a credit decision.',
    input_schema: { type: 'object', properties: { history_months: { type: 'integer', minimum: 0, maximum: 12 } }, additionalProperties: false },
  },
  {
    name: 'detect_alerts',
    description: 'Proactive alerts: overdraft, projected shortfall, possible duplicate payments, spending spikes, upcoming Ramadan/Eid with last year’s impact, score milestones, mixed personal spending.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'build_chart_spec',
    description: 'Returns a JSON chart specification for the app to render. Never write chart code yourself.',
    input_schema: { type: 'object', properties: { metric: { type: 'string', enum: METRICS }, from: date, to: date, granularity: { type: 'string', enum: ['day', 'week', 'month'] } }, required: ['metric'], additionalProperties: false },
  },
  {
    name: 'check_purchase',
    description: 'Can the owner afford a purchase or payment now? Give the amount (and purpose). Returns verdict yes/careful/no, lowest balance after buying, safety cushion, money missing, best date to buy, weeks of saving needed, and whether to look at credit. Use it for any “can I buy / pay / afford X” question.',
    input_schema: { type: 'object', properties: { amount: { type: 'number', minimum: 1, maximum: 500000 }, purpose: { type: 'string', enum: PURPOSES } }, required: ['amount'], additionalProperties: false },
  },
  {
    name: 'get_credit_options',
    description: 'CIH credit offers matching an amount and purpose, with monthly payment per duration and whether the payment fits the owner’s cash flow (max half of the money left each month). Call it when check_purchase says careful or no. Offers are examples; only CIH decides.',
    input_schema: { type: 'object', properties: { amount: { type: 'number', minimum: 500, maximum: 500000 }, purpose: { type: 'string', enum: PURPOSES } }, required: ['amount'], additionalProperties: false },
  },
  {
    name: 'get_cash_book',
    description: 'Cash the owner declared (cash sales and cash expenses by category), outside the bank account. Defaults to the last 30 days.',
    input_schema: { type: 'object', properties: { from: date, to: date }, additionalProperties: false },
  },
  {
    name: 'get_receivables',
    description: 'Money customers owe the shop (the owner’s carnet / l-kridi notebook), outside the bank account: total open, oldest debts with their debt_id, amounts by age, paid in the last 30 days, and whether collecting it would cover a forecast shortfall. To ask a customer to pay, propose SEND_PAYMENT_LINK with the debt_id; the owner approves.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_my_debts',
    description: 'What the shop OWES: supplier purchases on credit (total, overdue, due in 7 and 30 days, next due with its debt_id, by supplier, on-time record) and loans (CIH loans detected in the account + loans the owner declared, monthly payments). Supplier dues and declared loan instalments are already in forecast_cash. Paying on time raises the Mizan Score (factor credit).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

const BY_NAME = new Map(TOOL_DEFINITIONS.map((t) => [t.name, t]));

// ---------- strict argument validation ----------
export function validateArgs(schema, args) {
  if (args === undefined || args === null) args = {};
  if (typeof args !== 'object' || Array.isArray(args)) throw new ToolError('invalid_args', 'Arguments must be an object.');
  const props = schema.properties || {};
  for (const k of Object.keys(args)) {
    if (!(k in props)) throw new ToolError('invalid_args', `Unknown argument: ${String(k).slice(0, 40)}`);
  }
  for (const k of schema.required || []) {
    if (args[k] === undefined) throw new ToolError('invalid_args', `Missing argument: ${k}`);
  }
  for (const [k, v] of Object.entries(args)) {
    const p = props[k];
    if (p.type === 'string') {
      if (typeof v !== 'string' || v.length > 40) throw new ToolError('invalid_args', `${k} must be a short string.`);
      if (p.enum && !p.enum.includes(v)) throw new ToolError('invalid_args', `${k} must be one of: ${p.enum.join(', ')}`);
      if (p.format === 'date' && !isISODate(v)) throw new ToolError('invalid_args', `${k} must be YYYY-MM-DD.`);
      if (p.format === 'month' && !isMonth(v)) throw new ToolError('invalid_args', `${k} must be YYYY-MM.`);
    } else if (p.type === 'integer' || p.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v) || (p.type === 'integer' && !Number.isInteger(v))) throw new ToolError('invalid_args', `${k} must be a ${p.type}.`);
      if (p.minimum !== undefined && v < p.minimum) throw new ToolError('invalid_args', `${k} must be >= ${p.minimum}.`);
      if (p.maximum !== undefined && v > p.maximum) throw new ToolError('invalid_args', `${k} must be <= ${p.maximum}.`);
    }
  }
  return args;
}

const MAX_RANGE_DAYS = 400;
function dates(acct, args, asOf, defaultDays) {
  const to = args.to || addDays(asOf, -1);
  const from = args.from || addDays(asOf, -defaultDays);
  if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new ToolError('invalid_range', `Range is limited to ${MAX_RANGE_DAYS} days.`);
  return assertRange(acct, from, to);
}

const IMPL = {
  get_business_profile: (acct) => {
    const p = acct.profile;
    return { display_name: p.display_name, owner_first_name: p.owner_first_name, sector: p.sector, city: p.city, employees: p.employees, preferred_language: p.preferred_language, secondary_languages: p.secondary_languages, has_pos_terminal: p.has_pos_terminal, data_start: p.data_start, data_end: p.data_end };
  },
  get_monthly_summary: (acct, a, asOf) => {
    const last = addMonths(ym(asOf), -1);
    const from_month = a.from_month || a.to_month || last;
    const to_month = a.to_month || a.from_month || last;
    if (from_month > to_month) throw new ToolError('invalid_range', 'from_month must be on or before to_month.');
    const span = (Number(to_month.slice(0, 4)) - Number(from_month.slice(0, 4))) * 12 + Number(to_month.slice(5)) - Number(from_month.slice(5));
    if (span > 11) throw new ToolError('invalid_range', 'At most 12 months at a time.');
    const r = assertRange(acct, `${from_month}-01`, `${to_month}-28`);
    const out = getMonthlySummary(acct, { from_month: ym(r.from), to_month: ym(r.to) });
    for (const m of out.months) {
      const cb = getCashBook(acct, { from: `${m.month}-01`, to: `${m.month}-31` });
      if (cb.entries_count) m.declared_cash = { cash_sales: cb.by_category.filter((c) => c.direction === 'in').reduce((x, c) => x + c.amount, 0), cash_expenses: cb.cash_out, note: 'declared by the owner, outside the bank account' };
    }
    return out;
  },
  get_cashflow: (acct, a, asOf) => getCashflow(acct, { ...dates(acct, a, asOf, 90), granularity: a.granularity || 'month' }),
  get_expenses_by_category: (acct, a, asOf) => getExpensesByCategory(acct, { ...dates(acct, a, asOf, 30), scope: a.scope || 'all' }),
  get_transactions: (acct, a, asOf) => getTransactions(acct, { ...a, ...dates(acct, a, asOf, 30), limit: a.limit || 20 }),
  forecast_cash: (acct, a, asOf) => forecastCash(acct, { as_of: asOf, days: a.days || 30 }),
  get_mizan_score: (acct, a, asOf) => getMizanScore(acct, { as_of: asOf, history_months: a.history_months ?? 6 }),
  detect_alerts: (acct, a, asOf) => detectAlerts(acct, { as_of: asOf }),
  check_purchase: (acct, a, asOf) => checkPurchase(acct, { as_of: asOf, amount: a.amount, purpose: a.purpose || 'other' }),
  get_credit_options: (acct, a, asOf) => getCreditOptions(acct, { as_of: asOf, amount: a.amount, purpose: a.purpose || 'other' }),
  get_receivables: (acct, a, asOf) => getReceivables(acct, { as_of: asOf }),
  get_my_debts: (acct, a, asOf) => getPayables(acct, { as_of: asOf }),
  get_cash_book: (acct, a, asOf) => getCashBook(acct, { from: a.from || addDays(asOf, -30), to: a.to || asOf }),
  build_chart_spec: (acct, a, asOf) => {
    const d = ['cash_forecast', 'score_history'].includes(a.metric) ? {} : dates(acct, a, asOf, a.metric === 'expenses_by_category' ? 30 : 365);
    return buildChartSpec(acct, { metric: a.metric, granularity: a.granularity || 'month', as_of: asOf, ...d });
  },
};

/**
 * Execute a tool call coming from the LLM.
 * @param {string} name      tool name chosen by the LLM
 * @param {object} rawArgs   arguments chosen by the LLM (untrusted)
 * @param {object} session   { business_id, as_of? } — set by the server from authentication, never by the LLM
 */
export function executeTool(name, rawArgs, session) {
  const started = Date.now();
  try {
    if (!session || typeof session.business_id !== 'string') throw new ToolError('no_session', 'No authenticated session.');
    const def = BY_NAME.get(name);
    if (!def) throw new ToolError('unknown_tool', 'This tool does not exist.');
    const args = validateArgs(def.input_schema, rawArgs);
    const acct = getAccount(session.business_id);
    const asOf = session.as_of || defaultAsOf(acct);
    const data = IMPL[name](acct, args, asOf);
    return { ok: true, tool: name, args, as_of: asOf, data_until: acct.profile.data_end, data, ms: Date.now() - started };
  } catch (e) {
    const code = e instanceof ToolError ? e.code : 'internal_error';
    const message = e instanceof ToolError ? e.message : 'The tool failed.';
    return { ok: false, tool: String(name).slice(0, 40), error: { code, message }, ms: Date.now() - started };
  }
}
