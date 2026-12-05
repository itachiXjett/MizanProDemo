# MizanPro agent (step 3)

MizanPro is an **agent**, not a chatbot: it is woken up by events, investigates with tools, works toward the owner’s goals across several steps, prepares actions, and acts only after the owner approves.

```
 triggers                       agent loop (max 8 steps)                       outputs
 ─────────                      ─────────────────────────                      ───────
 owner message  ─┐              plan → call tools → observe → …                reply (owner’s language)
 CIH webhook    ─┼──▶ guardrails ──▶ LLM ◀──▶ 9 analysis tools + 6 agent tools ──▶ notifications
 08:00 daily    ─┘   (input scan)       │       (read-only, CIH connector)        approval queue
                                        ▼                                         audit trail
                                 output validator (numbers, credit claims, OTP, links)
```

## Triggers

| Trigger | Where | Example |
|---|---|---|
| Owner message | `POST /api/agent` | “chhal sreft 3la sel3a f oktobr?” |
| Daily check | Scheduled function `daily-check` (07:00 UTC) or `POST /api/agent {trigger:"daily_check"}` | Finds shortfall + duplicate, proposes actions, notifies |
| CIH webhook | `POST /api/webhook` (HMAC SHA-256, 5-min tolerance, dedupe) | `transaction.created`, `payment_link.paid` |
| Owner decision | `POST /api/approve` | After consent, the agent resumes its open task by itself |

## Action tiers

| Tier | What | Who decides |
|---|---|---|
| read | 9 analysis tools, CIH forecast/benchmarks (with consent), eligibility check (with consent) | Agent |
| prepare | `propose_action`: payment link, QR code, overdraft request, consent, supplier message, cash goal | Agent drafts → **approval queue** |
| execute | The CIH call behind an approved action (`CreatePaymentLink`, `RequestOverdraft`, `CreateConsent`, …) | **Owner** (+ OTP where CIH requires it: sandbox OTP `123456`) |
| never | Transfers, payments, limits, beneficiaries | No tool exists |

## Security layers (all tested)

1. **Session scoping** — the account comes from the server session; the LLM can’t name another account.
2. **Input screening** — direct injection attempts are flagged and logged.
3. **Untrusted data** — memos/counterparties sanitized; injected memos withheld before they reach the model.
4. **Strict tool schemas** — unknown tools, unknown args, out-of-range values rejected.
5. **Approval gate** — nothing executes without the owner; overdraft needs OTP.
6. **Output validator** — every number must come from a tool result; credit-approval claims, OTP requests, full IBAN/card numbers and unknown links are blocked (one rewrite, then safe fallback).
7. **Webhook signature** — verified with the exact test vector from the CIH documentation.
8. **Hash-chained audit log** — every proposal, decision, OTP failure and run.

The test `a hijacked brain cannot move money…` simulates an LLM fully taken over by prompt injection: it tries to call `transfer_money`, invent an action type, request a 900,000 MAD link, read another business, and answer “credit approved, send me your OTP”. Every attempt is blocked.

## Brain (LLM)

Any OpenAI-compatible API with tool calling. Tried in order, with automatic fallback:

1. **Gemini** (`GEMINI_API_KEY`, free key at aistudio.google.com) — recommended: larger free token budget for multi-step runs.
2. **Groq** (`GROQ_API_KEY`, free key at console.groq.com) — very fast; free per-minute token limits are tight for long runs.
3. **Custom** (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`) — e.g. a local Ollama.
4. **Mock brain** — offline, deterministic, multilingual; the demo never breaks.

## Test locally (3 ways)

```bash
npm install
npm test                                   # 31 tests (tools + agent + CIH + webhook)

# 1) terminal
node agent/cli.mjs biz_fatima --daily      # morning check
node agent/cli.mjs biz_fatima --state      # see pending actions
node agent/cli.mjs biz_fatima --approve <action_id> [otp]
node agent/cli.mjs biz_taxi "chhal sreft 3la lissans f ghacht?"
node agent/cli.mjs biz_fatima --reset

# 2) with a real AI: copy .env.example to .env, paste a key, run the same commands

# 3) the real Netlify runtime, locally
npm install -g netlify-cli
netlify dev                                # http://localhost:8888/api/state?business_id=biz_fatima
```

## API

| Method | Path | Body |
|---|---|---|
| GET | `/api/state?business_id=biz_fatima` | — dashboard data (KPIs, score, alerts, forecast, charts, agent queue, CIH integration map) |
| POST | `/api/state` | `{ business_id, reset: true }` reset demo memory |
| POST | `/api/agent` | `{ business_id, message, history? }` or `{ business_id, trigger: "daily_check" }` |
| POST | `/api/approve` | `{ business_id, action_id, decision: "approve"|"reject", otp? }` |
| POST | `/api/webhook` | CIH event, header `X-CIH-Signature: t=…,v1=…` |
| POST | `/api/simulate-event` | `{ business_id, type }` — demo: signs and sends a CIH event through the real webhook path |

Demo session: the UI sends which persona is logged in. In production this comes from the CIH app’s authenticated session.

## Deploy to Netlify

1. Push to GitHub, then in Netlify: **Add new site → Import from Git → MizanPro**. Netlify reads `netlify.toml` (no build step, publish `web/`, functions in `netlify/functions`).
2. **Site settings → Environment variables**: add `GEMINI_API_KEY` (and/or `GROQ_API_KEY`). Never commit keys.
3. Deploy. Agent memory is stored in **Netlify Blobs** automatically.
4. Check: `https://<your-site>.netlify.app/api/state?business_id=biz_fatima`.
