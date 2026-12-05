// Builds MizanPro's internal ledger from CIH APIs (GetAccountBalance + GetAccountTransactions),
// then enriches each transaction with MizanPro's own classification (business vs personal, category).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getCih, CIH_CATEGORY, ACCOUNTS } from './connector.js';
import { loadData, dataDir } from '../tools/lib.js';

const OUT = dataDir();
const FROM_CIH = Object.fromEntries(Object.entries(CIH_CATEGORY).map(([k, v]) => [v, k]));

// MizanPro classification layer. In the prototype, labels for known transactions come from the
// synthetic generator (standing in for a trained classifier); unknown ones use simple rules.
let labels = null;
function classifierLabels() {
  if (!labels) {
    labels = new Map();
    for (const t of JSON.parse(readFileSync(join(OUT, 'transactions.json'), 'utf8'))) labels.set(t.id, { category: t.category, is_business: t.is_business, channel: t.channel });
  }
  return labels;
}
export function classify(item) {
  const known = classifierLabels().get(item.transactionId);
  if (known) return known;
  const category = FROM_CIH[item.category] || 'other';
  const is_business = ['personal', 'owner_draw', 'savings'].includes(category) ? false : ['cash_withdrawal', 'telecom'].includes(category) ? null : true;
  return { category, is_business, channel: item.direction === 'CREDIT' ? 'transfer_in' : 'transfer_out' };
}

const num = (m) => Number(m.value);

export async function fetchLedger(businessId, profile) {
  const cih = getCih();
  const accountId = cih.dataRef(businessId);
  const items = [];
  let page = 1;
  for (;;) {
    const r = await cih.getAccountTransactions(accountId, { fromDate: profile.data_start, toDate: profile.data_end, page, pageSize: 100 });
    items.push(...r.result.items);
    if (page >= r.result.pagination.totalPages) break;
    page += 1;
  }
  const bal = await cih.getAccountBalance(accountId);
  // Rebuild running balances backwards from the current booked balance.
  let running = Number(bal.result.bookedBalance.value);
  const txs = items.map((it) => {
    const c = classify(it);
    const amount = it.direction === 'CREDIT' ? num(it.amount) : -num(it.amount);
    return { id: it.transactionId, business_id: businessId, account_id: profile.account_id, date: it.bookingDate, amount, direction: it.direction.toLowerCase(), channel: c.channel, counterparty: it.counterparty?.name ?? '', memo: it.label ?? '', category: c.category, is_business: c.is_business, balance_after: 0 };
  });
  for (let i = txs.length - 1; i >= 0; i--) {
    txs[i].balance_after = Math.round(running * 100) / 100;
    running -= txs[i].amount;
  }
  const opening = Math.round(running * 100) / 100;
  return { txs, opening };
}

// Load every business's ledger from CIH into the tools' data store.
export async function loadFromCih() {
  const businesses = JSON.parse(readFileSync(join(OUT, 'businesses.json'), 'utf8'));
  const all = [];
  const profiles = [];
  for (const p of businesses) {
    const { txs, opening } = await fetchLedger(p.business_id, p);
    all.push(...txs);
    profiles.push({ ...p, opening_balance: opening });
  }
  const store = loadData({ businesses: profiles, transactions: all });
  store.loaded_at = new Date().toISOString();
  store.source = getCih().mode;
  return store;
}
