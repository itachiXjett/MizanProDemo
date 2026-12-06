// POST /api/simulate-event { business_id, type: "transaction.created" | "payment_link.paid", payment_link_id?, amount? }
// payment_link_id: pay a real link (e.g. a carnet reminder); amount defaults to what the linked debt owes.
// Demo helper: builds a CIH event, SIGNS it with the sandbox secret and sends it through the same
// verified webhook path a real CIH notification would take. Disabled when DEMO_MODE=off.
import { handleWebhook, signEvent } from '../../agent/webhook.js';
import { ACCOUNTS } from '../../cih/connector.js';
import { loadMemory } from '../../agent/memory.js';
import { json, fail, readJson, sessionBusiness } from './_http.mjs';

export default async (req) => {
  if (process.env.DEMO_MODE === 'off') return fail(404, 'NOT_FOUND', 'Disabled.');
  const { body, error } = await readJson(req);
  if (error) return error;
  const businessId = sessionBusiness(body.business_id);
  if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
  const accountId = ACCOUNTS[businessId].accountId;
  const type = body.type === 'payment_link.paid' ? 'payment_link.paid' : 'transaction.created';
  let linkId = 'plk_DEMO01';
  let paid = 1500;
  if (type === 'payment_link.paid' && body.payment_link_id !== undefined) {
    if (typeof body.payment_link_id !== 'string' || !/^plk_[A-Za-z0-9]{1,30}$/.test(body.payment_link_id)) return fail(422, 'INVALID_REQUEST', 'payment_link_id is not valid.');
    linkId = body.payment_link_id;
    const debt = ((await loadMemory(businessId)).carnet || []).find((d) => d.payment_link_id === linkId && d.status !== 'paid');
    paid = debt ? debt.amount : paid;
  }
  if (type === 'payment_link.paid' && body.amount !== undefined) {
    if (typeof body.amount !== 'number' || !(body.amount >= 1 && body.amount <= 50000)) return fail(422, 'INVALID_REQUEST', 'amount must be 1–50000.');
    paid = body.amount;
  }
  const event = {
    id: `evt_${Date.now().toString(36).toUpperCase()}`,
    type,
    createdAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    apiVersion: '1.0',
    data: type === 'transaction.created'
      ? { accountId, transactionId: `trx_${Date.now().toString(36)}`, direction: 'DEBIT', amount: { value: '350.00', currency: 'MAD' }, label: 'PAIEMENT CARTE' }
      : { paymentLinkId: linkId, accountId, amount: { value: paid.toFixed(2), currency: 'MAD' }, method: 'CARD', transactionId: `trx_${Date.now().toString(36)}` },
  };
  const raw = JSON.stringify(event);
  const r = await handleWebhook(raw, signEvent(raw));
  return json({ sent: event, signature_verified: r.status === 200, response: r.body }, r.status);
};

export const config = { path: '/api/simulate-event' };
