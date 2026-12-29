# Event Planner — Build Progress

Reference log of what has been built so far for the **Multi-Vendor Event Scheduler & Rescheduler** (Cognizant Open Agentic Web Challenge, MVP Profile 0.3).

## Current Status
- **`api/` (Shared KV State Layer):** Complete and verified (`6 / 6` unit tests passing in `api/test/validators.test.js`, committed on `main` at `b26b177`).
- **`apps/` (Three Standalone Frontend Sites):** Present and **already wired** to `api/` (`13 / 13` scenario tests passing via `node --test "apps/tests/*.test.mjs"`).
- **`scripts/` (Local Dev & Sync):** Present (`dev.mjs` and `sync-shared.mjs`).
- **Not built yet:** Agent networks (`network.hocon`, manifests, `runtime/`), Live AI mode, and the cost meter (`site-a-coordinator/js/runtime-bridge.js` is the hook point).

## Repository Layout

```text
event-planner/
├── PROGRESS.md                        # [Done] This reference log
├── api/
│   ├── package.json                   # [Done] ES Modules, wrangler devDep, zero runtime deps
│   ├── wrangler.toml                  # [Done] BOOKINGS_KV binding (placeholder IDs)
│   ├── src/
│   │   ├── seed.js                    # [Done] Pure seed factories (venue, catering, coord)
│   │   ├── validators.js              # [Done] Pure domain validators
│   │   └── index.js                   # [Done] Cloudflare Worker fetch handler
│   └── test/
│       └── validators.test.js         # [Done] 6/6 passing (node:test)
├── apps/
│   ├── README.md                      # Site overview and run commands
│   ├── shared/                        # Shared UI, config, API client, mock bridge
│   │   ├── config.js                  # Origins (8001–8003, api: 8787), ?mock=1, session
│   │   ├── state-api.js               # 5-call client wrapping GET/POST/PATCH/DELETE/reset
│   │   └── local-api.js               # Runs api/src/index.js in memory for dev & ?mock=1
│   ├── site-a-coordinator/            # Coordinator dashboard (http://localhost:8001, ns: coord)
│   ├── site-b-venue/                  # MetroSpace Venues (http://localhost:8002, ns: venue)
│   ├── site-c-catering/               # Saffron & Spice Catering (http://localhost:8003, ns: catering)
│   └── tests/
│       └── scenarios.test.mjs         # [Done] 13/13 passing
└── scripts/
    ├── dev.mjs                        # Runs sites on 8001–8003 + optional in-memory API on 8787
    └── sync-shared.mjs                # Copies apps/shared/ & api/src/ into each site's js/shared/
```

## Completed Components

### Backend (`api/`)
- **Project & Worker config** (`api/package.json`, `api/wrangler.toml`):
  - `"type": "module"`, zero runtime dependencies, devDependency on `wrangler` (`^4.0.0`).
  - Scripts: `dev` (`wrangler dev`), `test` (`node --test`), `deploy` (`wrangler deploy`).
  - `compatibility_date = "2026-01-01"`, KV namespace binding `BOOKINGS_KV` (placeholder IDs for deploy; local emulator works out of the box).
- **Pure seed factories** (`api/src/seed.js`):
  - `createVenueSeed()`, `createCateringSeed()`, `createCoordSeed()` return fresh deep objects on every call.
  - Time convention: `YYYY-MM-DD` dates and minutes-from-midnight integers (`startMin`, `endMin`, `deliveryMin`).
  - Venue: 3 rooms (`studio-a`, `main-hall-b`, `terrace-lounge`), 3 confirmed bookings (`VEN-101` Sat `2027-01-16`, `VEN-102` & `VEN-103` Fri `2027-01-15`).
  - Catering: 3 tiers (`snack-box`, `working-buffet`, `premium-plated`), 1 confirmed order (`CAT-101` Sat `2027-01-16`).
  - Coord: 1 confirmed event (`EVT-101` linked to `VEN-101` & `CAT-101`).
- **Pure validators** (`api/src/validators.js`):
  - `validateVenueBooking(state, draft, ignoreBookingId = null)`: checks room, time range, headcount, `CAPACITY_EXCEEDED`, and 60-minute buffer (`SLOT_BUFFER_CONFLICT`).
  - `validateCateringOrder(state, draft)`: checks tier, plates, `BELOW_MIN_PLATES`, UTC-safe day-of-week, and `hotSetupRequired` windows (`SUNDAY_WINDOW_VIOLATION` before `750`, `FRIDAY_CUTOFF_VIOLATION` after `1230`).
- **Cloudflare Worker handler** (`api/src/index.js`):
  - CORS reflecting `Origin` for `http://localhost:*`, `http://127.0.0.1:*`, `https://*.pages.dev`, and `ALLOWED_ORIGINS`. `OPTIONS` preflight returns `204`. Allows `Content-Type` and `X-Demo-Session`.
  - Session scoping via `X-Demo-Session` (default `"default"`, sanitized) keyed as `${session}:ns:${ns}` with lazy seeding on first read/write.
  - Routes: `GET /state/:ns`, `POST /book/:ns` (with `idempotencyKey`), `PATCH /book/:ns/:id`, `DELETE /book/:ns/:id` (soft-delete to `CANCELLED`), `POST /reset` (parallel reset of all 3 namespaces).
- **Unit tests** (`api/test/validators.test.js`):
  - `npm test` inside `api/` → **6 / 6 passed** (`node:test` + `node:assert/strict`).

### Frontend Wiring (`apps/` + `scripts/`)
- **Shared client (`apps/shared/state-api.js`)**: All three sites call the exact 5 Worker endpoints via `createStateApi({ ns, session, baseUrl, useMock })`, sending `Content-Type: application/json` and `X-Demo-Session`. Maps `4xx` responses to `ApiRefusal(code, message)`.
- **Per-site API clients**:
  - `site-a-coordinator/js/api-client.js` → `ns: "coord"` (vendor mutations go through vendor actions / `demo-bridge.html`, never directly).
  - `site-b-venue/js/api-client.js` → `ns: "venue"`.
  - `site-c-catering/js/api-client.js` → `ns: "catering"`.
- **Single source of truth (`scripts/sync-shared.mjs`)**: Copies `apps/shared/*` and `api/src/{seed.js,validators.js,index.js}` (renamed to `worker.js` with a generated header comment) into each site's `js/shared/`. Always edit originals, never the copies.
- **Scenario tests (`apps/tests/scenarios.test.mjs`)**: `node --test "apps/tests/*.test.mjs"` → **13 / 13 passed**.

## Local Run Commands
```bash
# Fast local run (sites on 8001–8003 + api/src on 8787 in memory)
node scripts/dev.mjs

# With Wrangler's local KV emulator
cd api && npx wrangler dev          # Terminal 1
node scripts/dev.mjs --no-api       # Terminal 2

# Tests
cd api && npm test                  # 6/6 validator unit tests
node --test "apps/tests/*.test.mjs" # 13/13 scenario tests
```

## Remaining Before Deployment / Next Phase
1. Replace placeholder KV IDs in `api/wrangler.toml` (`REPLACE_WITH_KV_NAMESPACE_ID`, `REPLACE_WITH_PREVIEW_KV_NAMESPACE_ID`).
2. Replace `REPLACE-ME` production origins in `apps/shared/config.js`, then run `node scripts/sync-shared.mjs`.
3. Build the agent networks (`network.hocon`, manifests, `runtime/`), Live AI mode, and cost meter (connecting at `apps/site-a-coordinator/js/runtime-bridge.js`).
