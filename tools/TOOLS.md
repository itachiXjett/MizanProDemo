# MizanPro agent tools (step 2)

Deterministic, read-only tools. The LLM chooses **which** tool to call and with which dates; the numbers always come from here.

## Calling a tool

```js
import { executeTool, TOOL_DEFINITIONS } from './tools/registry.js';

// session comes from authentication on the server — never from the LLM
const session = { business_id: 'biz_fatima', as_of: '2026-12-01' };
const result = executeTool('forecast_cash', { days: 30 }, session);
// { ok: true, tool, args, as_of, data, ms }  or  { ok: false, error: { code, message } }
```

`TOOL_DEFINITIONS` holds the name, description and JSON schema of each tool, ready to pass to an LLM's function-calling API. `as_of` defaults to the day after the last data day (2026-12-01).

## The 9 tools

| Tool | What it returns | Used for |
|---|---|---|
| `get_business_profile` | Name, sector, city, languages, data period | Personalising answers |
| `get_monthly_summary` | Per-month revenue, inflows, outflows, net, business vs personal, categories, balances, overdraft days | "How was last month?" |
| `get_cashflow` | Series by day/week/month + totals | Period questions, Ramadan comparisons |
| `get_expenses_by_category` | Spending by category, `all` / `business` / `personal` | "How much on stock?" |
| `get_transactions` | Up to 50 transactions, memos sanitized; injected memos withheld and flagged | "What happened on the 5th?" |
| `forecast_cash` | 30-day projected balance with band, scheduled payments, shortfall date, upcoming events | "Can I afford…?", alerts |
| `get_mizan_score` | Score 0–100, 6 factors, tips, history | Score card, credit readiness |
| `detect_alerts` | Overdraft, shortfall, duplicate payments, spending spikes, Ramadan/Eid, score milestones, mixed spending | Proactive nudges |
| `build_chart_spec` | JSON chart spec (`revenue`, `expenses`, `net`, `balance`, `expenses_by_category`, `cash_forecast`, `score_history`) | Dashboard charts |

## Mizan Score factors (advisory, not a credit decision)

| Factor | Max | Measures (last 90 days) |
|---|---|---|
| `cash_buffer` | 20 | Days of business spending covered by the average balance (30 days = full) |
| `overdraft` | 20 | Days below zero (30+ days = 0 points) |
| `deposit_regularity` | 15 | Weeks with sales income + stability of weekly income |
| `separation` | 15 | Share of spending that is personal or unclassified (30%+ = 0) |
| `revenue_trend` | 15 | Revenue per day vs the previous 90 days |
| `obligations` | 15 | Monthly rent, salaries, social charges and loans paid every month |

## Security built in

- **Allowlist:** only these 9 tools exist, and none of them can move money.
- **Session scoping:** the account comes from the server session. Any `business_id` or `account_id` argument is rejected.
- **Strict validation:** dates, enums, ranges (≤ 400 days), limits (≤ 50 rows), no unknown arguments.
- **Untrusted text:** memos and counterparties are scanned. Instructions to an AI, fake system messages, hidden markup, credential requests and answer manipulation are withheld. Links are removed. Tested: all 8 planted attacks caught, 0 false positives on ~2,500 normal memos, both benign look-alikes kept.
- **Charts are data:** the LLM never writes chart code or HTML.

## Run

```bash
npm test            # 16 tests: ground truth, eval answers, injection, registry security
npm run demo:tools  # score, forecast and alerts for the 4 businesses
```

## Demo highlights (as of 2026-12-01)

- **Fatima:** cash shortfall predicted on **Dec 5** when the fabric order (≈9,350 MAD) goes out, plus a **duplicate payment** to Tissus Médina Fès on Nov 5 and Nov 6. Score 61 after a slow autumn following the wedding season.
- **Café Al Waha:** score 83. Last Ramadan cut revenue by 41%, and the next one is 69 days away, so the agent can warn now.
- **Hanout Idder:** Ramadan raised sales by 39% last year, which makes a good restock nudge.
- **Taxi Youssef:** biggest improvement is separating personal spending (+11.7 points possible).
