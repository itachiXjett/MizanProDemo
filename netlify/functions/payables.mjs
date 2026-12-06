// What the shop owes ("Je dois"): supplier debts and declared loans.
// GET  /api/payables?business_id=…                                            -> { suppliers, loans, summary }
// POST /api/payables { business_id, add_supplier: { supplier_name, amount, due_date?, purchase_date?, note? } }
// POST /api/payables { business_id, pay: { id, amount?, date? } }               -> the owner paid (all or part)
// POST /api/payables { business_id, delete_id }                                 -> remove a supplier debt
// POST /api/payables { business_id, add_loan: { lender, remaining_amount, monthly_payment, day_of_month? } }
// POST /api/payables { business_id, delete_loan_id }
import { loadMemory, saveMemory } from '../../agent/memory.js';
import { addSupplierDebt, paySupplierDebt, removeSupplierDebt, addLoan, removeLoan, syncPayables } from '../../agent/payables.js';
import { ensureData } from '../../agent/data.js';
import { getAccount, defaultAsOf } from '../../tools/lib.js';
import { getPayables } from '../../tools/payables.js';
import { computeScore } from '../../tools/score.js';
import { json, fail, readJson, sessionBusiness } from './_http.mjs';

function view(businessId, mem) {
  syncPayables(mem, businessId);
  const acct = getAccount(businessId);
  const as_of = defaultAsOf(acct);
  const credit = computeScore(acct, as_of).factors.find((f) => f.key === 'credit');
  const suppliers = [...mem.payables.suppliers].sort((a, b) => (a.status === 'paid') - (b.status === 'paid') || (a.due_date < b.due_date ? -1 : 1));
  return { suppliers, loans: mem.payables.loans, summary: getPayables(acct, { as_of }), credit_factor: credit };
}

export default async (req) => {
  await ensureData();
  if (req.method === 'GET') {
    const businessId = sessionBusiness(new URL(req.url).searchParams.get('business_id'));
    if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
    return json(view(businessId, await loadMemory(businessId)));
  }
  const { body, error } = await readJson(req);
  if (error) return error;
  const businessId = sessionBusiness(body.business_id);
  if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
  const mem = await loadMemory(businessId);
  syncPayables(mem, businessId);
  try {
    if (body.add_supplier && typeof body.add_supplier === 'object') addSupplierDebt(mem, businessId, body.add_supplier);
    else if (body.pay && typeof body.pay === 'object') {
      const { id, ...p } = body.pay;
      if (!paySupplierDebt(mem, businessId, String(id), p)) return fail(404, 'NOT_FOUND', 'Unknown debt.');
    } else if (typeof body.delete_id === 'string') {
      if (!removeSupplierDebt(mem, businessId, body.delete_id)) return fail(404, 'NOT_FOUND', 'Unknown debt.');
    } else if (body.add_loan && typeof body.add_loan === 'object') addLoan(mem, businessId, body.add_loan);
    else if (typeof body.delete_loan_id === 'string') {
      if (!removeLoan(mem, businessId, body.delete_loan_id)) return fail(404, 'NOT_FOUND', 'Unknown loan.');
    } else return fail(400, 'INVALID_REQUEST', 'Send add_supplier, pay, delete_id, add_loan or delete_loan_id.');
  } catch (e) {
    return fail(422, 'INVALID_ENTRY', String(e.message).slice(0, 120));
  }
  await saveMemory(businessId, mem);
  return json(view(businessId, mem));
};

export const config = { path: '/api/payables' };
