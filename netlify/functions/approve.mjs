// POST /api/approve  { business_id, action_id, decision: "approve"|"reject", otp? }
import { decide } from '../../agent/loop.js';
import { json, fail, readJson, sessionBusiness } from './_http.mjs';

export default async (req) => {
  const { body, error } = await readJson(req);
  if (error) return error;
  const businessId = sessionBusiness(body.business_id);
  if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
  if (typeof body.action_id !== 'string' || !['approve', 'reject'].includes(body.decision)) return fail(400, 'INVALID_REQUEST', 'action_id and decision are required.');
  const r = await decide({ businessId, actionId: body.action_id, decision: body.decision, otp: typeof body.otp === 'string' ? body.otp : undefined });
  return json(r, r.ok ? 200 : 422);
};

export const config = { path: '/api/approve' };
