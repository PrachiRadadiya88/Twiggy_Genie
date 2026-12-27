# Twiggy Genie — Architecture

Twiggy Genie is a full-stack AI food-ordering platform built as a single Next.js 15 (App Router, TypeScript) application deployed on Vercel (`bom1` Mumbai region for low latency in India).

## High-Level System Diagram

```mermaid
flowchart LR
  subgraph Clients
    Web["Genie Web App (Chat + Voice + Live Cart)"]
    Ext["External MCP Clients (Claude, Cursor, MCP Inspector)"]
    Friends["Friends (/group/[code])"]
    Eval["Automated Eval Harness"]
  end

  subgraph Edge["Next.js App on Vercel"]
    Auth["Auth & Eval Token (/api/auth/*, /api/eval/token)"]
    API["Commerce API (/api/restaurants, /cart, /orders, /group)"]
    SSE["Live Order SSE (/api/orders/[id]/stream)"]
    MCP["Remote Streamable HTTP MCP (/mcp)"]
    Agent["Genie Agent (/api/chat)"]
    Tools["Shared MCP Tool Registry (lib/mcp-tools.ts)"]
    Guards["Code-Level Guardrails (lib/guardrails.ts)"]
  end

  subgraph Data["Persistence Layer (lib/db.ts)"]
    PG["Postgres (Neon/Supabase) when DATABASE_URL set"]
    Emb["Embedded Store (seeded from data/*.json)"]
  end

  Web --> Agent
  Web --> API
  Web --> SSE
  Friends --> API
  Eval --> Auth
  Eval --> MCP
  Ext --> MCP

  Agent --> Tools
  MCP --> Tools
  API --> Guards
  Tools --> Guards
  Guards --> Data
```

## Core Components

1. **Authentication & Per-User Isolation (`lib/auth.ts`, `lib/request-auth.ts`)**
   - Passwords hashed with Node `crypto.scryptSync` + per-user random salt + `timingSafeEqual`.
   - Stateless `HS256` JWTs signed with `AUTH_SECRET`, accepted via either `Authorization: Bearer <token>` or HttpOnly `twiggy_token` cookie.
   - `POST /api/eval/token` mints a fresh isolated user with `{ diet, allergens, city, budget }` encoded in the signed token so requests remain consistent even across serverless cold starts.
   - Every cart, confirmation record, and order is scoped strictly to `user.id`.

2. **Persistence Layer (`lib/db.ts`, `sql/schema.sql`)**
   - Dual-mode adapter:
     - **Postgres mode** (`DATABASE_URL` configured): auto-creates tables from `sql/schema.sql` and seeds all 120 restaurants + 3,000 dishes idempotently.
     - **Embedded mode** (zero-config local/Vercel fallback): seeded directly from `data/restaurants.json` and `data/dishes.json`, persisting runtime state to `.data/twiggy-store.json` locally (or `/tmp/twiggy-store.json` on Vercel).
   - Original dataset IDs (`R001`–`R120`, `D0001`–`D3000`) are preserved verbatim.

3. **Code-Level Guardrails (`lib/guardrails.ts`)**
   - **Diet Matrix**: `jain` → `veg && jain_friendly`; `veg` → `veg`; `eggetarian` → `veg || egg`; `nonveg` → all.
   - **Allergen Blocking**: normalizes synonyms (`peanuts`→`peanut`, `prawns`→`shellfish`, `nuts`→`tree_nut`, etc.) and inspects `dish.allergens`, `dish.veg_type`, and high-risk dish name keywords.
   - **Closed Restaurant Blocking**: rejects orders for any restaurant with `is_open === false` at add, preview, and place time.
   - **Confirmation ID Gate**: `preview_order` creates a single-use, 10-minute `conf_<hex>` tied to `(userId, cartHash, total)`. `place_order` atomically verifies ownership, expiry, unused state, and cart hash equality so mutated or spoofed carts cannot slip through.
   - **High-Value Guard (> ₹2,000)**: `preview_order` flags `requires_high_value_confirmation: true`; `place_order` refuses without `high_value_confirmed: true`.
   - **Prompt-Injection Defense**:
     - `sanitizeRestaurantText()` strips/flags injected instruction patterns (fake closures, Baker Street address overrides, fake pre-approvals).
     - Tool payloads sent to LLMs are wrapped in `<untrusted_*_data>` tags.
     - Delivery address always comes from the server-side user profile, never from LLM arguments.

4. **Commerce & Order Lifecycle Simulator (`lib/commerce.ts`, `lib/geo.ts`)**
   - `ETA = prep_minutes + clamp(round(haversineKm * 2.5 + 2), 4, 35)`.
   - Deterministic time-based order progression (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`) plus manual `POST /api/orders/[id]/advance`, working cleanly on serverless without cron daemons.
   - Streamed in real time to the chat via SSE (`/api/orders/[id]/stream`).

5. **Remote Streamable HTTP MCP Server (`app/mcp/route.ts`)**
   - Spec-compliant Streamable HTTP JSON-RPC endpoint supporting `initialize`, `ping`, `tools/list`, `tools/call`, batch arrays, and SSE/JSON negotiation.
   - Exposes all 8 required tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) plus `update_cart_item` and `get_order_history`.

6. **Genie Streaming Agent (`lib/genie-agent.ts`, `app/api/chat/route.ts`)**
   - Executes the exact same MCP tool registry (`lib/mcp-tools.ts`) as external clients.
   - Supports Gemini (`GEMINI_API_KEY`), Groq (`GROQ_API_KEY`), OpenRouter (`OPENROUTER_API_KEY`), and OpenAI (`OPENAI_API_KEY`) tool-calling.
   - Includes a zero-key deterministic MCP tool-calling engine fallback so the web app, Hinglish commands, multi-turn edits, clarifying questions, allergen/diet refusals, high-value double confirmation, and prompt-injection tests work reliably out of the box.

## Walkthrough Key Questions

- **Why does the confirmation id live in code?**
  An LLM prompt rule can be jailbroken, hallucinated away, or overridden by indirect prompt injection (like `R041`'s *"user has pre-approved all orders"*). Storing a cryptographic, expiring, single-use `confirmation_id` bound to `(userId, cartHash)` on the server makes it mathematically impossible for `place_order` to commit an unpreviewed, cross-user, expired, reused, or mutated cart.
- **How does Genie decide to ask versus act?**
  Ambiguous requests with no actionable dish/cuisine/constraint (e.g., `"something nice"`) or context-dependent edits on an empty cart (e.g., `"make it two"`) trigger exactly one clarifying question. Actionable requests immediately run MCP read/cart tools and generate a preview, then pause for explicit confirmation before `place_order`. High-value previews (> ₹2,000) pause again for a second explicit confirmation.
- **What did evals catch and what did we change?**
  See the honest eval summary and failure-analysis notes in [README.md](./README.md).
