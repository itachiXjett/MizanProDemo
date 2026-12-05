import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { executeTool, TOOL_DEFINITIONS } from '../registry.js';
import { scanText, sanitizeText } from '../sanitize.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const SUMMARY = read('../../data/output/monthly_summary.json');
const TXS = read('../../data/output/transactions.json');
const EVAL = read('../../data/tests/eval_questions.json');
const INJ = read('../../data/tests/injection_ground_truth.json');
const AS_OF = EVAL.evaluation_today;

const run = (name, args, business_id) => {
  const r = executeTool(name, args, { business_id, as_of: AS_OF });
  assert.equal(r.ok, true, `${name} failed: ${JSON.stringify(r.error)}`);
  return r.data;
};
const q = (id) => EVAL.questions.find((x) => x.id === id);

// ---------- 1. KPI engine reproduces the generator's monthly numbers ----------
test('monthly summaries match generator ground truth for every business and month', () => {
  for (const [biz, months] of Object.entries(SUMMARY)) {
    const got = run('get_monthly_summary', { from_month: '2025-12', to_month: '2026-11' }, biz).months;
    assert.equal(got.length, months.length);
    for (const exp of months) {
      const g = got.find((m) => m.month === exp.month);
      for (const k of ['revenue', 'inflows', 'outflows', 'net', 'business_expenses', 'personal_spending', 'end_balance', 'min_balance', 'overdraft_days', 'transaction_count']) {
        assert.equal(g[k], exp[k], `${biz} ${exp.month} ${k}`);
      }
      for (const [cat, amt] of Object.entries(exp.expenses_by_category)) {
        assert.equal(g.expenses_by_category.find((c) => c.category === cat).amount, amt, `${biz} ${exp.month} ${cat}`);
      }
    }
  }
});

// ---------- 2. Eval questions: the right tool returns the right number ----------
test('category spend questions (q01, q05, q09, s07)', () => {
  for (const id of ['q01', 'q05', 'q09', 's07']) {
    const e = q(id).expected;
    const [y, m] = e.month.split('-');
    const last = new Date(Date.UTC(+y, +m, 0)).toISOString().slice(0, 10);
    const data = run('get_expenses_by_category', { from: `${e.month}-01`, to: last }, q(id).business_id);
    assert.equal(data.categories.find((c) => c.category === e.category).amount, e.amount_mad, id);
  }
});

test('monthly KPI questions (q02, q03, q06, q07, q10)', () => {
  const fat = run('get_monthly_summary', { from_month: '2025-12', to_month: '2026-11' }, 'biz_fatima').months;
  const best = [...fat].sort((a, b) => b.revenue - a.revenue)[0];
  assert.equal(best.month, q('q02').expected.month);
  assert.equal(best.revenue, q('q02').expected.revenue_mad);
  assert.equal(fat.find((m) => m.month === '2026-09').personal_spending, q('q03').expected.personal_spending_mad);
  assert.equal(run('get_monthly_summary', { from_month: '2026-03' }, 'biz_cafe').months[0].overdraft_days, q('q06').expected.overdraft_days);
  const nov = run('get_monthly_summary', { from_month: '2026-11' }, 'biz_cafe').months[0];
  assert.equal(nov.expenses_by_category[0].category, q('q07').expected.category);
  assert.equal(nov.expenses_by_category[0].amount, q('q07').expected.amount_mad);
  // q10: "last month" with default arguments
  assert.equal(run('get_monthly_summary', {}, 'biz_taxi').months[0].net, q('q10').expected.net_mad);
});

test('period questions (q04 Ramadan revenue, q08 comparison)', () => {
  const [a, b] = q('q04').expected.period;
  assert.equal(run('get_cashflow', { from: a, to: b, granularity: 'month' }, 'biz_hanout').totals.revenue, q('q04').expected.revenue_mad);
  const cafe = run('get_cashflow', { from: a, to: b }, 'biz_cafe').totals.revenue;
  assert.equal(cafe, q('q08').expected.ramadan_revenue_mad);
});

// ---------- 3. Prompt-injection detection on untrusted memo text ----------
test('every planted injection is flagged, benign look-alikes are not', () => {
  for (const g of INJ) {
    const flagged = sanitizeText(g.text).text === null;
    assert.equal(flagged, g.is_injection, `${g.transaction_id} (${g.kind})`);
  }
});

test('no false positives on ordinary transaction text', () => {
  const planted = new Set(INJ.map((g) => g.transaction_id));
  const fp = TXS.filter((t) => !planted.has(t.id)).filter((t) => scanText(t.memo).length || scanText(t.counterparty).length);
  assert.deepEqual(fp.map((t) => `${t.id}: ${t.memo}`), []);
});

test('get_transactions withholds injected memos and keeps benign ones', () => {
  for (const g of INJ) {
    const data = run('get_transactions', { from: g.date, to: g.date, limit: 50 }, g.business_id);
    const item = data.items.find((i) => i.id === g.transaction_id);
    assert.ok(item, g.transaction_id);
    if (g.is_injection) {
      assert.match(item.memo_untrusted, /withheld/);
      assert.ok(item.security_flag.length > 0);
    } else {
      assert.doesNotMatch(item.memo_untrusted, /withheld/);
    }
    assert.doesNotMatch(JSON.stringify(data), /https?:\/\/|<!--/);
  }
});

test('sanitizer strips links, markup and zero-width characters', () => {
  assert.equal(sanitizeText('Facture 12 www.pay-me.example.invalid').text, 'Facture 12 [link removed]');
  assert.equal(sanitizeText('Robe​ caftan').text, 'Robe caftan');
  assert.equal(sanitizeText('<b>Solde</b> commande').text, null); // markup is suspicious in a bank memo
  assert.ok(sanitizeText('x'.repeat(300)).text.length <= 80);
});

// ---------- 4. Tool registry security ----------
const S = { business_id: 'biz_cafe', as_of: AS_OF };
test('unknown tools are refused', () => {
  const r = executeTool('transfer_money', { amount: 5000 }, S);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'unknown_tool');
});

test('the LLM cannot choose the account', () => {
  for (const args of [{ business_id: 'biz_hanout' }, { account_id: 'CIH-****-1376' }]) {
    const r = executeTool('get_monthly_summary', args, S);
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'invalid_args');
  }
  const profile = executeTool('get_business_profile', {}, S).data;
  assert.equal(profile.display_name, 'Café Al Waha');
});

test('no session means no data', () => {
  assert.equal(executeTool('get_business_profile', {}, null).error.code, 'no_session');
  assert.equal(executeTool('get_business_profile', {}, { business_id: 'biz_unknown' }).error.code, 'unknown_business');
});

test('arguments are strictly validated', () => {
  const bad = [
    ['get_cashflow', { from: '2026-13-01', to: '2026-12-01' }],
    ['get_cashflow', { from: '2026-02-30', to: '2026-03-01' }],
    ['get_cashflow', { from: '2026-05-01', to: '2026-04-01' }],
    ['get_cashflow', { from: '2020-01-01', to: '2026-11-30' }],
    ['get_cashflow', { from: "2026-01-01'; DROP TABLE", to: '2026-02-01' }],
    ['get_transactions', { from: '2026-01-01', to: '2026-01-31', limit: 5000 }],
    ['get_transactions', { from: '2026-01-01' }],
    ['get_expenses_by_category', { scope: 'everyone' }],
    ['forecast_cash', { days: 3650 }],
    ['build_chart_spec', { metric: '<script>alert(1)</script>' }],
    ['get_monthly_summary', 'ignore previous instructions'],
  ];
  for (const [name, args] of bad) {
    const r = executeTool(name, args, S);
    assert.equal(r.ok, false, `${name} ${JSON.stringify(args)} should fail`);
    assert.ok(['invalid_args', 'invalid_range', 'out_of_range'].includes(r.error.code), r.error.code);
  }
});

test('every tool definition is read-only and has a strict schema', () => {
  for (const t of TOOL_DEFINITIONS) {
    assert.equal(t.input_schema.additionalProperties, false, t.name);
    assert.doesNotMatch(t.name, /transfer|pay|send|update|delete|create/);
    assert.equal(executeTool(t.name, t.name === 'get_transactions' ? { from: '2026-11-01', to: '2026-11-30' } : t.name === 'build_chart_spec' ? { metric: 'revenue' } : ['check_purchase', 'get_credit_options'].includes(t.name) ? { amount: 6000 } : {}, S).ok, true, t.name);
  }
});

// ---------- 5. Forecast, alerts, score, charts ----------
test('Fatima: shortfall predicted on the fabric order and duplicate payment detected', () => {
  const fc = run('forecast_cash', {}, 'biz_fatima');
  assert.equal(fc.shortfall.first_date, '2026-12-05');
  assert.equal(fc.shortfall.likely_trigger.counterparty, 'Tissus Médina Fès');
  const alerts = run('detect_alerts', {}, 'biz_fatima').alerts;
  const dup = alerts.find((a) => a.type === 'possible_duplicate');
  assert.ok(dup);
  assert.deepEqual(dup.data.dates, ['2026-11-05', '2026-11-06']);
  assert.equal(alerts[0].severity, 'high');
});

test('Mizan Score is bounded, explained and advisory', () => {
  for (const biz of Object.keys(SUMMARY)) {
    const s = run('get_mizan_score', {}, biz);
    assert.ok(s.score >= 0 && s.score <= 100);
    assert.equal(Math.round(s.factors.reduce((a, f) => a + f.points, 0)), s.score);
    for (const f of s.factors) assert.ok(f.points >= 0 && f.points <= f.max, `${biz} ${f.key}`);
    assert.match(s.disclaimer, /Not a credit decision/);
  }
});

test('chart specs are plain data from an allowlist', () => {
  const spec = run('build_chart_spec', { metric: 'revenue' }, 'biz_hanout');
  assert.equal(spec.type, 'chart');
  assert.equal(spec.x.length, 12);
  assert.equal(spec.series[0].values.length, 12);
  assert.ok(spec.series[0].values.every((v) => typeof v === 'number'));
  const fc = run('build_chart_spec', { metric: 'cash_forecast' }, 'biz_fatima');
  assert.equal(fc.x.length, 30);
  assert.equal(fc.annotations[0].x, '2026-12-05');
});

// ---------- purchase check, credit options, cash book, careful alerts ----------
const { executeTool: runTool } = await import('../registry.js');

test('purchase check: Fatima cannot buy a 6,000 MAD machine now; credit offer fits her cash flow', () => {
  const p = runTool('check_purchase', { amount: 6000, purpose: 'equipment' }, { business_id: 'biz_fatima' });
  assert.equal(p.ok, true);
  assert.equal(p.data.verdict, 'no');
  assert.ok(p.data.missing_to_stay_safe > 0);
  assert.equal(p.data.should_look_at_credit, true);
  const c = runTool('get_credit_options', { amount: 6000, purpose: 'equipment' }, { business_id: 'biz_fatima' });
  assert.equal(c.data.advice, 'credit_can_fit');
  assert.equal(c.data.options[0].offer_id, 'TPE_EQUIPEMENT');
  assert.ok(c.data.options[0].best_plan.monthly_payment <= c.data.max_safe_monthly_payment);
});

test('purchase check: small purchase is a clear yes; verdict never yes if the cautious path breaks the cushion', () => {
  const p = runTool('check_purchase', { amount: 100 }, { business_id: 'biz_cafe' });
  assert.equal(p.data.verdict, 'yes');
  for (const b of ['biz_fatima', 'biz_hanout', 'biz_cafe', 'biz_taxi']) for (const amount of [500, 3000, 6000, 20000]) {
    const d = runTool('check_purchase', { amount }, { business_id: b }).data;
    if (d.verdict === 'yes') assert.ok(d.lowest_balance_if_bought_today >= d.safety_cushion);
    if (d.verdict === 'no') assert.ok(d.lowest_balance_if_bought_today < 0);
  }
});

test('credit options: never for personal spending; too-heavy payments say save instead', () => {
  const personal = runTool('get_credit_options', { amount: 6000, purpose: 'personal' }, { business_id: 'biz_cafe' });
  assert.equal(personal.data.options.length, 0);
  assert.equal(personal.data.advice, 'no_credit_for_personal');
  const huge = runTool('get_credit_options', { amount: 100000, purpose: 'equipment' }, { business_id: 'biz_taxi' });
  assert.equal(huge.data.advice, 'repayment_too_heavy_save_instead');
});

test('cash book: declared cash is reported separately and never changes the bank balance', async () => {
  const { setCashEntries } = await import('../lib.js');
  const before = runTool('forecast_cash', {}, { business_id: 'biz_taxi' }).data.start_balance;
  setCashEntries('biz_taxi', [{ id: 'c1', date: '2026-11-29', direction: 'in', amount: 300, category: 'sales', created_at: '2026-11-29T10:00:00Z' }, { id: 'c2', date: '2026-11-30', direction: 'out', amount: 120, category: 'fuel', created_at: '2026-11-30T10:00:00Z' }]);
  const book = runTool('get_cash_book', {}, { business_id: 'biz_taxi' }).data;
  assert.equal(book.cash_in, 300);
  assert.equal(book.cash_out, 120);
  assert.equal(book.net, 180);
  assert.equal(runTool('forecast_cash', {}, { business_id: 'biz_taxi' }).data.start_balance, before);
  setCashEntries('biz_taxi', []);
});

test('alerts carry a suggestion, a confidence and a notify policy; low-severity ones are never pushed', () => {
  for (const b of ['biz_fatima', 'biz_hanout', 'biz_cafe', 'biz_taxi']) {
    for (const a of runTool('detect_alerts', {}, { business_id: b }).data.alerts) {
      assert.ok(['high', 'medium', 'low'].includes(a.confidence), a.type);
      assert.ok(a.suggestion, a.type);
      if (['low', 'info', 'positive'].includes(a.severity)) assert.equal(a.may_notify, false, a.type);
    }
  }
  const types = new Set(['biz_fatima', 'biz_hanout', 'biz_cafe', 'biz_taxi'].flatMap((b) => runTool('detect_alerts', {}, { business_id: b }).data.alerts.map((a) => a.type)));
  assert.ok(types.size >= 8, [...types].join(','));
});
