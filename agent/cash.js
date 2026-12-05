// Declared cash: the owner records cash sales and cash expenses (with a category) in the app.
// Stored in the owner's memory (under the hashed id), audited, and fed to the tools as a cash book.
import { validateCashEntry } from '../tools/cashbook.js';
import { setCashEntries, getAccount, defaultAsOf, addDays } from '../tools/lib.js';
import { audit, newId } from './memory.js';

export function cashToday(businessId) {
  return addDays(defaultAsOf(getAccount(businessId)), -1); // last day with bank data = "today" in the demo
}

export function addCashEntry(mem, businessId, input, { by = 'owner' } = {}) {
  const e = validateCashEntry(input, { today: cashToday(businessId) });
  const entry = { id: newId('csh'), ...e, created_at: new Date().toISOString(), declared_by: by };
  mem.cash_entries = [...(mem.cash_entries || []), entry].slice(-2000);
  setCashEntries(businessId, mem.cash_entries);
  audit(mem, by, 'CASH_DECLARED', { id: entry.id, direction: entry.direction, category: entry.category, amount: entry.amount });
  return entry;
}

export function removeCashEntry(mem, businessId, id) {
  const before = (mem.cash_entries || []).length;
  mem.cash_entries = (mem.cash_entries || []).filter((x) => x.id !== id);
  setCashEntries(businessId, mem.cash_entries);
  if (mem.cash_entries.length !== before) audit(mem, 'owner', 'CASH_ENTRY_DELETED', { id });
  return mem.cash_entries.length !== before;
}
