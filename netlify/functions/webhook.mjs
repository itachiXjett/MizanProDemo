// POST /api/webhook — CIH notifications (contract §7). Signature: X-CIH-Signature: t=<unix>,v1=<hmac>
import { handleWebhook } from '../../agent/webhook.js';
import { json } from './_http.mjs';

export default async (req) => {
  if (req.method !== 'POST') return json({ error: { code: 'METHOD_NOT_ALLOWED' } }, 405);
  const raw = await req.text();
  if (raw.length > 20000) return json({ error: { code: 'TOO_LARGE' } }, 413);
  const r = await handleWebhook(raw, req.headers.get('x-cih-signature'));
  return json(r.body, r.status);
};

export const config = { path: '/api/webhook' };
