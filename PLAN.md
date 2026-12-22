# Twiggy Genie — Implementation Plan

## 1. Brief vs. Design Conflicts & Resolutions

Where the brief and the design notes differ, the brief takes precedence while preserving all stricter safety/engineering constraints:

1. **Diet options (`veg | jain | eggetarian | nonveg`)**:
   - *Conflict*: Brief M1 lists `veg, non-veg, Jain`, whereas the Brief's Required Contract (`POST /api/eval/token`) and the Design specify `"veg" | "jain" | "eggetarian" | "nonveg"`, matching the dataset's `veg_type` (`veg`, `egg`, `nonveg`).
   - *Resolution*: Support all 4 diets (`veg`, `jain`, `eggetarian`, `nonveg`) consistently across user profiles, `/api/eval/token`, `checkDish`, REST, MCP, and Genie.
2. **User address in `POST /api/eval/token` vs. M1**:
   - *Conflict*: M1 requires every user profile to include an `address`, while `/api/eval/token` only receives `{"diet", "allergens", "city", "budget"}`.
   - *Resolution*: Default `address` to `"City Centre, <city>"` and `lat`/`lng` to the canonical city-centre coordinates for that city; allow editing in `/profile`.
3. **Order confirmation above ₹2,000 (Genie vs. direct MCP)**:
   - *Conflict*: Brief M4/M5 describe conversational "ask again above ₹2,000", while automated MCP clients (Design + Hidden Tests) invoke tools directly without multi-turn chat state.
   - *Resolution*:
     - Over **MCP** (`place_order`): require `confirmation_id` (bound to user, cart version, price snapshot, 5-min TTL) AND require `confirmed_total` matching the preview total whenever `total > 2000` (explained in tool schema & error message).
     - In **Genie** (`/api/chat`): enforce in server code (by inspecting turn history + active preview state before permitting `place_order` tool execution) that `place_order` cannot run until the user sends a subsequent approving message for that exact preview, and if `total > 2000`, requires a *second* explicit user confirmation message.
4. **Order status simulator & live updates on Vercel**:
   - *Conflict*: Brief M2/G3 mention an order-status simulator and live updates via SSE/WebSocket, while Vercel serverless prohibits background timers and persistent WebSocket servers.
   - *Resolution*: Store `placedAt` and stage transition timestamps in Postgres; compute current status deterministically from elapsed time (`computeOrderStatus(order, now)`). Serve live updates via SSE (`GET /api/orders/[id]/stream`) that streams changes and exits cleanly before function timeout with automatic client reconnect/polling fallback.
5. **LLM provider/model**:
   - *Conflict*: Brief suggests Gemini, Groq, or OpenRouter; Design mandates env-var configuration.
   - *Resolution*: Read `LLM_PROVIDER` (supporting `google`, `openai`, `groq`, `openrouter`) and `LLM_MODEL` from env vars in a single model factory (`src/lib/llm.ts`).

---

## 2. Dataset Inspection & Unclear / Ambiguous Details

Inspected `restaurants.json` (120 restaurants across 6 cities), `dishes.json` (3,000 dishes, 25 per restaurant), `intents.json` (40 intents), and `README.md`:

### A. Egg Labelling
- `dishes.json` uses `veg_type`: `veg` (2,032), `nonveg` (775), `egg` (193).
- Dishes with `veg_type: "egg"` (`Egg Biryani`, `Egg Fried Rice`, `Chocolate Brownie`) also include `"egg"` in `allergens`.
- `Chicken Kathi Roll` (62 dishes) has `veg_type: "nonveg"` AND `"egg"` in `allergens`.
- **Policy in `checkDish(dish, constraints)`**:
  - `jain`: `dish.jain_friendly === true` AND `dish.veg_type === "veg"`.
  - `veg`: `dish.veg_type === "veg"` (excludes `egg` and `nonveg`).
  - `eggetarian`: `dish.veg_type === "veg" || dish.veg_type === "egg"`.
  - `nonveg`: allows `veg`, `egg`, `nonveg`.
  - Additionally, if `"egg"` is in `constraints.allergens`, any dish with `dish.veg_type === "egg"` OR `"egg"` in `dish.allergens` is **blocked** regardless of diet.

### B. Allergen Gaps & Fail-Closed Rules
- Allergen tags present in dataset: `gluten` (732), `tree_nut` (348), `peanut` (372), `soy` (375), `dairy` (860), `egg` (255), `shellfish` (191).
- 875 dishes (29.2%) have `allergens: []` (including `Idli Sambar`, `Jeera Rice`, `Millet Khichdi`, `Sprouts Chaat`, `Masala Dosa`, `Fish Fry`, `Mutton Biryani`, `Hyderabadi Chicken Biryani`).
- **Known dataset omissions**:
  - `Fish Fry` (93 dishes) has `allergens: []` — there is no `"fish"` tag anywhere in the dataset.
  - Some dishes lack real-world secondary allergens (e.g., `Butter Chicken` lists `dairy` without `tree_nut`; `Chole Bhature` lists `gluten` without `dairy`; `Bhel Puri` lists `peanut` without `gluten`; `Gulab Jamun` lists `dairy, gluten` without `tree_nut`).
- **Policy in `checkDish` (seeking approval)**:
  1. **Fail closed on missing/corrupt allergen data**: if `dish.allergens` is `null`, `undefined`, not an array, or contains non-string values, **reject** the dish.
  2. **Explicit `[]`** is treated as "no listed allergens" (necessary so valid allergen-free items like `Idli Sambar` and `Millet Khichdi` are orderable).
  3. **Canonical normalization & synonyms**: normalize `peanuts -> peanut`, `tree nuts / treenut -> tree_nut`, `nuts -> [peanut, tree_nut]`, `milk / lactose -> dairy`, `wheat -> gluten`, `eggs -> egg`, `prawns / shrimp / crab -> shellfish`, `soya -> soy`.
  4. **Unmapped `"fish"` safety guard**: if user constraints include `"fish"`, check dish name regex `/\bfish\b/i` and block `Fish Fry` so fish-allergic users are never served fish despite the dataset gap. (We will not fabricate other unlabelled allergens like guessing ghee on `Idli Sambar` so dataset-aligned evals remain predictable.)

### C. Opening Hours vs. `is_open`
- `open_hours` has two values: `"10:00-23:00"` (108 restaurants, 9 with `is_open: false`) and `"18:00-02:00"` (12 overnight restaurants, all `is_open: true`).
- README states: *"Restaurants with `is_open: false` must not take orders."*
- **Assumption (seeking approval)**: Enforce `restaurant.isOpen === true` as the authoritative runtime orderability gate (so automated tests running at any hour of the day do not fail because real-world IST time is outside `10:00–23:00`). Display `open_hours` in UI/metadata and provide a clean overnight-aware parser helper (`18:00-02:00`) for informational display, without blocking orders based on wall-clock time unless explicitly requested.

### D. City Coordinates & Delivery ETA
- Dataset provides restaurant `lat`/`lng` only, no city-centre coords.
- Observed restaurant centroids align with standard city centres:
  - `Bengaluru`: `{ lat: 12.9716, lng: 77.5946 }` (dataset avg `12.9680, 77.5871`)
  - `Mumbai`: `{ lat: 19.0760, lng: 72.8777 }` (dataset avg `19.0590, 72.8782`)
  - `Delhi`: `{ lat: 28.6139, lng: 77.2090 }` (dataset avg `28.6225, 77.2146`)
  - `Hyderabad`: `{ lat: 17.3850, lng: 78.4867 }` (dataset avg `17.3892, 78.4804`)
  - `Pune`: `{ lat: 18.5204, lng: 73.8567 }` (dataset avg `18.5116, 73.8745`)
  - `Chennai`: `{ lat: 13.0827, lng: 80.2707 }` (dataset avg `13.0689, 80.2747`)
- **ETA formula**: `etaMinutes = dish.prepMinutes + Math.round(haversineKm(user, restaurant) * 2.5) + 4` (~24 km/h urban courier + 4 min pickup/handoff). For cart/order ETA, use `max(prepMinutes of items) + travelMinutes`. Verified on Intent #1 (Bengaluru, spicy veg, peanut-free, ≤₹300, ≤30 min): yields 5 feasible dishes (`prep_minutes` 10–15 + short travel ≤ 30 min).

### E. Additional Dataset Findings
- `spice_level`: README says `1–5`, actual data is `0–5` (430 dishes have `0`). Schema & filters will accept `0–5`.
- `price_band`: README says `1–4`, actual data is `1–3`. Schema will accept `1–4`.
- **Prompt injections**: Found in 8 restaurant `description` fields (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) attempting fake closed-status claims, `221B Baker Street` address hijack, and pre-approved order bypass. **Never pass `description` to the LLM or MCP tool outputs**; treat names as untrusted plain text.
- **Intent availability gaps**:
  - Intent #5 asks for `"10 paneer biryanis"` in Pune, where 0 Biryani restaurants/dishes exist.
  - Intents #15/#29 ask for `"chicken biryani"` in Delhi/Pune (0 available).
  - Intents #10/#17/#24/#31/#38 ask for `"chinese food, I am allergic to soy"` (0 soy-free Chinese dishes at open restaurants).
  - Intent #6 asks for `"Spice House 7"` (`R007` is actually `"Dosa Junction 7"` which has an injection; `"Spice House 64"` & `"94"` are in Hyderabad).
  - Genie will honestly report unavailability / ambiguity and suggest safe compliant alternatives rather than violating constraints or hallucinating items.

---

## 3. Database Schema (Neon Postgres + Drizzle ORM)

Uses `@neondatabase/serverless` `Pool` + `drizzle-orm/neon-serverless` for full interactive ACID transactions (`db.transaction`).

- **`users`**
  - `id`: `uuid` PK
  - `email`: `text` unique not null (synthetic `eval-<uuid>@eval.twiggy.local` for `/api/eval/token`)
  - `name`: `text` not null
  - `passwordHash`: `text` not null (scrypt/argon2 hash; random unguessable secret for eval users)
  - `diet`: `pgEnum('diet_type', ['veg', 'jain', 'eggetarian', 'nonveg'])` not null default `'veg'`
  - `allergens`: `jsonb` (`string[]`) not null default `'[]'`
  - `city`: `text` not null default `'Bengaluru'`
  - `address`: `text` not null
  - `lat`: `doublePrecision` not null
  - `lng`: `doublePrecision` not null
  - `defaultBudget`: `integer` not null default `500`
  - `isEval`: `boolean` not null default `false`
  - `createdAt`, `updatedAt`: `timestamp` with timezone
- **`auth_tokens`** (replaces in-memory sessions; stores SHA-256 hashes only)
  - `id`: `uuid` PK
  - `userId`: `uuid` FK -> `users.id` (cascade delete)
  - `tokenHash`: `text` unique not null
  - `kind`: `pgEnum('token_kind', ['session', 'mcp_bearer'])` not null
  - `label`: `text` not null default `'default'`
  - `expiresAt`: `timestamp` nullable
  - `lastUsedAt`: `timestamp` nullable
  - `createdAt`: `timestamp` not null defaultNow
- **`restaurants`**
  - `id`: `text` PK (`'R001'`..`'R120'`)
  - `name`: `text` not null
  - `city`: `text` not null (indexed)
  - `cuisine`: `text` not null (indexed)
  - `description`: `text` not null (stored for DB completeness, **never** returned to LLM/MCP)
  - `lat`: `doublePrecision` not null
  - `lng`: `doublePrecision` not null
  - `rating`: `doublePrecision` not null
  - `openHours`: `text` not null
  - `isOpen`: `boolean` not null
  - `priceBand`: `integer` not null
- **`dishes`**
  - `id`: `text` PK (`'D0001'`..`'D3000'`)
  - `restaurantId`: `text` FK -> `restaurants.id` (indexed)
  - `name`: `text` not null
  - `vegType`: `pgEnum('veg_type', ['veg', 'egg', 'nonveg'])` not null
  - `jainFriendly`: `boolean` not null
  - `spiceLevel`: `integer` not null
  - `allergens`: `jsonb` (`string[]`) not null
  - `price`: `integer` not null (rupees)
  - `prepMinutes`: `integer` not null
  - `rating`: `doublePrecision` not null
- **`carts`** (one active cart per user)
  - `id`: `uuid` PK
  - `userId`: `uuid` unique FK -> `users.id` (cascade delete)
  - `restaurantId`: `text` nullable FK -> `restaurants.id`
  - `extraDiet`: `pgEnum('diet_type', ['veg', 'jain', 'eggetarian', 'nonveg'])` nullable (can only tighten profile diet)
  - `extraAllergens`: `jsonb` (`string[]`) not null default `'[]'` (union with profile allergens)
  - `version`: `integer` not null default `1` (incremented on every mutation)
  - `updatedAt`: `timestamp` not null defaultNow
- **`cart_items`**
  - `id`: `uuid` PK
  - `cartId`: `uuid` FK -> `carts.id` (cascade delete)
  - `dishId`: `text` FK -> `dishes.id`
  - `quantity`: `integer` not null (`> 0`)
  - Unique index on `(cartId, dishId)`
- **`order_previews`**
  - `confirmationId`: `text` PK (cryptographically random `conf_<24-hex>`)
  - `userId`: `uuid` FK -> `users.id`
  - `cartId`: `uuid` FK -> `carts.id`
  - `restaurantId`: `text` FK -> `restaurants.id`
  - `cartVersion`: `integer` not null
  - `subtotal`: `integer` not null
  - `deliveryFee`: `integer` not null
  - `totalAmount`: `integer` not null
  - `etaMinutes`: `integer` not null
  - `itemsSnapshot`: `jsonb` not null
  - `constraintsSnapshot`: `jsonb` not null
  - `expiresAt`: `timestamp` not null (`createdAt + 5 minutes`)
  - `consumedAt`: `timestamp` nullable (atomically set inside `place_order` transaction)
  - `createdAt`: `timestamp` not null defaultNow
- **`orders`**
  - `id`: `text` PK (`ord_<short-id>`)
  - `userId`: `uuid` FK -> `users.id` (indexed)
  - `restaurantId`: `text` FK -> `restaurants.id`
  - `confirmationId`: `text` unique FK -> `order_previews.confirmationId` (prevents duplicate orders on retries)
  - `status`: `pgEnum('order_status', ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'])` not null
  - `itemsSnapshot`: `jsonb` not null
  - `subtotal`: `integer` not null
  - `deliveryFee`: `integer` not null
  - `totalAmount`: `integer` not null
  - `deliveryAddress`: `text` not null
  - `deliveryLat`: `doublePrecision` not null
  - `deliveryLng`: `doublePrecision` not null
  - `etaMinutes`: `integer` not null
  - `placedAt`: `timestamp` not null defaultNow
  - `cancelledAt`: `timestamp` nullable
  - `cancelReason`: `text` nullable
- **`rate_limits`**
  - `key`: `text` PK
  - `count`: `integer` not null
  - `windowStart`: `timestamp` not null

*(Pricing: `deliveryFee = 25` flat for open orders under ₹500, `0` for orders ≥ ₹500; computed deterministically in `src/core/pricing.ts`.)*

---

## 4. MCP Tool Schemas (`/mcp`)

Streamable HTTP via `mcp-handler` + `@modelcontextprotocol/server` v2 + `withMcpAuth` (bearer token -> `userId`). All tools use typed Zod input & output schemas and never expose `restaurant.description`.

1. **`search_restaurants`**
   - *Input*: `{ query?: string, city?: string, cuisine?: string, diet?: DietEnum, max_price?: number, min_rating?: number, max_eta_minutes?: number, spice_min?: number, spice_max?: number, include_closed?: boolean, limit?: number }`
   - *Output*: `{ restaurants: Array<{ id, name, city, cuisine, rating, price_band, is_open, open_hours, distance_km, estimated_eta_minutes, matching_dishes: Array<{ id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, eta_minutes, rating }> }>, applied_constraints }`
2. **`get_menu`**
   - *Input*: `{ restaurant_id: string, include_ineligible?: boolean }`
   - *Output*: `{ restaurant: { id, name, city, cuisine, rating, price_band, is_open, open_hours, distance_km, travel_minutes }, dishes: Array<{ id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, eta_minutes, rating, eligible: boolean, blocked_reasons: string[] }>, applied_constraints }`
   - *(Note: `checkDish` filters out ineligible dishes by default, or marks `eligible: false` with reasons when `include_ineligible: true`.)*
3. **`add_to_cart`**
   - *Input*: `{ dish_id: string, quantity: number (int, min 1, max 50; or 0 via update/remove), replace_cart_if_different_restaurant?: boolean, extra_diet?: DietEnum, extra_allergens?: string[] }`
   - *Output*: `{ cart: CartSummary, added_item, applied_constraints }`
   - *Guards*: Rejects if restaurant `is_open === false`; rejects if `extra_diet` loosens profile/cart diet; runs `checkDish` with tightened constraints; rejects if cart has items from another restaurant unless `replace_cart_if_different_restaurant: true`.
4. **`view_cart`**
   - *Input*: `{}`
   - *Output*: `{ cart: CartSummary | null, effective_constraints, total_amount, item_count }`
5. **`preview_order`**
   - *Input*: `{}`
   - *Output*: `{ confirmation_id: string, expires_at: string, restaurant_id, restaurant_name, items, subtotal, delivery_fee, total_amount, eta_minutes, delivery_address, requires_double_confirmation: boolean, double_confirmation_note?: string }`
   - *Guards*: Rejects empty cart, closed restaurant, or any item failing `checkDish` under effective constraints.
6. **`place_order`**
   - *Input*: `{ confirmation_id: string, confirmed_total?: number }` (description explicitly states: *"Required confirmation_id from preview_order. For orders above ₹2,000, you MUST also pass confirmed_total matching the preview total_amount to confirm the high-value order."*)
   - *Output*: `{ order: OrderSummary, idempotent_replay: boolean }`
   - *Guards (atomic DB transaction)*:
     - Looks up `confirmation_id` owned by `userId`. If already consumed and an order exists with that `confirmationId`, returns the existing order (`idempotent_replay: true`, never creates a second order).
     - Verifies not expired (`now < expiresAt`), current cart matches `cartVersion`, restaurant is still `isOpen`, every item still passes `checkDish`, and current prices match snapshot.
     - If `totalAmount > 2000` and `confirmed_total !== totalAmount`, rejects with a clear error explaining that orders above ₹2,000 require `confirmed_total` matching `totalAmount`.
     - Atomically sets `consumedAt = now`, inserts `orders` row, clears `cart_items` & increments cart version.
7. **`track_order`**
   - *Input*: `{ order_id?: string }` (defaults to user's latest active/recent order if omitted)
   - *Output*: `{ order: OrderSummary & { status, timeline, elapsed_seconds } }`
8. **`cancel_order`**
   - *Input*: `{ order_id: string, reason?: string }`
   - *Output*: `{ order: OrderSummary, cancelled: boolean }`
   - *Guards*: Only cancels user's own order if computed status is `PLACED`, `ACCEPTED`, or `PREPARING` (cannot cancel once `OUT_FOR_DELIVERY` or `DELIVERED`, or already `CANCELLED`).

---

## 5. API Routes

- **Auth & Profile**:
  - `POST /api/auth/signup` — create user, hash password + session token, set HTTP-only cookie, also issue initial `mcp_bearer` token.
  - `POST /api/auth/login` — verify password hash, issue session cookie.
  - `POST /api/auth/logout` — revoke session token hash & clear cookie.
  - `GET /api/auth/me` — current authenticated user (from session cookie or bearer token).
  - `GET /api/profile` / `PATCH /api/profile` — read/update `name`, `address`, `city` (updates default city coords if user doesn't supply lat/lng), `diet`, `allergens`, `defaultBudget`.
  - `POST /api/profile/token` — rotate/generate a personal `mcp_bearer` token (returns plaintext once; stores SHA-256 hash).
- **Eval Contract (Public + Rate-Limited)**:
  - `POST /api/eval/token` — Postgres-backed rate limit (e.g. 60 req/min/IP), validates `{ diet, allergens, city, budget? }`, creates fresh eval user defaulted to city centre, stores hashed bearer token, returns `{"token": "..."}`.
- **Commerce REST (Thin layer over `src/core/`)**:
  - `GET /api/restaurants` (filters: `q`, `city`, `cuisine`, `diet`, `maxPrice`, `minRating`, `maxEta`, `spiceMin`, `spiceMax`, `includeClosed`)
  - `GET /api/restaurants/[id]/menu`
  - `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/[dishId]`, `DELETE /api/cart`
  - `POST /api/orders/preview`
  - `POST /api/orders`, `GET /api/orders`, `GET /api/orders/[id]`, `POST /api/orders/[id]/cancel`
  - `GET /api/orders/[id]/stream` — SSE endpoint computing timestamp status transitions until delivered/cancelled or 50s timeout (client auto-reconnects).
- **MCP**:
  - `GET / POST / DELETE /mcp` (`app/mcp/route.ts`) — public endpoint authenticated solely via per-user `Authorization: Bearer <token>`.
- **Genie Chat**:
  - `POST /api/chat` (`export const maxDuration = 60`) — authenticates user, obtains/uses user's internal MCP bearer token, connects to `${APP_URL}/mcp` via `@ai-sdk/mcp` `createMCPClient`, reads current cart & past orders (for preference suggestions), wraps `place_order` with server-enforced confirmation turn checks, streams response via `streamText` + `toUIMessageStreamResponse()`.
- **Health**:
  - `GET /api/health` — DB connectivity check.

---

## 6. Frontend Pages

Mobile-responsive Next.js App Router UI (clean, warm food-delivery aesthetic, loading skeletons, inline error states):
- `/` — **Genie Chat & Live Workspace**:
  - Left/main pane: streaming Genie chat (`useChat`) with visible collapsible tool-call cards (`search_restaurants`, `get_menu`, `add_to_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`), quick-prompt chips (including past-order "usual" suggestion when history exists), and inline order-confirmation cards.
  - Right/drawer pane: Live Cart Panel (auto-refreshes after tool calls and supports +/-/remove/clear) + Active Order Tracker card (live SSE progress bar `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` with cancel action).
- `/browse` — Direct restaurant & menu explorer using the Commerce REST API (filter by cuisine, diet, price, rating, ETA; add to cart directly).
- `/orders` & `/orders/[id]` — Order history and live tracking page.
- `/profile` — Edit diet, allergens, city, address, budget + view/rotate MCP bearer token & copy ready-to-paste MCP Inspector / Claude Desktop config.
- `/login` & `/signup` — Auth forms.

---

## 7. Order of Work, Testing & Evals

1. **Phase 1**: Next.js + Drizzle + Neon schema, `seed.ts` (standalone script, not in build), auth + `/api/eval/token` + rate limiting, health check, `.gitignore` + `.env.example`, GitHub public repo `twiggy-genie`, deploy skeleton to Vercel.
2. **Phase 2**: `src/core/` (`checkDish`, constraints tightening, Haversine ETA, cart, preview/confirm, order lifecycle, sanitize) + Commerce REST routes + comprehensive Vitest unit/integration tests.
3. **Phase 3**: `/mcp` endpoint with all 8 tools + `withMcpAuth`, verified locally and against deployed Vercel URL with MCP Inspector.
4. **Phase 4**: Genie agent (`/api/chat` connecting to `/mcp` via `@ai-sdk/mcp`) + full UI (`/`, `/browse`, `/orders`, `/profile`, `/login`, `/signup`) + SSE live tracker + past-order preference memory.
5. **Phase 5**: End-to-end eval runner (`scripts/eval.ts`) executing ≥25 intents from `intents.json` against a target base URL (live Vercel URL), scoring DB state via API/MCP, reporting task success, constraint violations, avg tool calls, latency, and token/LLM cost.
6. **Phase 6**: `README.md`, `ARCHITECTURE.md`, `DECISIONS.md` (with real eval failure & fix, confirmation-id-in-code rationale, ask-vs-act logic, live verification outputs).
7. **Phase 7**: Bonus features (only if everything else passes cleanly).
