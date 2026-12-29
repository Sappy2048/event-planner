# Event Planner — Build Progress

Reference log of what has been built so far for the **Multi-Vendor Event Scheduler & Rescheduler** (Cognizant Open Agentic Web Challenge, MVP Profile 0.3).

## Current Status (Branch: `Issue-Fix`)
- **`api/` (Shared D1 State Layer):** Migrated from KV to Cloudflare D1 with optimistic concurrency (`version` compare-and-swap + retry), strict input validation, required `X-Demo-Session` header, and clean human-readable error messages. **`12 / 12` tests passing** (`cd api && npm test`).
- **`apps/` (Three Standalone Frontend Sites):** Wired to `api/` with an updated in-memory D1 adapter in `apps/shared/local-api.js` (synced to all sites via `scripts/sync-shared.mjs`). **`13 / 13` scenario tests passing** (`node --test "apps/tests/*.test.mjs"`).
- **`.gitignore`:** Added at repo root (`node_modules/`, `.wrangler/`, `.dev.vars`, `.env*`, logs, OS files).
- **Intentionally deferred:**
  - Server-side repricing of `totalInr` (Issue 4) — kept deferred so pricing rules live solely in each vendor's `policies.js` rather than being duplicated in `api/`.
  - Cost meter redesign (Issue 7) — requires the official `agentify-website` runtime hooks (`network.hocon`, manifests, `runtime/`), which are not in this repo yet.

## Repository Layout

```text
event-planner/
├── .gitignore                         # [Done] Ignores node_modules, .wrangler, secrets
├── PROGRESS.md                        # [Done] This reference log
├── api/
│   ├── package.json                   # [Done] ES Modules, wrangler devDep, zero runtime deps
│   ├── wrangler.toml                  # [Done] D1 binding DB (placeholder database_id)
│   ├── migrations/
│   │   └── 0001_init.sql              # [Done] namespaces table with version column
│   ├── src/
│   │   ├── seed.js                    # [Done] Pure seed factories (venue, catering, coord)
│   │   ├── validators.js              # [Done] Strict pure validators + clean messages
│   │   └── index.js                   # [Done] Worker handler: D1 + CAS + required session
│   └── test/
│       ├── validators.test.js         # [Done] 8/8 passing (rules, formats, clean messages)
│       └── api.test.js                # [Done] 4/4 passing (session, isolation, concurrency)
├── apps/
│   ├── README.md                      # Site overview and run commands
│   ├── shared/
│   │   ├── config.js                  # Origins (8001–8003, api: 8787), ?mock=1, session
│   │   ├── state-api.js               # 5-call client wrapping GET/POST/PATCH/DELETE/reset
│   │   └── local-api.js               # In-memory D1 adapter (supports delayMs for tests)
│   ├── site-a-coordinator/            # Coordinator dashboard (http://localhost:8001, ns: coord)
│   ├── site-b-venue/                  # MetroSpace Venues (http://localhost:8002, ns: venue)
│   ├── site-c-catering/               # Saffron & Spice Catering (http://localhost:8003, ns: catering)
│   └── tests/
│       └── scenarios.test.mjs         # [Done] 13/13 passing
└── scripts/
    ├── dev.mjs                        # Runs sites on 8001–8003 + optional in-memory API on 8787
    └── sync-shared.mjs                # Copies apps/shared/ & api/src/ into each site's js/shared/
```

## Key Changes on `Issue-Fix`
1. **KV → D1 with optimistic concurrency** (`api/migrations/0001_init.sql`, `api/wrangler.toml`, `api/src/index.js`, `apps/shared/local-api.js`):
   - Strongly consistent SQLite table `namespaces(session, ns, data, version)`.
   - Lazy seeding uses `INSERT OR IGNORE` + re-`SELECT`.
   - Mutations run through `mutateNamespace()`, checking `WHERE session = ? AND ns = ? AND version = ?` and retrying up to 5 times on concurrent edits (`409 CONCURRENT_MODIFICATION` if exhausted).
   - `POST /reset` atomically upserts all 3 namespaces in a single `db.batch(...)`.
   - Concurrent non-conflicting bookings now receive distinct IDs (`VEN-104`, `VEN-105`) with zero lost writes; concurrent same-slot bookings result in `201` + `409`.
2. **Strict input validation & clean messages** (`api/src/validators.js`):
   - Rejects missing/invalid calendar dates (`INVALID_DATE`), non-integer or out-of-range times (`INVALID_TIME_RANGE`, `INVALID_DELIVERY_TIME`), and non-integer/non-positive `headcount`/`plates` (`INVALID_HEADCOUNT`, `INVALID_PLATES`).
   - Removed raw minute numbers from messages (e.g. `1:00 PM–4:30 PM` instead of `780–990 min`, `12:30 PM` instead of `12:30 PM (750 min)`).
3. **Required `X-Demo-Session`** (`api/src/index.js`):
   - Returns `400 MISSING_SESSION` if the header is missing or fails `/^[a-zA-Z0-9-]{1,64}$/` (no shared `"default"` bucket).
   - `OPTIONS` preflight still returns `204` before checking custom headers.
4. **`.gitignore`:** Added at repo root.
5. **Non-object JSON bodies:** `readJsonBody()` rejects `null`, arrays, and primitives with `400 INVALID_JSON`.

## Local Run Commands
```bash
# Fast local run (sites on 8001–8003 + in-memory D1 API on 8787)
node scripts/dev.mjs

# With Wrangler's local D1 emulator
cd api
npx wrangler d1 migrations apply event-planner-db --local
npx wrangler dev                    # Terminal 1
node ../scripts/dev.mjs --no-api    # Terminal 2

# Tests
node scripts/sync-shared.mjs
(cd api && npm test)                # 12/12 backend tests
node --test "apps/tests/*.test.mjs" # 13/13 scenario tests
```

## Remaining Before Deployment / Next Phase
1. Create the D1 database (`npx wrangler d1 create event-planner-db`), replace `REPLACE_WITH_D1_DATABASE_ID` in `api/wrangler.toml`, and apply migrations (`--remote`).
2. Replace `REPLACE-ME` production origins in `apps/shared/config.js`, then run `node scripts/sync-shared.mjs`.
3. Build the agent networks (`network.hocon`, manifests, `runtime/`), Live AI mode, and redesigned cost meter (connecting at `apps/site-a-coordinator/js/runtime-bridge.js`).
4. Optionally share vendor pricing logic if server-side `totalInr` verification (Issue 4) is wanted later.
