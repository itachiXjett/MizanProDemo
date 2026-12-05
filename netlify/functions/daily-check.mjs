// Scheduled: every morning at 08:00 (Morocco, UTC+1 -> 07:00 UTC), run the agent's daily check for every business.
import { runAgent } from '../../agent/loop.js';
import { BUSINESSES } from '../../agent/state.js';
import { ensureData } from '../../agent/data.js';

// Batch scheduler: 1) import the night's CIH transactions (through the proxy in CIH_MODE=proxy),
// 2) run the morning check for every business.
export default async () => {
  try {
    await ensureData({ force: true });
  } catch {
    // keep yesterday's data; the dashboard shows when it was last updated
  }
  for (const businessId of BUSINESSES) {
    try {
      await runAgent({ businessId, trigger: { type: 'daily_check' } });
    } catch {
      // keep going for the other businesses
    }
  }
  return new Response('ok');
};

export const config = { schedule: '0 7 * * *' };
