# MizanPro — Demo

The phone app only, for live demos and jury testing. Same agent, tools, CIH connector and security as the main MizanPro repository; the behind-the-scenes console is removed.

## Run locally
```
npm install
npm test
npm start          # http://localhost:8888
```

## Deploy on Netlify (separate site)
1. Push this folder to a new GitHub repository.
2. Netlify: Add new site → Import from GitHub → pick the repo. Settings come from `netlify.toml` (publish folder `web`).
3. Site configuration → Environment variables: `GEMINI_API_KEY` (or `GROQ_API_KEY`) and `MIZAN_ID_SALT` (a long random value). Without an AI key the offline brain answers.
4. Deploy.

---

# MizanPro

AI financial co-pilot for Moroccan microbusinesses, designed as a plugin for CIH Mobile.

## Project layout

```
mizanpro/
├── data/                     # step 1: synthetic data generator, data, eval set ✅
├── tools/                    # step 2: deterministic KPI tools, Mizan Score, alerts ✅ (tools/TOOLS.md)
├── cih/                      # step 3: CIH BaaS Pro connector (contract v1.0), sandbox mock, ledger loader ✅
├── agent/                    # step 3: the agent — loop, brain (Gemini/Groq/mock), actions, guardrails, memory, webhooks ✅ (agent/AGENT.md)
├── netlify/functions/        # step 3: /api/agent, /api/approve, /api/state, /api/webhook, /api/simulate-event, daily check ✅
└── web/                      # step 4: the app + “behind the scenes” console ✅ (no build step, no CDN)
```

## Quick start

Requires Node.js 20+.

```bash
npm install
npm test                                  # 63 tests: tools, agent, CIH connector, webhooks, security, carnet, debts
node agent/cli.mjs biz_fatima --daily     # watch the agent work
npm start                                 # app + API on http://localhost:8888 (no Netlify CLI needed)
netlify dev                               # same, with the real Netlify runtime (npm i -g netlify-cli)
```

## Generate the data

Requires Node.js 18+. No dependencies.

```bash
node data/generate.mjs
```

The generator is seeded, so it always produces the same data. Change the seed in `mulberry32(...)` for a different dataset.

## The four businesses

| ID | Business | City | Language | Demo story |
|---|---|---|---|---|
| `biz_fatima` | Atelier Couture Fatima | Fès | Darija (Arabic script) | Winter cash crunch and overdraft, then big Eid and wedding-season peaks. Personal and business spending mixed. |
| `biz_hanout` | Hanout Idder | Agadir | Tamazight | High volume, ~20% margin, Ramadan and summer peaks, a planted OTP scam memo. |
| `biz_cafe` | Café Al Waha | Casablanca | French | Ramadan revenue drop pushes the account into overdraft; equipment loan repayments. |
| `biz_taxi` | Petit Taxi Youssef | Marrakech | Darija (Latin script) | Thin margins, daily fuel, tourist seasons, random repair costs. |

## Update: purchase check, cash book, voice, CIH data proxy

- **"Can I buy …?"** (`check_purchase`): verdict ✅ yes / ⚠️ careful / ❌ not now, using the 30-day forecast and its cautious band, a one-week safety cushion, the best date to buy and weeks of saving. If it does not fit and no better date exists, `get_credit_options` lists CIH credit offers (sandbox examples) whose monthly payment stays under half of the money left each month. Never credit for personal spending. Only CIH decides.
- **Cash book**: the owner declares cash sales and cash expenses with a category (button "Déclarer du cash", `POST /api/cash`) or by telling the agent ("bi3t b 300 cash"), which proposes `DECLARE_CASH_ENTRY` for confirmation. Declared cash never changes the bank balance.
- **More suggestions**: sales drop, upcoming big payment, money sleeping on the account, bank fees, many cash withdrawals, mostly cash sales, no recent deposit, cash-book reminder, best month. Each alert has a confidence, a data basis and one simple suggestion; only high/medium alerts may be pushed.
- **Simple language + voice**: answers start with ✅/⚠️/❌, max 3 short lines. Every AI text (answers, alerts, proposals, KPIs) has a 🔊 button; answers are read aloud automatically (switch in the chat).
- **Last updated**: every KPI, chart, the score, alerts and the cash book show "Mis à jour le …".
- **CIH data proxy** (`CIH_MODE=proxy`): balance and transactions are read through a read-only proxy in front of CIH's operational database. The username is serialized (canonical envelope) then hashed with HMAC-SHA256 (`CIH_PROXY_ID_KEY`); requests are signed (`CIH_PROXY_SIGNING_KEY`). No username or account number is ever sent. Try it: `npm run proxy` in one terminal, then `CIH_MODE=proxy npm start`.

## Carnet du Hanout (l-kridi)

Moroccan shops keep a paper notebook of what customers owe. MizanPro turns it into money:

1. **Scan** (tab "Carnet" → 📷): the owner photographs a page. The photo is shrunk in the browser and read by Gemini (vision); without a key, a saved demo page is used so the demo works offline. Every row is untrusted: validated, sanitized, injected text dropped. **Nothing is saved until the owner confirms.**
2. **Understand** (`get_receivables`): total owed, oldest debts, amounts by age, and whether collecting would cover a forecast shortfall. A `money_owed` alert joins the morning check.
3. **Remind**: Mizan proposes `SEND_PAYMENT_LINK` with the `debt_id` (from chat, the daily check or the "Rappeler" button). The owner approves; the link and a polite Darija WhatsApp message are created.
4. **Get paid**: the signed CIH `payment_link.paid` webhook marks the debt paid (partial payments reduce it).

Money owed is never added to the bank balance or the forecast. Demo: persona Fatima → Carnet → 📷 (any photo) → ✓ Confirm all → "6 clients owe you 3,650 DH, enough to cover the 3,301 DH gap on 05/12" → 📨 Remind → approve in "À valider" → 🧪 Simulate payment.

API: `GET /api/carnet?business_id=…`, `POST /api/carnet` with `add`, `update`, `delete_id`, `remind_id` or `scan`.

## Je dois (what the shop owes) and credit in the Mizan Score

The mirror of the carnet: money the shop owes.

1. **Supplier purchases on credit** (tab "Je dois", or tell Mizan "chrit tissu b 3000 kridi mn 3nd Hamid, nkhelsou f 20/12"): supplier, amount, due date (30 days if not said). From chat, Mizan proposes `DECLARE_SUPPLIER_DEBT` and the owner confirms. The owner records payments herself ("J'ai tout payé" / "Payé une partie"); Mizan never pays anyone.
2. **Loans**: CIH loans are detected from the account (monthly `loan_repayment` instalments); other loans (micro-credit association, family…) are added by hand with what is left and the monthly payment.
3. **Forecast**: supplier dues (overdue ones count as due today) and declared loan instalments are included in `forecast_cash`, so a big supplier bill can trigger the shortfall warning.
4. **Alerts**: `supplier_overdue` (pushed) and `supplier_due_soon` (in the app).
5. **Mizan Score, new factor `credit` (15 pts)**: repayment record (8 pts: CIH instalments paid on schedule, supplier debts paid by their due date + 3 days grace, every overdue debt counts against; no history = neutral 4) + debt load (7 pts: monthly loan instalments + supplier dues of the next 30 days vs monthly sales; full points up to 15%, zero at 50%). Loans left the `obligations` factor so they are not counted twice. New weights: cash buffer 15, overdraft 15, deposits 15, separation 10, sales trend 15, obligations 15, credit 15.

Agent tool: `get_my_debts` (no tool name may contain "pay"). API: `GET /api/payables?business_id=…`, `POST /api/payables` with `add_supplier`, `pay`, `delete_id`, `add_loan` or `delete_loan_id`.
