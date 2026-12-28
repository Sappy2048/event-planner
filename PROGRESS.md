# Event Planner — Build Progress

Reference log of what has been built so far for the **Multi-Vendor Event Scheduler & Rescheduler** (Cognizant Open Agentic Web Challenge, MVP Profile 0.3).

## Current Scope
Building **only** the `api/` directory first: a lightweight Cloudflare Worker backed by Workers KV with logical isolation for three namespaces (`venue`, `catering`, `coord`).
- Plain ES Modules JavaScript (Node.js 22+) with **zero runtime dependencies**.
- `seed.js` and `validators.js` will be 100% pure JavaScript (no Cloudflare/HTTP imports).
- `apps/` and `packages/` are **not** scaffolded yet.

## File Status

```text
event-planner/
├── PROGRESS.md              # [Done] This reference log
└── api/
    ├── package.json         # [Done]
    ├── wrangler.toml        # [Done]
    ├── src/
    │   ├── seed.js          # [Done]
    │   ├── validators.js    # [Done]
    │   └── index.js         # [Done]
    └── test/
        └── validators.test.js # [Pending]
```

## Completed Steps

### Step 1: Project & Worker Configuration
- **`api/package.json`**
  - Configured as ES Modules (`"type": "module"`).
  - Scripts: `dev` (`wrangler dev`), `test` (`node --test`), `deploy` (`wrangler deploy`).
  - Only devDependency: `wrangler` (`^4.0.0`). Zero runtime dependencies.
- **`api/wrangler.toml`**
  - Worker name: `event-planner-api`.
  - Entry point: `main = "src/index.js"`.
  - `compatibility_date = "2026-01-01"`.
  - KV namespace binding: `BOOKINGS_KV` with placeholder `id` and `preview_id` for deployment (local `wrangler dev` uses an emulator automatically).

### Step 2: Pure Seed Factories (`api/src/seed.js`)
- Zero Cloudflare/HTTP imports; each factory returns a fresh deep object on every call.
- Time convention: `YYYY-MM-DD` dates and minutes-from-midnight integers (`startMin`, `endMin`, `deliveryMin`).
- **`createVenueSeed()`**:
  - 3 rooms: `studio-a` (50, ₹17,000), `main-hall-b` (100, ₹18,000), `terrace-lounge` (75, ₹14,500).
  - 3 `CONFIRMED` bookings: `VEN-101` (Sat `2027-01-16`, `studio-a`, `840`–`1020`), `VEN-102` (Fri `2027-01-15`, `main-hall-b`, `780`–`990`), `VEN-103` (Fri `2027-01-15`, `studio-a`, `1020`–`1200`).
- **`createCateringSeed()`**:
  - 3 tiers: `snack-box` (₹300, min 25, cold), `working-buffet` (₹450 / ₹360 at 65+, min 40, hot setup), `premium-plated` (₹680, min 30, hot setup).
  - 1 `CONFIRMED` order: `CAT-101` (Sat `2027-01-16`, `working-buffet`, delivery `810`, 40 plates, ₹18,000).
- **`createCoordSeed()`**:
  - 1 `CONFIRMED` event: `EVT-101` (Sat `2027-01-16`, `840`–`1020`, 40 guests, ₹35,000, linked to `VEN-101` & `CAT-101`).

### Step 3: Pure Domain Validators (`api/src/validators.js`)
- Zero Cloudflare/HTTP imports; returns `{ ok: true }` or `{ ok: false, error, message }`.
- **`validateVenueBooking(state, draft, ignoreBookingId = null)`**:
  - Checks room existence (`INVALID_ROOM`), `startMin < endMin` (`INVALID_TIME_RANGE`), `headcount > 0` (`INVALID_HEADCOUNT`).
  - Enforces room capacity (`CAPACITY_EXCEEDED`).
  - Enforces a 60-minute setup/teardown buffer against `CONFIRMED` bookings in the same room & date, skipping `ignoreBookingId` (`SLOT_BUFFER_CONFLICT`).
- **`validateCateringOrder(state, draft)`**:
  - Checks tier existence (`INVALID_TIER`), `plates > 0` (`INVALID_PLATES`), and `plates >= tier.minPlates` (`BELOW_MIN_PLATES`).
  - Uses UTC-safe `YYYY-MM-DD` day-of-week parsing (`INVALID_DATE` if malformed).
  - For `hotSetupRequired` tiers: rejects Sunday deliveries before `750` (12:30 PM) with `SUNDAY_WINDOW_VIOLATION`, and Friday deliveries after `1230` (8:30 PM) with `FRIDAY_CUTOFF_VIOLATION`.

### Step 4: Cloudflare Worker Handler (`api/src/index.js`)
- **CORS middleware**: Reflects `Origin` for `http://localhost:*`, `http://127.0.0.1:*`, `https://*.pages.dev`, and any entries in `ALLOWED_ORIGINS`. Responds to `OPTIONS` preflight with `204`. Allows `Content-Type` and `X-Demo-Session`.
- **Session scoping**: Reads `X-Demo-Session` (default `"default"`, sanitized to alphanumeric and hyphens) and keys KV as `${session}:ns:${ns}`.
- **Lazy seeding**: Initializes missing KV keys on first read or mutation using `seed.js` factories.
- **Routes** (for `:ns` in `venue`, `catering`, `coord`):
  - `GET /state/:ns` → `200` with namespace JSON.
  - `POST /book/:ns` → Idempotency check (`200` on duplicate `idempotencyKey`), validation (`409` on failure), sequential ID (`VEN-xxx`, `CAT-xxx`, `EVT-xxx`), persists with `status: "CONFIRMED"`, returns `201`.
  - `PATCH /book/:ns/:id` → Merges updates, validates (`ignoreBookingId = id` for `venue`), `404` if missing, `409` on validation failure, returns `200`.
  - `DELETE /book/:ns/:id` → Soft-deletes by setting `status: "CANCELLED"`, returns `200`.
  - `POST /reset` → Resets all three namespaces for the session in parallel (`Promise.all`), returns `200` with `{ reset: true, session }`.

## Next Steps
1. **Step 5:** Create `api/test/validators.test.js` using `node:test` and `node:assert/strict`, then run `npm test` inside `api/`.
