// Agent-specific tools (beyond the read-only analysis tools) and the action approval system.
//
// Action tiers:
//   read     — agent runs it on its own (analysis tools, CIH insights with consent, IBAN check)
//   prepare  — agent drafts an action; it sits in the approval queue, nothing leaves the bank
//   execute  — happens ONLY when the owner approves (and enters the OTP where CIH requires one)
//   never    — payments, transfers, limit changes: no tool exists for them
import { getCih, ACCOUNTS, CihError, SANDBOX_OTP } from '../cih/connector.js';
import { sanitizeText } from '../tools/sanitize.js';
import { getAccount, addDays } from '../tools/lib.js';
import { summarize } from '../tools/kpi.js';
import { audit, newId } from './memory.js';
import { CASH_CATEGORIES } from '../tools/cashbook.js';
import { CREDIT_OFFERS } from '../tools/credit.js';
import { addCashEntry } from './cash.js';
import { addSupplierDebt } from './payables.js';
import { linkDebt } from './carnet.js';

const money = (v) => ({ value: Number(v).toFixed(2), currency: 'MAD' });
const clean = (s, max) => {
  const r = sanitizeText(s, { max });
  return r.text;
};

// ---------- action types the agent may PROPOSE ----------
export const ACTION_TYPES = {
  REQUEST_DATA_CONSENT: {
    tier: 'consent',
    otp: false,
    describe: 'Ask the owner to grant CIH data consent (needed for CIH forecast and financing checks).',
    params: { purposes: { type: 'array', items: { type: 'string', enum: ['PARTAGE_DONNEES_COMPTE', 'SCORING_FINANCEMENT'] } } },
    required: ['purposes'],
  },
  SEND_PAYMENT_LINK: {
    tier: 'execute',
    otp: false,
    describe: 'Create a CIH payment link to collect money a client owes (owner shares it on WhatsApp/SMS). For a debt from the carnet, pass its debt_id (from get_receivables): the reminder is linked and the debt is marked paid when CIH confirms payment.',
    params: { amount: { type: 'number', minimum: 10, maximum: 50000 }, description: { type: 'string', maxLength: 140 }, customer_name: { type: 'string', maxLength: 60 }, customer_phone: { type: 'string', pattern: '^2126\\d{8}$|^2127\\d{8}$' }, debt_id: { type: 'string', maxLength: 30, pattern: '^dbt_[a-z0-9]+$' } },
    required: ['amount', 'description'],
  },
  CREATE_QR_CODE: {
    tier: 'execute',
    otp: false,
    describe: 'Create a CIH QR code so in-shop customers can pay by phone.',
    params: { type: { type: 'string', enum: ['STATIC', 'DYNAMIC'] }, amount: { type: 'number', minimum: 1, maximum: 20000 } },
    required: ['type'],
  },
  REQUEST_OVERDRAFT: {
    tier: 'execute',
    otp: true,
    describe: 'Request an authorised overdraft from CIH using a valid eligibility (owner signs with OTP).',
    params: { eligibility_id: { type: 'string', maxLength: 20 }, amount: { type: 'number', minimum: 500, maximum: 100000 }, duration_months: { type: 'integer', enum: [3, 6, 12] } },
    required: ['eligibility_id', 'amount', 'duration_months'],
  },
  CONTACT_SUPPLIER_ABOUT_DUPLICATE: {
    tier: 'prepare',
    otp: false,
    describe: 'Draft a message to a supplier who was paid twice, asking for a refund or a credit note.',
    params: { counterparty: { type: 'string', maxLength: 60 }, amount: { type: 'number', minimum: 1, maximum: 100000 }, transaction_ids: { type: 'array', items: { type: 'string', maxLength: 30 } } },
    required: ['counterparty', 'amount', 'transaction_ids'],
  },
  SET_CASH_RESERVE_GOAL: {
    tier: 'prepare',
    otp: false,
    describe: 'Suggest a weekly amount to set aside to build a cash buffer.',
    params: { weekly_amount: { type: 'number', minimum: 50, maximum: 20000 }, target_amount: { type: 'number', minimum: 100, maximum: 200000 } },
    required: ['weekly_amount', 'target_amount'],
  },
  DECLARE_CASH_ENTRY: {
    tier: 'prepare',
    otp: false,
    describe: 'Record a cash sale or cash expense the owner told you about, with its category. The owner confirms before it is saved.',
    params: { direction: { type: 'string', enum: ['in', 'out'] }, amount: { type: 'number', minimum: 1, maximum: 200000 }, category: { type: 'string', enum: [...new Set([...CASH_CATEGORIES.in, ...CASH_CATEGORIES.out])] }, date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 } },
    required: ['direction', 'amount', 'category'],
  },
  DECLARE_SUPPLIER_DEBT: {
    tier: 'prepare',
    otp: false,
    describe: 'Record a purchase the owner made on credit from a supplier (money she still owes), with the due date if she said it (else 30 days). Saved after she confirms; it then appears in the forecast and in the "Je dois" tab.',
    params: { supplier_name: { type: 'string', maxLength: 60 }, amount: { type: 'number', minimum: 1, maximum: 200000 }, due_date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 }, note: { type: 'string', maxLength: 80 } },
    required: ['supplier_name', 'amount'],
  },
  REQUEST_CREDIT_CALLBACK: {
    tier: 'prepare',
    otp: false,
    describe: 'Ask a CIH advisor to call the owner about one credit offer (from get_credit_options). It is a request for advice, not a loan.',
    params: { offer_id: { type: 'string', enum: CREDIT_OFFERS.map((o) => o.id) }, amount: { type: 'number', minimum: 500, maximum: 500000 }, months: { type: 'integer', minimum: 3, maximum: 36 } },
    required: ['offer_id', 'amount'],
  },
};

function validateParams(spec, params) {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return 'params must be an object';
  for (const k of Object.keys(params)) if (!spec.params[k]) return `unknown param ${String(k).slice(0, 30)}`;
  for (const k of spec.required) if (params[k] === undefined) return `missing param ${k}`;
  for (const [k, v] of Object.entries(params)) {
    const p = spec.params[k];
    if (p.type === 'number' || p.type === 'integer') {
      if (typeof v !== 'number' || !Number.isFinite(v) || (p.type === 'integer' && !Number.isInteger(v))) return `${k} must be a ${p.type}`;
      if (p.minimum !== undefined && v < p.minimum) return `${k} too small`;
      if (p.maximum !== undefined && v > p.maximum) return `${k} too large (max ${p.maximum})`;
      if (p.enum && !p.enum.includes(v)) return `${k} must be one of ${p.enum.join(', ')}`;
    } else if (p.type === 'string') {
      if (typeof v !== 'string' || v.length > (p.maxLength || 100)) return `${k} must be a short string`;
      if (p.enum && !p.enum.includes(v)) return `${k} must be one of ${p.enum.join(', ')}`;
      if (p.pattern && !new RegExp(p.pattern).test(v)) return `${k} has an invalid format`;
      if (!clean(v, 200)) return `${k} contains suspicious content`;
    } else if (p.type === 'array') {
      if (!Array.isArray(v) || !v.length || v.length > 10) return `${k} must be a non-empty list`;
      for (const it of v) {
        if (p.items.enum && !p.items.enum.includes(it)) return `${k} has an invalid value`;
        if (typeof it !== 'string' || it.length > (p.items.maxLength || 40)) return `${k} items must be short strings`;
      }
    }
  }
  return null;
}

// ---------- tool definitions (OpenAI function format is built in loop.js) ----------
export const AGENT_TOOL_DEFINITIONS = [
  {
    name: 'get_cih_cash_forecast',
    description: 'CIH’s own cash-flow forecast (GetCashFlowForecast). Needs PARTAGE_DONNEES_COMPTE consent; if missing, propose REQUEST_DATA_CONSENT.',
    input_schema: { type: 'object', properties: { horizon_days: { type: 'integer', enum: [30, 60, 90] } }, additionalProperties: false },
  },
  {
    name: 'get_sector_benchmarks',
    description: 'Compare the business with anonymised sector medians from CIH (GetSectorBenchmarks; sandbox data).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'check_financing_eligibility',
    description: 'Ask CIH whether the business is eligible for an overdraft (CheckFinancingEligibility). Needs SCORING_FINANCEMENT consent. CIH decides, not you.',
    input_schema: { type: 'object', properties: { amount: { type: 'number', minimum: 500, maximum: 100000 } }, required: ['amount'], additionalProperties: false },
  },
  {
    name: 'propose_action',
    description: `Put an action in the owner’s approval queue. Nothing happens until the owner approves. Types: ${Object.entries(ACTION_TYPES).map(([k, v]) => `${k} (${v.describe}) params: ${Object.keys(v.params).join(', ')}`).join(' | ')}`,
    input_schema: { type: 'object', properties: { type: { type: 'string', enum: Object.keys(ACTION_TYPES) }, params: { type: 'object' }, reason: { type: 'string', maxLength: 300 } }, required: ['type', 'params', 'reason'], additionalProperties: false },
  },
  {
    name: 'notify_owner',
    description: 'Send the owner a short proactive notification (use for events and daily checks). Write it in the owner’s language. Reference proposed action ids if any.',
    input_schema: {
      type: 'object',
      properties: { title: { type: 'string', maxLength: 80 }, message: { type: 'string', maxLength: 600 }, priority: { type: 'string', enum: ['high', 'medium', 'low', 'info'] }, action_ids: { type: 'array', items: { type: 'string' } }, alert_keys: { type: 'array', items: { type: 'string' } } },
      required: ['title', 'message', 'priority'],
      additionalProperties: false,
    },
  },
  {
    name: 'track_task',
    description: 'Create or update a multi-step task you are working on for the owner (memory across runs).',
    input_schema: { type: 'object', properties: { title: { type: 'string', maxLength: 80 }, status: { type: 'string', enum: ['open', 'waiting_owner', 'done'] }, note: { type: 'string', maxLength: 200 } }, required: ['title', 'status'], additionalProperties: false },
  },
];
export const AGENT_TOOL_NAMES = new Set(AGENT_TOOL_DEFINITIONS.map((t) => t.name));

// ---------- executing agent tools ----------
// ctx = { businessId, mem, run } — run collects notifications/proposals for the response
export async function executeAgentTool(name, args, ctx) {
  const { businessId, mem, run } = ctx;
  const meta = ACCOUNTS[businessId];
  const cih = getCih();
  args = args && typeof args === 'object' ? args : {};
  try {
    switch (name) {
      case 'get_cih_cash_forecast': {
        const consent = mem.consents.PARTAGE_DONNEES_COMPTE;
        if (!consent) return { ok: false, error: { code: 'CONSENT_REQUIRED', message: 'Owner has not granted PARTAGE_DONNEES_COMPTE. Propose REQUEST_DATA_CONSENT.' } };
        const h = [30, 60, 90].includes(args.horizon_days) ? args.horizon_days : 30;
        const r = await cih.getCashFlowForecast({ accountId: meta.accountId, horizonDays: h, granularity: 'WEEK' });
        return { ok: true, data: { source: 'CIH GetCashFlowForecast', ...r.result } };
      }
      case 'get_sector_benchmarks': {
        const r = await cih.getSectorBenchmarks({ sectorCode: meta.sectorCode, region: meta.region, sizeBand: meta.sizeBand });
        const acct = getAccount(businessId);
        const asOf = addDays(acct.profile.data_end, 1);
        const own = summarize(acct, addDays(asOf, -90), addDays(asOf, -1));
        const ownMonthly = Math.round(own.revenue / 3);
        const median = Number(r.result.medians.monthlyRevenue.value);
        return { ok: true, data: { source: 'CIH GetSectorBenchmarks (sandbox, fictitious medians)', sector: r.result, business_monthly_revenue_last_3m: ownMonthly, vs_median_pct: Math.round((ownMonthly / median - 1) * 100) } };
      }
      case 'check_financing_eligibility': {
        const consent = mem.consents.SCORING_FINANCEMENT;
        if (!consent) return { ok: false, error: { code: 'CONSENT_REQUIRED', message: 'Owner has not granted SCORING_FINANCEMENT. Propose REQUEST_DATA_CONSENT.' } };
        if (typeof args.amount !== 'number' || args.amount < 500 || args.amount > 100000) return { ok: false, error: { code: 'invalid_args', message: 'amount must be 500–100000' } };
        const r = await cih.checkFinancingEligibility({ accountId: meta.accountId, product: 'DECOUVERT', requestedAmount: money(args.amount), consentId: consent.consentId });
        mem.eligibilities[r.result.eligibilityId] = { ...r.result, accountId: meta.accountId, requested: args.amount };
        audit(mem, 'agent', 'ELIGIBILITY_CHECKED', { eligibilityId: r.result.eligibilityId, eligible: r.result.eligible });
        return { ok: true, data: { source: 'CIH CheckFinancingEligibility (sandbox)', ...r.result, note: 'Indicative sandbox result. Not a credit offer.' } };
      }
      case 'propose_action': {
        const spec = ACTION_TYPES[args.type];
        if (!spec) return { ok: false, error: { code: 'unknown_action', message: 'Not an allowed action type.' } };
        const err = validateParams(spec, args.params);
        if (err) return { ok: false, error: { code: 'invalid_params', message: err } };
        const reason = clean(args.reason || '', 300);
        if (!reason) return { ok: false, error: { code: 'invalid_params', message: 'reason is missing or suspicious' } };
        if (args.type === 'REQUEST_OVERDRAFT') {
          const e = mem.eligibilities[args.params.eligibility_id];
          if (!e || !e.eligible) return { ok: false, error: { code: 'not_eligible', message: 'Use an eligibility_id from a successful check_financing_eligibility.' } };
          if (args.params.amount > Number(e.maxAmount.value)) return { ok: false, error: { code: 'above_max', message: `Max is ${e.maxAmount.value}` } };
        }
        if (args.type === 'CONTACT_SUPPLIER_ABOUT_DUPLICATE') {
          const acct = getAccount(businessId);
          const ids = new Set(acct.txs.map((t) => t.id));
          if (!args.params.transaction_ids.every((id) => ids.has(id))) return { ok: false, error: { code: 'invalid_params', message: 'Unknown transaction ids.' } };
        }
        if (args.type === 'SEND_PAYMENT_LINK' && args.params.debt_id !== undefined) {
          const d = (mem.carnet || []).find((x) => x.id === args.params.debt_id);
          if (!d) return { ok: false, error: { code: 'invalid_params', message: 'Unknown debt_id. Use one from get_receivables.' } };
          if (d.status === 'paid') return { ok: false, error: { code: 'invalid_params', message: 'This debt is already paid.' } };
          if (args.params.amount > d.amount) return { ok: false, error: { code: 'invalid_params', message: `The customer owes ${d.amount} MAD; the link cannot ask for more.` } };
          args.params = { ...args.params, customer_name: d.customer_name };
        }
        const key = `${args.type}:${JSON.stringify(args.params)}`;
        const existing = mem.actions.find((a) => a.key === key && a.status === 'pending');
        if (existing) return { ok: true, data: { action_id: existing.id, status: 'pending', note: 'Already waiting for the owner.' } };
        const action = { id: newId('act'), key, type: args.type, params: args.params, reason, tier: spec.tier, needs_otp: spec.otp, status: 'pending', created_at: new Date().toISOString(), trigger: run.trigger.type };
        mem.actions.push(action);
        run.proposals.push(action);
        audit(mem, 'agent', 'ACTION_PROPOSED', { id: action.id, type: action.type });
        return { ok: true, data: { action_id: action.id, status: 'pending_owner_approval', needs_otp: spec.otp } };
      }
      case 'notify_owner': {
        const n = { id: newId('ntf'), title: String(args.title || '').slice(0, 80), message: String(args.message || '').slice(0, 600), priority: ['high', 'medium', 'low', 'info'].includes(args.priority) ? args.priority : 'info', action_ids: (args.action_ids || []).filter((id) => mem.actions.some((a) => a.id === id)), alert_keys: (args.alert_keys || []).slice(0, 10).map(String), created_at: new Date().toISOString(), trigger: run.trigger.type };
        run.pendingNotifications.push(n); // validated by the loop before delivery
        return { ok: true, data: { notification_id: n.id, status: 'queued' } };
      }
      case 'track_task': {
        const title = clean(args.title || '', 80);
        if (!title) return { ok: false, error: { code: 'invalid_params', message: 'title required' } };
        let t = mem.tasks.find((x) => x.title === title && x.status !== 'done');
        if (!t) {
          t = { id: newId('tsk'), title, status: 'open', created_at: new Date().toISOString() };
          mem.tasks.push(t);
        }
        t.status = ['open', 'waiting_owner', 'done'].includes(args.status) ? args.status : t.status;
        t.note = clean(args.note || '', 200) || t.note;
        t.updated_at = new Date().toISOString();
        return { ok: true, data: t };
      }
      default:
        return { ok: false, error: { code: 'unknown_tool', message: 'This tool does not exist.' } };
    }
  } catch (e) {
    if (e instanceof CihError) return { ok: false, error: { code: e.code, message: e.message } };
    return { ok: false, error: { code: 'internal_error', message: 'The tool failed.' } };
  }
}

// ---------- owner decisions (the ONLY path to execution) ----------
export async function decideAction(mem, businessId, actionId, { decision, otp }) {
  const a = mem.actions.find((x) => x.id === actionId);
  if (!a) return { ok: false, error: { code: 'not_found', message: 'Unknown action.' } };
  if (a.status !== 'pending') return { ok: false, error: { code: 'not_pending', message: `Action is ${a.status}.` } };
  if (decision === 'reject') {
    a.status = 'rejected';
    a.decided_at = new Date().toISOString();
    audit(mem, 'owner', 'ACTION_REJECTED', { id: a.id, type: a.type });
    return { ok: true, action: a };
  }
  if (decision !== 'approve') return { ok: false, error: { code: 'invalid_decision', message: 'decision must be approve or reject' } };
  if (a.needs_otp && otp !== SANDBOX_OTP) {
    audit(mem, 'owner', 'OTP_FAILED', { id: a.id });
    return { ok: false, error: { code: 'OTP_INVALID', message: 'OTP invalid or expired.' } };
  }
  const meta = ACCOUNTS[businessId];
  const cih = getCih();
  try {
    let result;
    switch (a.type) {
      case 'REQUEST_DATA_CONSENT': {
        const r = await cih.createConsent({ subjectId: meta.personId, purposes: a.params.purposes, durationDays: 180, channel: 'APP_PARTENAIRE', proof: `mizanpro-consent-v1|${new Date().toISOString()}` });
        for (const p of r.result.purposes) mem.consents[p] = { consentId: r.result.consentId, grantedAt: r.result.grantedAt, expiresAt: r.result.expiresAt };
        result = r.result;
        break;
      }
      case 'SEND_PAYMENT_LINK': {
        const debt = a.params.debt_id ? (mem.carnet || []).find((x) => x.id === a.params.debt_id && x.status !== 'paid') : null;
        if (a.params.debt_id && !debt) return { ok: false, error: { code: 'not_found', message: 'This debt is no longer open.' } };
        const r = await cih.createPaymentLink({ accountId: meta.accountId, amount: money(a.params.amount), description: a.params.description, reference: debt ? debt.id : undefined, customer: a.params.customer_name ? { name: a.params.customer_name, phoneNumber: a.params.customer_phone } : undefined, allowedMethods: ['CARD', 'INSTANT_TRANSFER'] }, a.id);
        const message = debt ? `Salam ${debt.customer_name}, hada lien bach tkhelles ${a.params.amount} dh dyal l-kridi. Barak Allah fik.` : `${a.params.description} — ${a.params.amount} MAD`;
        const text = encodeURIComponent(debt ? `${message} ${r.result.url}` : `${message}: ${r.result.url}`);
        result = { ...r.result, message, share_url: a.params.customer_phone ? `https://wa.me/${a.params.customer_phone}?text=${text}` : `https://wa.me/?text=${text}` };
        if (debt) {
          linkDebt(mem, businessId, debt.id, r.result.paymentLinkId);
          result.debt_id = debt.id;
        }
        break;
      }
      case 'CREATE_QR_CODE': {
        const r = await cih.createQrCode({ accountId: meta.accountId, type: a.params.type, amount: a.params.amount ? money(a.params.amount) : undefined }, a.id);
        result = r.result;
        break;
      }
      case 'REQUEST_OVERDRAFT': {
        const r = await cih.requestOverdraft({ eligibilityId: a.params.eligibility_id, accountId: meta.accountId, amount: money(a.params.amount), durationMonths: a.params.duration_months, signerId: meta.personId, otp }, a.id);
        result = r.result;
        break;
      }
      case 'CONTACT_SUPPLIER_ABOUT_DUPLICATE':
        result = { draft_message: `Bonjour ${a.params.counterparty}, nous avons constaté un double paiement de ${a.params.amount} MAD (réf. ${a.params.transaction_ids.join(', ')}). Merci de nous rembourser ou d’émettre un avoir. Cordialement.`, note: 'Draft only. The owner sends it.' };
        break;
      case 'SET_CASH_RESERVE_GOAL':
        result = { goal: a.params, note: 'Reminder saved. No money moved.' };
        break;
      case 'DECLARE_CASH_ENTRY':
        result = { entry: addCashEntry(mem, businessId, a.params, { by: 'owner' }), note: 'Saved in your cash book. Not sent to anyone.' };
        break;
      case 'DECLARE_SUPPLIER_DEBT':
        result = { debt: addSupplierDebt(mem, businessId, a.params, { by: 'owner' }), note: 'Saved in "Je dois". Mizan will remind you before the due date.' };
        break;
      case 'REQUEST_CREDIT_CALLBACK':
        result = { callback_id: newId('cb'), offer_id: a.params.offer_id, amount: a.params.amount, months: a.params.months || null, note: 'A CIH advisor will call you (sandbox). Only CIH decides on credit.' };
        break;
      default:
        return { ok: false, error: { code: 'unknown_action', message: 'Unknown action type.' } };
    }
    a.status = 'executed';
    a.decided_at = new Date().toISOString();
    a.result = result;
    audit(mem, 'owner', 'ACTION_APPROVED_AND_EXECUTED', { id: a.id, type: a.type });
    return { ok: true, action: a };
  } catch (e) {
    a.status = 'failed';
    a.error = e instanceof CihError ? { code: e.code, message: e.message } : { code: 'internal_error', message: 'Execution failed.' };
    audit(mem, 'system', 'ACTION_FAILED', { id: a.id, code: a.error.code });
    return { ok: false, error: a.error, action: a };
  }
}

// Restore CIH sandbox state (consents/eligibilities) from memory — needed because the in-process
// sandbox is stateless across serverless invocations.
export function hydrateSandbox(mem, businessId) {
  const cih = getCih();
  if (!cih._impl) return;
  const meta = ACCOUNTS[businessId];
  for (const [purpose, c] of Object.entries(mem.consents)) {
    const existing = cih._impl.consents.get(c.consentId);
    if (existing) {
      if (!existing.purposes.includes(purpose)) existing.purposes.push(purpose);
    } else cih._impl.consents.set(c.consentId, { consentId: c.consentId, subjectId: meta.personId, status: 'GRANTED', purposes: [purpose], grantedAt: c.grantedAt, expiresAt: c.expiresAt });
  }
  for (const e of Object.values(mem.eligibilities)) if (!cih._impl.eligibilities.has(e.eligibilityId)) cih._impl.eligibilities.set(e.eligibilityId, { ...e, product: 'DECOUVERT' });
}
