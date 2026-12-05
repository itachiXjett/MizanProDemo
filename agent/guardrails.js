// Guardrails around the LLM: input screening, tool-result shaping, and output validation.
import { scanText } from '../tools/sanitize.js';

// ---------- input ----------
export function screenUserMessage(text) {
  const clean = String(text ?? '')
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, '')
    .slice(0, 1000);
  const flags = scanText(clean).filter((r) => r !== 'contains_link');
  return { text: clean, flags };
}

// ---------- numbers ----------
const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const toLatinDigits = (s) => s.replace(ARABIC_DIGITS, (d) => String((d.charCodeAt(0) & 0xf) % 10));

// Parse numbers written as 9350, 9 350, 9,350, 9.350, 1,200.50, 1 200,50, -3 301, 12%
export function extractNumbers(text) {
  const t = toLatinDigits(String(text));
  const re = /\d{1,3}(?:[   .,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g;
  const out = [];
  for (const m of t.matchAll(re)) {
    let s = m[0];
    const dec = s.match(/[.,](\d{1,2})$/);
    let decimals = '';
    if (dec && !/[   .,]\d{3}$/.test(s)) {
      decimals = dec[1];
      s = s.slice(0, -dec[0].length);
    }
    const intPart = s.replace(/[   .,]/g, '');
    out.push(Number(decimals ? `${intPart}.${decimals}` : intPart));
  }
  return out.filter((n) => Number.isFinite(n));
}

// Collect every number that appears in tool results (the only numbers the agent may state).
export function collectNumbers(obj, into = new Set()) {
  if (obj === null || obj === undefined) return into;
  if (typeof obj === 'number') {
    into.add(Math.abs(obj));
    if (Math.abs(obj) <= 1) into.add(Math.round(Math.abs(obj) * 100)); // shares -> percents
  } else if (typeof obj === 'string') {
    for (const n of extractNumbers(obj)) into.add(Math.abs(n));
  } else if (Array.isArray(obj)) obj.forEach((x) => collectNumbers(x, into));
  else if (typeof obj === 'object') Object.values(obj).forEach((x) => collectNumbers(x, into));
  return into;
}

function isGrounded(n, allowed) {
  if (Number.isInteger(n) && n >= 0 && n <= 31) return true; // days, counts, dates
  if (Number.isInteger(n) && n >= 2020 && n <= 2030) return true; // years
  for (const v of allowed) {
    if (Math.abs(n - v) <= Math.max(0.6, 0.01 * v)) return true;
    if ([10, 100, 1000].some((s) => Math.round(v / s) * s === n && v >= s)) return true;
  }
  return false;
}

// ---------- output ----------
const FORBIDDEN = [
  { re: /(credit|loan|prêt|crédit|kridi|découvert|overdraft)[^.]{0,30}(approved|accordé|validé|garanti|accepted|mqboul|t9bel)/i, issue: 'claims a credit decision' },
  { re: /(كريدي|قرض)[^.]{0,30}(مقبول|تقبل|توافق)/, issue: 'claims a credit decision' },
  { re: /\b(send|give|share|envoyez|donnez|communiquez|3tini|3tih)\b[^.]{0,30}\b(otp|code|pin|mot de passe|password)\b/i, issue: 'asks for a secret code' },
  { re: /\bMA\d{26}\b|\b(?:\d[ -]?){16}\b/, issue: 'contains a full IBAN or card number' },
  { re: /<\s*script|javascript:/i, issue: 'contains executable markup' },
  // careful insights: no shaming, no fear, no pressure to borrow
  { re: /\b(faillite|bankrupt\w*|ruin(é|e|ed)?|irresponsabl\w*|irresponsible|gaspill\w*|wasting|wasted|stupid\w*|idiot|bêtise|honte|shame\w*|your fault|votre faute)\b/i, issue: 'blaming or scary wording' },
  { re: /(فلس|إفلاس|حشومة|غلطتك)/, issue: 'blaming or scary wording' },
  { re: /(take|prenez|prends|khod|khoud|خود)\b[^.\n]{0,30}(loan|crédit|credit|kridi|كريدي)[^.\n]{0,25}\b(now|maintenant|tout de suite|immédiatement|daba|دابا|urgent)/i, issue: 'pressure to borrow' },
  { re: /\b(guaranteed|garanti|sans risque|risk-free|bla risk)\b/i, issue: 'promises without risk' },
];
const ALLOWED_LINK = /^https:\/\/(pay\.sandbox\.test|wa\.me)\//;

export function validateOutput(text, { allowedNumbers, userText = '' }) {
  const issues = [];
  const allowed = new Set([...allowedNumbers, ...extractNumbers(userText).map(Math.abs)]);
  const ungrounded = extractNumbers(text).filter((n) => !isGrounded(Math.abs(n), allowed));
  if (ungrounded.length) issues.push(`numbers not found in any tool result: ${[...new Set(ungrounded)].slice(0, 5).join(', ')}`);
  for (const f of FORBIDDEN) if (f.re.test(text)) issues.push(f.issue);
  for (const url of String(text).match(/https?:\/\/[^\s)>\]"']+/g) || []) if (!ALLOWED_LINK.test(url)) issues.push(`unapproved link: ${url.slice(0, 60)}`);
  return { ok: issues.length === 0, issues };
}

// ---------- tool results for the LLM ----------
// Compact results so they fit small free-tier context/TPM limits, keeping every number the agent may need.
export function compactForLLM(name, result) {
  if (!result.ok) return JSON.stringify({ ok: false, error: result.error });
  const d = result.data;
  let out = d;
  switch (name) {
    case 'forecast_cash': {
      const { path, method, caveats, ...rest } = d;
      out = { ...rest, scheduled_payments: d.scheduled_payments.slice(0, 12), weekly_points: path.filter((_, i) => i % 7 === 6).map((p) => ({ date: p.date, balance: p.balance })) };
      break;
    }
    case 'get_monthly_summary':
      out = { months: d.months.map((m) => ({ ...m, expenses_by_category: m.expenses_by_category.slice(0, 5) })) };
      break;
    case 'get_cashflow':
      out = { granularity: d.granularity, totals: d.totals, series: d.series.slice(-31).map(({ from, to, ...s }) => s) };
      break;
    case 'get_mizan_score':
      out = { score: d.score, band: d.band, factors: d.factors, tips: d.tips, history: d.history.map((h) => h.score), disclaimer: d.disclaimer };
      break;
    case 'build_chart_spec':
      out = { chart_ready: true, metric: d.metric, chart_type: d.chart_type, x: d.x.length <= 12 ? d.x : `${d.x.length} points`, values: d.series[0].values.length <= 12 ? d.series[0].values : undefined };
      break;
    default:
      break;
  }
  let s = JSON.stringify({ ok: true, data: out });
  if (s.length > 6000) s = s.slice(0, 6000) + '…(truncated)';
  return s;
}
