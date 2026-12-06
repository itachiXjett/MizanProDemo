// The owner's carnet: debts customers owe the shop. Stored in the owner's memory (under the hashed id),
// audited, and fed to the tools. Nothing here sends anything to a customer or moves money.
import { validateDebt, MAX_OPEN_DEBTS } from '../tools/carnet.js';
import { setCarnet, ToolError } from '../tools/lib.js';
import { audit, newId } from './memory.js';
import { cashToday } from './cash.js';

const sync = (mem, businessId) => setCarnet(businessId, mem.carnet);

export function addDebt(mem, businessId, input, { by = 'owner' } = {}) {
  mem.carnet = mem.carnet || [];
  if (mem.carnet.filter((d) => d.status !== 'paid').length >= MAX_OPEN_DEBTS) throw new ToolError('limit', `At most ${MAX_OPEN_DEBTS} open debts.`);
  const v = validateDebt(input, { today: cashToday(businessId) });
  const debt = { id: newId('dbt'), ...v, status: 'open', payment_link_id: null, created_at: new Date().toISOString(), updated_at: null, paid_at: null };
  // keep open debts; drop the oldest paid ones if the list gets long
  mem.carnet = [...mem.carnet, debt];
  if (mem.carnet.length > 500) {
    const paid = mem.carnet.filter((d) => d.status === 'paid').slice(0, mem.carnet.length - 500).map((d) => d.id);
    mem.carnet = mem.carnet.filter((d) => !paid.includes(d.id));
  }
  sync(mem, businessId);
  audit(mem, by, 'DEBT_ADDED', { id: debt.id, amount: debt.amount, source: debt.source });
  return debt;
}

export function updateDebt(mem, businessId, id, changes, { by = 'owner' } = {}) {
  const d = (mem.carnet || []).find((x) => x.id === id);
  if (!d) return null;
  if (d.status === 'paid') throw new ToolError('invalid_args', 'This debt is already paid.');
  const allowed = { ...changes };
  delete allowed.source;
  Object.assign(d, validateDebt(allowed, { today: cashToday(businessId), partial: true }), { updated_at: new Date().toISOString() });
  sync(mem, businessId);
  audit(mem, by, 'DEBT_UPDATED', { id, fields: Object.keys(changes) });
  return d;
}

export function removeDebt(mem, businessId, id) {
  const before = (mem.carnet || []).length;
  mem.carnet = (mem.carnet || []).filter((x) => x.id !== id);
  sync(mem, businessId);
  const removed = mem.carnet.length !== before;
  if (removed) audit(mem, 'owner', 'DEBT_DELETED', { id });
  return removed;
}

/** A reminder link was created for this debt (after owner approval). */
export function linkDebt(mem, businessId, id, paymentLinkId) {
  const d = (mem.carnet || []).find((x) => x.id === id && x.status !== 'paid');
  if (!d) return null;
  d.payment_link_id = paymentLinkId;
  d.status = 'reminded';
  d.updated_at = new Date().toISOString();
  sync(mem, businessId);
  audit(mem, 'owner', 'DEBT_REMINDED', { id, payment_link_id: paymentLinkId });
  return d;
}

/**
 * CIH says a payment link was paid: mark the matching debt paid. If CIH reports less than the debt,
 * only that part is taken off and the debt stays open. Returns the debt or null.
 */
export function markPaidByLink(mem, businessId, paymentLinkId, paidAmount) {
  if (typeof paymentLinkId !== 'string' || !paymentLinkId) return null;
  const d = (mem.carnet || []).find((x) => x.payment_link_id === paymentLinkId && x.status !== 'paid');
  if (!d) return null;
  const paid = Number(paidAmount);
  if (Number.isFinite(paid) && paid > 0 && paid < d.amount - 0.005) {
    d.amount = Math.round((d.amount - paid) * 100) / 100;
    d.status = 'open';
    d.payment_link_id = null;
    d.updated_at = new Date().toISOString();
    sync(mem, businessId);
    audit(mem, 'cih', 'DEBT_PART_PAID', { id: d.id, payment_link_id: paymentLinkId, paid, left: d.amount });
    return d;
  }
  d.status = 'paid';
  d.paid_at = new Date().toISOString();
  sync(mem, businessId);
  audit(mem, 'cih', 'DEBT_PAID', { id: d.id, payment_link_id: paymentLinkId, amount: d.amount });
  return d;
}
