// The owner's carnet (money customers owe the shop).
// GET  /api/carnet?business_id=…                                  -> { carnet, receivables }
// POST /api/carnet { business_id, add: {…} | [{…}, …] }           -> add one debt, or confirm scanned rows (max 30)
// POST /api/carnet { business_id, update: { id, …changes } }      -> edit an open debt
// POST /api/carnet { business_id, delete_id }                     -> remove a debt
// POST /api/carnet { business_id, remind_id }                     -> Mizan prepares a payment-link reminder; it waits in the approval queue
// POST /api/carnet { business_id, scan: { image_base64, mime } }  -> read a notebook photo; returns rows, saves NOTHING
import { loadMemory, saveMemory } from '../../agent/memory.js';
import { addDebt, updateDebt, removeDebt } from '../../agent/carnet.js';
import { executeAgentTool } from '../../agent/actions.js';
import { scanCarnet, ScanError } from '../../agent/scan.js';
import { ensureData } from '../../agent/data.js';
import { getAccount, setCarnet, defaultAsOf } from '../../tools/lib.js';
import { getReceivables } from '../../tools/carnet.js';
import { json, fail, sessionBusiness } from './_http.mjs';

const MAX_BODY = 6_000_000; // a 4 MB photo in base64 + JSON; the app shrinks photos to ~200 KB first

async function readBody(req) {
  if (req.method !== 'POST') return { error: fail(405, 'METHOD_NOT_ALLOWED', 'Use POST.') };
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_BODY) return { error: fail(413, 'TOO_LARGE', 'Request too large.') };
  const text = await req.text();
  if (text.length > MAX_BODY) return { error: fail(413, 'TOO_LARGE', 'Request too large.') };
  try {
    return { body: JSON.parse(text || '{}') };
  } catch {
    return { error: fail(400, 'INVALID_REQUEST', 'Body must be JSON.') };
  }
}

function view(businessId, mem) {
  setCarnet(businessId, mem.carnet);
  const acct = getAccount(businessId);
  const carnet = [...(mem.carnet || [])].sort((a, b) => (a.status === 'paid') - (b.status === 'paid') || (a.date < b.date ? -1 : 1));
  return { carnet, receivables: getReceivables(acct, { as_of: defaultAsOf(acct) }) };
}

export default async (req) => {
  await ensureData();
  if (req.method === 'GET') {
    const businessId = sessionBusiness(new URL(req.url).searchParams.get('business_id'));
    if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
    return json(view(businessId, await loadMemory(businessId)));
  }
  const { body, error } = await readBody(req);
  if (error) return error;
  const businessId = sessionBusiness(body.business_id);
  if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');

  if (body.scan !== undefined) {
    try {
      return json(await scanCarnet(businessId, body.scan));
    } catch (e) {
      if (e instanceof ScanError) return fail(e.code === 'TOO_LARGE' ? 413 : 422, e.code, e.message);
      return fail(500, 'INTERNAL_ERROR', 'Could not read the photo. Try again.');
    }
  }

  const mem = await loadMemory(businessId);
  setCarnet(businessId, mem.carnet);
  const errors = [];
  let proposal;
  try {
    if (typeof body.remind_id === 'string') {
      const d = (mem.carnet || []).find((x) => x.id === body.remind_id);
      if (!d) return fail(404, 'NOT_FOUND', 'Unknown debt.');
      // Same tool the agent uses: same checks, and the owner still approves in the queue.
      const run = { trigger: { type: 'owner_request' }, proposals: [] };
      const r = await executeAgentTool('propose_action', { type: 'SEND_PAYMENT_LINK', params: { amount: Math.max(10, d.amount), description: 'Kridi', debt_id: d.id }, reason: 'The owner asked Mizan to remind this customer.' }, { businessId, mem, run });
      if (!r.ok) return fail(422, 'INVALID_ENTRY', r.error.message);
      proposal = r.data;
    } else if (typeof body.delete_id === 'string') {
      if (!removeDebt(mem, businessId, body.delete_id)) return fail(404, 'NOT_FOUND', 'Unknown debt.');
    } else if (body.update && typeof body.update === 'object') {
      const { id, ...changes } = body.update;
      if (!updateDebt(mem, businessId, String(id), changes)) return fail(404, 'NOT_FOUND', 'Unknown debt.');
    } else if (body.add && typeof body.add === 'object') {
      const rows = Array.isArray(body.add) ? body.add : [body.add];
      if (!rows.length || rows.length > 30) return fail(422, 'INVALID_ENTRY', 'Send 1 to 30 debts.');
      rows.forEach((r, i) => {
        try {
          addDebt(mem, businessId, r);
        } catch (e) {
          errors.push({ index: i, message: String(e.message).slice(0, 120) });
        }
      });
      if (errors.length === rows.length) return fail(422, 'INVALID_ENTRY', errors[0].message);
    } else return fail(400, 'INVALID_REQUEST', 'Send add, update, delete_id or scan.');
  } catch (e) {
    return fail(422, 'INVALID_ENTRY', String(e.message).slice(0, 120));
  }
  await saveMemory(businessId, mem);
  return json({ ...view(businessId, mem), ...(errors.length ? { errors } : {}), ...(proposal ? { proposal } : {}) });
};

export const config = { path: '/api/carnet' };
