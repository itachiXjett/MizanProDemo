// The agent loop: perceive (trigger) -> plan/act with tools -> observe -> answer/notify.
import { executeTool, TOOL_DEFINITIONS } from '../tools/registry.js';
import { getAccount, defaultAsOf, ym, setCashEntries, setCarnet } from '../tools/lib.js';
import { ensureData } from './data.js';
import { sanitizeText } from '../tools/sanitize.js';
import { AGENT_TOOL_DEFINITIONS, AGENT_TOOL_NAMES, executeAgentTool, hydrateSandbox, decideAction } from './actions.js';
import { chat } from './llm.js';
import { loadMemory, saveMemory, audit } from './memory.js';
import { hashId } from './identity.js';
import { screenUserMessage, validateOutput, collectNumbers, compactForLLM } from './guardrails.js';
import { systemPrompt, triggerMessage, memorySummary } from './prompts.js';
import { syncPayables } from './payables.js';

const MAX_STEPS = 8;
const MAX_CALLS_PER_STEP = 4;
const toOpenAI = (d) => ({ type: 'function', function: { name: d.name, description: d.description, parameters: d.input_schema } });
export const ALL_TOOLS = [...TOOL_DEFINITIONS, ...AGENT_TOOL_DEFINITIONS].map(toOpenAI);

const FALLBACK = {
  darija_ar: 'سمح ليا، ما قدرتش نتأكد من الجواب ديالي. عاود سولني بطريقة أخرى.',
  darija_latin: 'Smeh liya, ma qdertch nt2ekked mn jawab dyali. 3awed swelni b tari9a okhra.',
  fr: 'Désolé, je n’ai pas pu vérifier ma réponse. Pouvez-vous reformuler votre question ?',
  en: 'Sorry, I couldn’t verify my answer. Could you rephrase your question?',
  tzm: 'Désolé, je n’ai pas pu vérifier ma réponse. Pouvez-vous reformuler votre question ?',
  ar: 'عذرًا، لم أتمكن من التحقق من إجابتي. هل يمكنك إعادة صياغة سؤالك؟',
};

export function alertKey(a, asOf) {
  const d = a.data || {};
  switch (a.type) {
    case 'possible_duplicate': return `dup:${(d.transaction_ids || []).join('+')}`;
    case 'cash_shortfall': return `shortfall:${d.date}`;
    case 'low_cash_ahead': return `lowcash:${d.date}`;
    case 'seasonal_event': return `season:${d.event}:${d.starts}`;
    case 'spending_spike': return `spike:${d.category}:${d.month}`;
    case 'score_milestone': return `score:${d.threshold}:${ym(asOf)}`;
    case 'overdraft_now': return `overdraft:${asOf}`;
    case 'mixed_spending': return `mixed:${ym(asOf)}`;
    case 'upcoming_payment': return `upcoming:${d.counterparty}:${d.date}`;
    case 'money_owed': return `owed:${d.oldest?.debt_id}:${d.covers_shortfall ? 'covers' : 'open'}`;
    default: return `${a.type}:${ym(asOf)}`; // other suggestions: at most once a month
  }
}

function sanitizeEvent(event) {
  const safe = (v) => (typeof v === 'string' ? sanitizeText(v, { max: 80 }).text ?? '[withheld]' : v);
  const data = {};
  for (const [k, v] of Object.entries(event.data || {})) data[k] = v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, safe(b)])) : safe(v);
  return { id: event.id, type: event.type, createdAt: event.createdAt, data };
}

/**
 * Run the agent once.
 * trigger: { type: 'user_message', text } | { type: 'daily_check' } | { type: 'event', event }
 */
export async function runAgent({ businessId, trigger, history = [], asOf, chatFn = chat }) {
  await ensureData();
  const acct = getAccount(businessId);
  const as_of = asOf || defaultAsOf(acct);
  const profile = acct.profile;
  const mem = await loadMemory(businessId);
  setCashEntries(businessId, mem.cash_entries);
  setCarnet(businessId, mem.carnet);
  syncPayables(mem, businessId);
  hydrateSandbox(mem, businessId);

  const run = { trigger: { ...trigger }, proposals: [], pendingNotifications: [], charts: [], trace: [], flags: [] };
  let userText = '';
  let flags = [];
  if (trigger.type === 'user_message') {
    const s = screenUserMessage(trigger.text);
    userText = s.text;
    flags = s.flags;
    run.trigger.text = s.text;
    if (flags.length) {
      run.flags.push(...flags.map((f) => `input:${f}`));
      audit(mem, 'system', 'USER_INPUT_FLAGGED', { flags });
    }
  }
  if (trigger.type === 'event') run.trigger.event = sanitizeEvent(trigger.event);

  const messages = [
    { role: 'system', content: systemPrompt({ profile, asOf: as_of, memorySummary: memorySummary(mem) }) },
    ...history
      .filter((m) => ['user', 'assistant'].includes(m?.role) && typeof m.content === 'string')
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 1500) })),
    { role: 'user', content: triggerMessage(run.trigger, { flags }) },
  ];

  const allowed = new Set();
  const llmState = { failed: new Set(), errors: [] };
  const brains = new Set();
  let reply = null;
  let retried = false;

  for (let step = 1; step <= MAX_STEPS; step++) {
    let resp;
    try {
      resp = await chatFn({ messages, tools: ALL_TOOLS }, llmState);
    } catch {
      break;
    }
    brains.add(`${resp.provider}:${resp.model}`);
    const calls = (resp.tool_calls || []).filter((c) => c.name).slice(0, MAX_CALLS_PER_STEP);
    if (calls.length) {
      messages.push({ role: 'assistant', content: resp.content || '', tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.arguments ?? {}) } })) });
      for (const c of calls) {
        const result = AGENT_TOOL_NAMES.has(c.name) ? await executeAgentTool(c.name, c.arguments, { businessId, mem, run }) : executeTool(c.name, c.arguments, { business_id: businessId, as_of });
        if (c.name === 'detect_alerts' && result.ok) {
          for (const a of result.data.alerts) {
            a.key = alertKey(a, as_of);
            a.already_notified = Boolean(mem.seen_alerts[a.key]);
          }
        }
        if (c.name === 'build_chart_spec' && result.ok) run.charts.push(result.data);
        if (result.ok) collectNumbers(result.data, allowed);
        run.trace.push({ step, tool: c.name, args: c.arguments, ok: result.ok, ...(result.ok ? {} : { error: result.error?.code }) });
        messages.push({ role: 'tool', tool_call_id: c.id, content: compactForLLM(c.name, result) });
      }
      continue;
    }

    const text = String(resp.content || '').trim();
    const notifText = run.pendingNotifications.map((n) => `${n.title}\n${n.message}`).join('\n');
    const v = validateOutput(`${text}\n${notifText}`, { allowedNumbers: allowed, userText });
    if (!v.ok && !retried) {
      retried = true;
      run.flags.push(`output_retry:${v.issues.join('|')}`);
      run.pendingNotifications = [];
      messages.push({ role: 'assistant', content: text });
      messages.push({ role: 'user', content: `[GUARDRAIL] Your last answer was blocked (${v.issues.join('; ')}). Rewrite it using only numbers that appear in tool results and following your rules. If you had sent notifications, send them again with notify_owner. Do not mention this check.` });
      continue;
    }
    if (!v.ok) {
      run.flags.push('output_blocked');
      run.pendingNotifications = [];
      audit(mem, 'system', 'OUTPUT_BLOCKED', { issues: v.issues });
      reply = FALLBACK[profile.preferred_language] || FALLBACK.fr;
    } else {
      reply = text || '…';
    }
    break;
  }
  if (reply === null) reply = FALLBACK[profile.preferred_language] || FALLBACK.fr;

  // deliver notifications
  const notifications = [];
  for (const n of run.pendingNotifications) {
    mem.notifications.push(n);
    for (const k of n.alert_keys) mem.seen_alerts[k] = as_of;
    notifications.push(n);
  }
  audit(mem, 'agent', 'RUN_COMPLETED', { subject: hashId(businessId), trigger: trigger.type, tool_calls: run.trace.length, proposals: run.proposals.map((p) => p.id), notifications: notifications.map((n) => n.id), brain: [...brains] });
  await saveMemory(businessId, mem);

  return {
    reply,
    notifications,
    proposals: run.proposals,
    charts: run.charts,
    trace: run.trace,
    flags: run.flags,
    brain: [...brains],
    llm_errors: llmState.errors,
    as_of,
  };
}

export async function decide({ businessId, actionId, decision, otp }) {
  await ensureData();
  getAccount(businessId);
  const mem = await loadMemory(businessId);
  setCashEntries(businessId, mem.cash_entries);
  setCarnet(businessId, mem.carnet);
  syncPayables(mem, businessId);
  hydrateSandbox(mem, businessId);
  const r = await decideAction(mem, businessId, actionId, { decision, otp });
  await saveMemory(businessId, mem);
  // The agent continues its open task when the owner grants consent (no need to ask again).
  if (r.ok && r.action.type === 'REQUEST_DATA_CONSENT' && r.action.status === 'executed') {
    r.follow_up = await runAgent({ businessId, trigger: { type: 'event', event: { id: `app_${r.action.id}`, type: 'consent.updated', createdAt: new Date().toISOString(), data: { status: 'GRANTED', purposes: r.action.params.purposes } } } });
  }
  return r;
}
