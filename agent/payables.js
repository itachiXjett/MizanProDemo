// What the shop owes: supplier debts and declared loans. Stored in the owner's memory (under the
// hashed id) and audited. Nothing here pays anyone: the owner records payments she made herself.
import { validateSupplierDebt, validatePayment, validateLoan, MAX_OPEN_SUPPLIER_DEBTS, MAX_LOANS } from '../tools/payables.js';
import { setPayables, ToolError } from '../tools/lib.js';
import { audit, newId } from './memory.js';
import { cashToday } from './cash.js';

const ensure = (mem) => {
  mem.payables = mem.payables && typeof mem.payables === 'object' ? mem.payables : {};
  mem.payables.suppliers = Array.isArray(mem.payables.suppliers) ? mem.payables.suppliers : [];
  mem.payables.loans = Array.isArray(mem.payables.loans) ? mem.payables.loans : [];
  return mem.payables;
};
export const syncPayables = (mem, businessId) => setPayables(businessId, ensure(mem));

export function addSupplierDebt(mem, businessId, input, { by = 'owner' } = {}) {
  const p = ensure(mem);
  if (p.suppliers.filter((d) => d.status !== 'paid').length >= MAX_OPEN_SUPPLIER_DEBTS) throw new ToolError('limit', `At most ${MAX_OPEN_SUPPLIER_DEBTS} open supplier debts.`);
  const v = validateSupplierDebt(input, { today: cashToday(businessId) });
  const debt = { id: newId('sup'), ...v, paid: 0, payments: [], status: 'open', created_at: new Date().toISOString(), updated_at: null, paid_at: null };
  p.suppliers.push(debt);
  if (p.suppliers.length > 500) p.suppliers = [...p.suppliers.filter((d) => d.status !== 'paid'), ...p.suppliers.filter((d) => d.status === 'paid').slice(-200)];
  syncPayables(mem, businessId);
  audit(mem, by, 'SUPPLIER_DEBT_ADDED', { id: debt.id, amount: debt.amount, due_date: debt.due_date });
  return debt;
}

/** The owner paid a supplier (all or part). The date decides whether it was on time (score). */
export function paySupplierDebt(mem, businessId, id, payment = {}) {
  const p = ensure(mem);
  const d = p.suppliers.find((x) => x.id === id);
  if (!d) return null;
  if (d.status === 'paid') throw new ToolError('invalid_args', 'This debt is already paid.');
  const v = validatePayment(payment, d, { today: cashToday(businessId) });
  d.payments.push(v);
  d.paid = Math.round(((d.paid || 0) + v.amount) * 100) / 100;
  d.updated_at = new Date().toISOString();
  if (d.paid >= d.amount - 0.005) {
    d.status = 'paid';
    d.paid_at = `${v.date}T12:00:00.000Z`;
  }
  syncPayables(mem, businessId);
  audit(mem, 'owner', d.status === 'paid' ? 'SUPPLIER_DEBT_PAID' : 'SUPPLIER_DEBT_PART_PAID', { id, amount: v.amount, date: v.date });
  return d;
}

export function removeSupplierDebt(mem, businessId, id) {
  const p = ensure(mem);
  const before = p.suppliers.length;
  p.suppliers = p.suppliers.filter((x) => x.id !== id);
  syncPayables(mem, businessId);
  const removed = p.suppliers.length !== before;
  if (removed) audit(mem, 'owner', 'SUPPLIER_DEBT_DELETED', { id });
  return removed;
}

export function addLoan(mem, businessId, input) {
  const p = ensure(mem);
  if (p.loans.length >= MAX_LOANS) throw new ToolError('limit', `At most ${MAX_LOANS} loans.`);
  const loan = { id: newId('lon'), ...validateLoan(input, { today: cashToday(businessId) }), created_at: new Date().toISOString() };
  p.loans.push(loan);
  syncPayables(mem, businessId);
  audit(mem, 'owner', 'LOAN_ADDED', { id: loan.id, monthly_payment: loan.monthly_payment });
  return loan;
}

export function removeLoan(mem, businessId, id) {
  const p = ensure(mem);
  const before = p.loans.length;
  p.loans = p.loans.filter((x) => x.id !== id);
  syncPayables(mem, businessId);
  const removed = p.loans.length !== before;
  if (removed) audit(mem, 'owner', 'LOAN_DELETED', { id });
  return removed;
}
