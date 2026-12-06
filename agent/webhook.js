// CIH webhook reception (contract §7): HMAC SHA-256 signature, 5-minute tolerance, dedupe on event id.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ACCOUNTS } from '../cih/connector.js';
import { loadMemory, saveMemory, audit } from './memory.js';
import { runAgent } from './loop.js';
import { markPaidByLink } from './carnet.js';

export const SANDBOX_WEBHOOK_SECRET = 'whsec_sandbox_9f2c4e7a1b';
const secret = () => process.env.CIH_WEBHOOK_SECRET || SANDBOX_WEBHOOK_SECRET;

export function verifySignature(rawBody, header, sec = secret(), { toleranceSec = 300, now = Date.now() / 1000 } = {}) {
  if (typeof header !== 'string' || header.length > 300) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=')));
  const t = Number(parts.t);
  if (!t || (toleranceSec !== null && Math.abs(now - t) > toleranceSec)) return false;
  const expected = createHmac('sha256', sec).update(`${t}.${rawBody}`).digest('hex');
  const received = parts.v1 || '';
  return received.length === expected.length && timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

export function signEvent(rawBody, sec = secret(), t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac('sha256', sec).update(`${t}.${rawBody}`).digest('hex')}`;
}

const EVENTS_THAT_WAKE_THE_AGENT = new Set(['transaction.created', 'payment_link.paid', 'payment_link.expired', 'invoice.paid', 'financing.status_changed', 'payment.status_changed']);

/** Returns { status, body } like an HTTP response. Acknowledge fast; the agent run is awaited here for the demo. */
export async function handleWebhook(rawBody, signatureHeader, { toleranceSec = 300 } = {}) {
  if (!verifySignature(rawBody, signatureHeader, secret(), { toleranceSec })) return { status: 401, body: { error: { code: 'INVALID_SIGNATURE', message: 'Signature check failed.' } } };
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { status: 400, body: { error: { code: 'INVALID_REQUEST', message: 'Body is not JSON.' } } };
  }
  const accountId = event?.data?.accountId;
  const businessId = Object.keys(ACCOUNTS).find((b) => ACCOUNTS[b].accountId === accountId);
  if (!businessId) return { status: 200, body: { received: true, ignored: 'unknown account' } };
  const mem = await loadMemory(businessId);
  if (mem.processed_events.includes(event.id)) return { status: 200, body: { received: true, duplicate: true } };
  mem.processed_events.push(event.id);
  audit(mem, 'cih', 'WEBHOOK_RECEIVED', { id: event.id, type: event.type });
  let debt = null;
  if (event.type === 'payment_link.paid') debt = markPaidByLink(mem, businessId, event.data?.paymentLinkId, event.data?.amount?.value);
  await saveMemory(businessId, mem);
  const carnet = debt ? { debt_id: debt.id, status: debt.status, amount_left: debt.status === 'paid' ? 0 : debt.amount } : undefined;
  if (!EVENTS_THAT_WAKE_THE_AGENT.has(event.type)) return { status: 200, body: { received: true, carnet } };
  const run = await runAgent({ businessId, trigger: { type: 'event', event } });
  return { status: 200, body: { received: true, business_id: businessId, carnet, agent: run } };
}
