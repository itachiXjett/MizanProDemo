// Agent memory: consents, pending/approved actions, notifications, tasks, seen alerts, processed
// webhook events and an append-only audit log — one record per business.
// Storage: Netlify Blobs when running on Netlify (if @netlify/blobs is installed), else a JSON file.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashId } from './identity.js';

const FILE = process.env.MIZAN_STATE_FILE || join(tmpdir(), 'mizanpro-state.json');

const empty = () => ({
  consents: {}, // purpose -> { consentId, grantedAt, expiresAt }
  eligibilities: {}, // eligibilityId -> CIH result (+ accountId, product)
  actions: [], // { id, type, params, reason, status, tier, created_at, decided_at, result }
  notifications: [], // { id, title, message, priority, action_ids, created_at, trigger }
  tasks: [], // { id, title, status, note, updated_at }
  seen_alerts: {}, // alert key -> first notified date
  processed_events: [], // webhook event ids (dedupe)
  cash_entries: [], // cash the owner declared: { id, date, direction, amount, category, created_at }
  payables: { suppliers: [], loans: [] }, // what the shop owes: supplier debts { id, supplier_name, amount, paid, due_date, … } and declared loans
  carnet: [], // debts from the paper notebook: { id, customer_name, amount, date, note, status, payment_link_id, created_at, paid_at, source }
  last_sync: null, // last batch import of CIH data
  audit: [], // { at, actor, action, detail, hash, prev }
});

let blobStore;
async function blobs() {
  if (blobStore !== undefined) return blobStore;
  blobStore = null;
  if (process.env.NETLIFY || process.env.NETLIFY_BLOBS_CONTEXT || process.env.MIZAN_USE_BLOBS) {
    try {
      const { getStore } = await import('@netlify/blobs');
      blobStore = getStore('mizanpro-state');
    } catch {
      blobStore = null;
    }
  }
  return blobStore;
}

function readFileState() {
  try {
    return existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
  } catch {
    return {};
  }
}

export async function loadMemory(businessId) {
  const store = await blobs();
  let rec = null;
  if (store) {
    try {
      rec = await store.get(hashId(businessId), { type: 'json' });
    } catch {
      blobStore = null; // Blobs not available (e.g. local dev without a linked site): use the file store
      rec = readFileState()[hashId(businessId)] || null;
    }
  } else rec = readFileState()[hashId(businessId)] || null;
  return { ...empty(), ...(rec || {}) };
}

export async function saveMemory(businessId, mem) {
  // keep it bounded
  mem.notifications = mem.notifications.slice(-50);
  mem.actions = mem.actions.slice(-100);
  mem.processed_events = mem.processed_events.slice(-500);
  mem.audit = mem.audit.slice(-1000);
  const store = await blobs();
  if (store) {
    try {
      return await store.setJSON(hashId(businessId), mem);
    } catch {
      blobStore = null;
    }
  }
  const all = readFileState();
  all[hashId(businessId)] = mem; // stored under a keyed hash, never the raw username
  writeFileSync(FILE, JSON.stringify(all));
}

export async function resetMemory(businessId) {
  await saveMemory(businessId, empty());
}

// Hash-chained audit trail (same idea as CIH ListAuditEvents: each entry is chained to the previous one).
export function audit(mem, actor, action, detail = {}) {
  const prev = mem.audit.length ? mem.audit[mem.audit.length - 1].hash : '0';
  const entry = { at: new Date().toISOString(), actor, action, detail };
  entry.prev = prev;
  entry.hash = createHash('sha256').update(prev + JSON.stringify({ ...entry, hash: undefined })).digest('hex').slice(0, 16);
  mem.audit.push(entry);
  return entry;
}

export const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
