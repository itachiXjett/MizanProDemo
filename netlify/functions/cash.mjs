// The owner's cash book.
// GET  /api/cash?business_id=…                                   -> last 30 days of declared cash
// POST /api/cash { business_id, direction, amount, category, date? } -> declare a cash sale or expense
// POST /api/cash { business_id, delete_id }                       -> remove an entry
import { loadMemory, saveMemory } from '../../agent/memory.js';
import { addCashEntry, removeCashEntry, cashToday } from '../../agent/cash.js';
import { ensureData } from '../../agent/data.js';
import { getAccount, setCashEntries, addDays } from '../../tools/lib.js';
import { getCashBook, CASH_CATEGORIES } from '../../tools/cashbook.js';
import { json, fail, readJson, sessionBusiness } from './_http.mjs';

async function book(businessId, mem) {
  setCashEntries(businessId, mem.cash_entries);
  const today = cashToday(businessId);
  return { categories: CASH_CATEGORIES, today, book: getCashBook(getAccount(businessId), { from: addDays(today, -29), to: today }) };
}

export default async (req) => {
  await ensureData();
  if (req.method === 'GET') {
    const businessId = sessionBusiness(new URL(req.url).searchParams.get('business_id'));
    if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
    return json(await book(businessId, await loadMemory(businessId)));
  }
  const { body, error } = await readJson(req);
  if (error) return error;
  const businessId = sessionBusiness(body.business_id);
  if (!businessId) return fail(401, 'NO_SESSION', 'Unknown or missing session.');
  const mem = await loadMemory(businessId);
  try {
    if (typeof body.delete_id === 'string') {
      if (!removeCashEntry(mem, businessId, body.delete_id)) return fail(404, 'NOT_FOUND', 'Unknown entry.');
    } else {
      addCashEntry(mem, businessId, { direction: body.direction, amount: body.amount, category: body.category, date: body.date });
    }
  } catch (e) {
    return fail(422, 'INVALID_ENTRY', String(e.message).slice(0, 120));
  }
  await saveMemory(businessId, mem);
  return json(await book(businessId, mem));
};

export const config = { path: '/api/cash' };
