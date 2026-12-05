// POST /api/agent  { business_id, message, history?: [{role, content}] }
// POST /api/agent  { business_id, trigger: "daily_check" }
import { runAgent } from '../../agent/loop.js';
import { json, fail, readJson, sessionBusiness } from './_http.mjs';

export default async (req) => {
  const { body, error } = await readJson(req);
  if (error) return error;
  const businessId = sessionBusiness(body.business_id);
  if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
  let trigger;
  if (body.trigger === 'daily_check') trigger = { type: 'daily_check' };
  else if (typeof body.message === 'string' && body.message.trim()) trigger = { type: 'user_message', text: body.message };
  else return fail(400, 'INVALID_REQUEST', 'Send a message or trigger: "daily_check".');
  const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
  try {
    return json(await runAgent({ businessId, trigger, history }));
  } catch {
    return fail(500, 'INTERNAL_ERROR', 'The agent failed. Try again.');
  }
};

export const config = { path: '/api/agent' };
