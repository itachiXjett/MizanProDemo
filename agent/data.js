// Makes sure account data is loaded before the agent or the dashboard runs.
//   CIH_MODE=mock  -> synthetic files (already in the bundle)
//   CIH_MODE=http|proxy -> imported from CIH (proxy: hashed username), refreshed by the batch scheduler
import { loadData, dataInfo } from '../tools/lib.js';
import { loadFromCih } from '../cih/source.js';

const MAX_AGE_MS = 6 * 3600 * 1000;
let loading = null;

export async function ensureData({ force = false } = {}) {
  const mode = process.env.CIH_MODE || 'mock';
  const info = dataInfo();
  if (mode === 'mock') {
    if (!info || force) loadData();
    return dataInfo();
  }
  const stale = !info || info.source === 'synthetic' || Date.now() - Date.parse(info.loaded_at) > MAX_AGE_MS;
  if (force || stale) {
    loading ||= loadFromCih().finally(() => {
      loading = null;
    });
    await loading;
  }
  return dataInfo();
}
