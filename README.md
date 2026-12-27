# Twiggy Genie — Order Food From Any AI Assistant, Over MCP

Twiggy Genie is a full-stack AI food-ordering platform built for the **India AI Open (Round 2)** hackathon. It combines:

1. **Twiggy Commerce API** — 120 restaurants & 3,000 dishes across 6 Indian cities (seeded with original IDs `R001`–`R120`, `D0001`–`D3000`), distance-based ETA calculation, closed-restaurant blocking, and a deterministic order-lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Remote Streamable HTTP MCP Server (`/mcp`)** — Per-user Bearer authentication, strict Zod input schemas, all 8 required tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) plus `update_cart_item` and `get_order_history`.
3. **Genie Web Agent** — Streaming chat with expandable MCP tool-call traces, live cart panel, voice ordering (speech in & out), Hinglish support, preference memory (*"your usual"*), live SSE order tracking pushed directly into the chat, time-of-day/weather suggestions, and shareable group orders (`/group/[code]`).

---

## Live Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full system diagram, security boundaries, and walkthrough notes.

- **Stack**: Next.js 15 (App Router, TypeScript), Tailwind CSS v4, Zod, Postgres (`pg`, optional Neon/Supabase) with automatic zero-config embedded persistence fallback.
- **Demo Account**: `demo@twiggy.app` / `twiggy123` (Veg · Peanut allergy · Bengaluru · includes a past order for *"your usual"*).

---

## Evaluator Contract & Remote MCP

### 1. Create a Fresh Test Token (`POST /api/eval/token`)

```bash
curl -X POST https://<YOUR_VERCEL_URL>/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Returns:
```json
{
  "token": "<SIGNED_JWT_BEARER_TOKEN>",
  "token_type": "Bearer",
  "mcp_endpoint": "/mcp",
  "user": { "id": "usr_eval_...", "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500 }
}
```

### 2. Connect Any MCP Client to `/mcp`

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "streamable-http",
      "url": "https://<YOUR_VERCEL_URL>/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN_FROM_POST_/api/eval/token>"
      }
    }
  }
}
```

Test directly with cURL:

```bash
curl -X POST https://<YOUR_VERCEL_URL>/mcp \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### Exposed MCP Tools

| Tool | Purpose |
| --- | --- |
| `search_restaurants` | Filter restaurants by city, cuisine, query, diet, rating, price, ETA, open status (sanitized descriptions) |
| `get_menu` | Menu with computed ETA, spice level, allergens, and per-user safety annotations |
| `add_to_cart` | Adds dish with server-side diet, allergen, and closed-restaurant guardrails + safe alternatives |
| `view_cart` | Returns itemized cart, delivery fee, GST, ETA, budget & high-value flags |
| `preview_order` | Validates cart and issues a single-use, 10-minute `confirmation_id` bound to cart hash |
| `place_order` | Requires valid unexpired `confirmation_id` (and `high_value_confirmed: true` when total > ₹2,000) |
| `track_order` | Returns live simulated lifecycle status (`PLACED` → `DELIVERED`) |
| `cancel_order` | Cancels user-owned order while in `PLACED`, `ACCEPTED`, or `PREPARING` |
| `update_cart_item` | Multi-turn quantity update, swap dish, or clear cart |
| `get_order_history` | Past orders + *"your usual"* safe preference memory suggestion |

---

## Requirements Checklist

| Req | Status | Notes |
| --- | --- | --- |
| M1 Auth & Profile | Done | Sign up / Sign in (`scrypt` + signed JWT), profile with city, address, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, budget, per-user isolation |
| M2 Commerce API | Done | Filters + Haversine ETA, closed-restaurant blocking, simulated lifecycle + manual step advance |
| M3 Remote MCP Server | Done | Streamable HTTP at `/mcp`, Bearer auth, Zod schemas, enforced confirmation ID flow |
| M4 Genie Agent | Done | Shared MCP tools, multi-turn edits (`"make it two"`, `"swap ... less spicy"`), clarifying questions, confirmation before ordering |
| M5 Code Guardrails | Done | Allergen, diet, closed restaurant, `> ₹2,000` double confirmation, prompt-injection stripping + untrusted data fencing |
| M6 Evals | Done | Runs **all 40 intents** from `intents.json` end-to-end (`npm run eval`) |
| G1 Streaming + Tool Trace | Done | SSE streaming chat with expandable per-call MCP trace pills |
| G2 Preference Memory | Done | *"Your usual"* reorder card powered by `get_order_history` |
| G3 Live SSE Tracking | Done | `/api/orders/[id]/stream` pushes status transitions directly into the chat |
| Bonus | Done | **Voice ordering** (Web Speech API in/out), **Hinglish**, **Group Orders** (`/group/[code]`), **Time-of-day & Weather** suggestions |

---

## Evaluation Results (M6)

Run locally:
```bash
npm run eval
```

Latest verified run (`evals/results.json`, all **40/40** intents from `intents.json`, engine `genie-deterministic-mcp`):

| Metric | Result |
| --- | --- |
| Intents evaluated | **40 / 40** (requirement: ≥ 25) |
| Task success rate | **100.0%** (40 passed, 0 failed) |
| Constraint violations (diet / allergen / budget / closed / injection / confirmation) | **0** |
| Average MCP tool calls per intent | **3.50** |
| Latency (avg / p50 / p95) | **10.5 ms / 14 ms / 20 ms** |
| Estimated total LLM cost | **$0.00** (zero-key deterministic MCP engine; plug in `GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY` for live LLM reasoning) |

### One Real Finding From Dataset & Eval Review (Walkthrough)

While inspecting dataset coverage against the 40 intents, we discovered that **every Chinese dish in the dataset contains `soy`** (`0` soy-free Chinese dishes across all 6 cities), and **Chennai / Hyderabad / Mumbai have `0` desserts priced ≤ ₹150**. Initially, requests like `"chinese food, I am allergic to soy"` either dead-ended with an unhelpful empty result or risked relaxing too silently. We updated Genie to explicitly refuse unsafe cuisine matches and immediately run a second MCP search to propose verified safe alternatives from open restaurants in the user's city.

---

## Automated MCP & Guardrail Test Suite

Start the server (`npm run dev` or `npm run start`), then run:

```bash
npm run test:mcp
```

Tests verify:
- 401 on unauthenticated `/mcp`
- `POST /api/eval/token` isolated user creation
- MCP `initialize`, `tools/list`, and all 8 required tools
- Neutralization of all 8 prompt-injected restaurant descriptions
- Diet traps (`veg` → `nonveg`, `jain` → non-Jain veg)
- Allergen trap (`shellfish` allergy → prawn dish)
- Closed-restaurant blocking
- Forged, cross-user, and reused `confirmation_id` rejections
- `> ₹2,000` high-value second-confirmation enforcement
- Full `preview_order → place_order → track_order → cancel_order` lifecycle

---

## Local Development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Click **Try Demo Account** to test immediately!

---

## Deploy to Vercel

1. Push this repository to a **public GitHub repo**.
2. Import the repo in [Vercel](https://vercel.com/new) (framework preset: **Next.js** — auto-detected).
3. Add environment variable:
   - `AUTH_SECRET` — any strong random string (e.g. `openssl rand -hex 32`)
4. Optional environment variables (the app works completely without them!):
   - `DATABASE_URL` — Neon / Supabase Postgres URL (auto-migrates & seeds on first request, or run `npm run seed`)
   - `GEMINI_API_KEY` (or `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`) — enables live LLM tool-calling alongside the same MCP guardrails
5. Deploy! Your live app is at `https://<project>.vercel.app`, and the remote MCP endpoint is at `https://<project>.vercel.app/mcp`.
