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
npm test                                  # 31 tests: tools, agent, CIH connector, webhooks, security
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
