// GET /api/state?business_id=biz_fatima   — dashboard data
// POST /api/state { business_id, reset: true } — reset the demo memory for a persona
import { getState } from '../../agent/state.js';
import { resetMemory } from '../../agent/memory.js';
import { json, fail, readJson, sessionBusiness } from './_http.mjs';

export default async (req) => {
  if (req.method === 'POST') {
    const { body, error } = await readJson(req);
    if (error) return error;
    const businessId = sessionBusiness(body.business_id);
    if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
    if (body.reset === true) await resetMemory(businessId);
    return json(await getState(businessId));
  }
  const businessId = sessionBusiness(new URL(req.url).searchParams.get('business_id'));
  if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
  return json(await getState(businessId));
};

export const config = { path: '/api/state' };
