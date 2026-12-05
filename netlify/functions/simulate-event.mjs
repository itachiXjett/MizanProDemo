// POST /api/simulate-event { business_id, type: "transaction.created" | "payment_link.paid" }
// Demo helper: builds a CIH event, SIGNS it with the sandbox secret and sends it through the same
// verified webhook path a real CIH notification would take. Disabled when DEMO_MODE=off.
import { handleWebhook, signEvent } from '../../agent/webhook.js';
import { ACCOUNTS } from '../../cih/connector.js';
import { json, fail, readJson, sessionBusiness } from './_http.mjs';

export default async (req) => {
  if (process.env.DEMO_MODE === 'off') return fail(404, 'NOT_FOUND', 'Disabled.');
  const { body, error } = await readJson(req);
  if (error) return error;
  const businessId = sessionBusiness(body.business_id);
  if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
  const accountId = ACCOUNTS[businessId].accountId;
  const type = body.type === 'payment_link.paid' ? 'payment_link.paid' : 'transaction.created';
  const event = {
    id: `evt_${Date.now().toString(36).toUpperCase()}`,
    type,
    createdAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    apiVersion: '1.0',
    data: type === 'transaction.created'
      ? { accountId, transactionId: `trx_${Date.now().toString(36)}`, direction: 'DEBIT', amount: { value: '350.00', currency: 'MAD' }, label: 'PAIEMENT CARTE' }
      : { paymentLinkId: 'plk_DEMO01', accountId, amount: { value: '1500.00', currency: 'MAD' }, method: 'CARD', transactionId: `trx_${Date.now().toString(36)}` },
  };
  const raw = JSON.stringify(event);
  const r = await handleWebhook(raw, signEvent(raw));
  return json({ sent: event, signature_verified: r.status === 200, response: r.body }, r.status);
};

export const config = { path: '/api/simulate-event' };
