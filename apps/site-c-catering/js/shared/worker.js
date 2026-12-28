// Copied from api/src/index.js by scripts/sync-shared.mjs. Edit that file, not this one.
import {
  createVenueSeed,
  createCateringSeed,
  createCoordSeed,
} from "./seed.js";
import {
  validateVenueBooking,
  validateCateringOrder,
} from "./validators.js";

/**
 * Add any extra allowed browser origins (e.g. custom domains) here.
 * Localhost, 127.0.0.1, and *.pages.dev are allowed automatically.
 */
const ALLOWED_ORIGINS = [];

const NAMESPACES = {
  venue: {
    collection: "bookings",
    prefix: "VEN",
    seed: createVenueSeed,
    validate: (state, draft, ignoreId = null) =>
      validateVenueBooking(state, draft, ignoreId),
  },
  catering: {
    collection: "orders",
    prefix: "CAT",
    seed: createCateringSeed,
    validate: (state, draft) => validateCateringOrder(state, draft),
  },
  coord: {
    collection: "events",
    prefix: "EVT",
    seed: createCoordSeed,
    validate: null,
  },
};

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  if (/^https:\/\/[a-zA-Z0-9-]+\.pages\.dev$/.test(origin)) return true;
  return false;
}

function getCorsHeaders(request) {
  const origin = request.headers.get("Origin");
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Demo-Session",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };

  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function jsonResponse(request, data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...getCorsHeaders(request),
    },
  });
}

function getSessionId(request) {
  const raw = request.headers.get("X-Demo-Session");
  if (!raw) return "default";
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9-]/g, "");
  return cleaned || "default";
}

function kvKey(session, ns) {
  return `${session}:ns:${ns}`;
}

async function loadState(kv, session, ns) {
  const key = kvKey(session, ns);
  const existing = await kv.get(key, "json");
  if (existing !== null) {
    return existing;
  }

  // Lazy seed: initialize on first read or mutation.
  const fresh = NAMESPACES[ns].seed();
  await kv.put(key, JSON.stringify(fresh));
  return fresh;
}

async function saveState(kv, session, ns, state) {
  await kv.put(kvKey(session, ns), JSON.stringify(state));
}

function nextId(prefix, records) {
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  let maxNum = 100;
  for (const r of records) {
    const match = typeof r.id === "string" ? r.id.match(pattern) : null;
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${maxNum + 1}`;
}

async function readJsonBody(request) {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return { ok: false, error: "INVALID_JSON", message: "Request body must be valid JSON." };
  }
}

export default {
  async fetch(request, env) {
    // Handle CORS preflight requests.
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: getCorsHeaders(request),
      });
    }

    const url = new URL(request.url);
    const segments = url.pathname.split("/").filter(Boolean);
    const method = request.method.toUpperCase();
    const session = getSessionId(request);
    const kv = env.BOOKINGS_KV;

    // POST /reset -> overwrite all 3 namespaces for the current session in parallel
    if (method === "POST" && segments.length === 1 && segments[0] === "reset") {
      await Promise.all(
        Object.entries(NAMESPACES).map(([ns, cfg]) =>
          saveState(kv, session, ns, cfg.seed())
        )
      );
      return jsonResponse(request, { reset: true, session }, 200);
    }

    // GET /state/:ns
    if (method === "GET" && segments.length === 2 && segments[0] === "state") {
      const ns = segments[1];
      if (!NAMESPACES[ns]) {
        return jsonResponse(request, { error: "UNKNOWN_NAMESPACE", message: `Unknown namespace "${ns}".` }, 404);
      }
      const state = await loadState(kv, session, ns);
      return jsonResponse(request, state, 200);
    }

    // POST /book/:ns
    if (method === "POST" && segments.length === 2 && segments[0] === "book") {
      const ns = segments[1];
      const cfg = NAMESPACES[ns];
      if (!cfg) {
        return jsonResponse(request, { error: "UNKNOWN_NAMESPACE", message: `Unknown namespace "${ns}".` }, 404);
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok) {
        return jsonResponse(request, { error: parsed.error, message: parsed.message }, 400);
      }

      const payload = parsed.data;
      const state = await loadState(kv, session, ns);
      const records = state[cfg.collection];

      // Idempotency check: return existing record without creating a duplicate.
      if (payload.idempotencyKey) {
        const existing = records.find(
          (r) => r.idempotencyKey === payload.idempotencyKey
        );
        if (existing) {
          return jsonResponse(request, { record: existing, state }, 200);
        }
      }

      if (cfg.validate) {
        const result = cfg.validate(state, payload);
        if (!result.ok) {
          return jsonResponse(request, result, 409);
        }
      }

      const record = {
        ...payload,
        id: nextId(cfg.prefix, records),
        status: "CONFIRMED",
      };

      records.push(record);
      await saveState(kv, session, ns, state);
      return jsonResponse(request, { record, state }, 201);
    }

    // PATCH /book/:ns/:id
    if (method === "PATCH" && segments.length === 3 && segments[0] === "book") {
      const [, ns, id] = segments;
      const cfg = NAMESPACES[ns];
      if (!cfg) {
        return jsonResponse(request, { error: "UNKNOWN_NAMESPACE", message: `Unknown namespace "${ns}".` }, 404);
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok) {
        return jsonResponse(request, { error: parsed.error, message: parsed.message }, 400);
      }

      const state = await loadState(kv, session, ns);
      const records = state[cfg.collection];
      const idx = records.findIndex((r) => r.id === id);
      if (idx === -1) {
        return jsonResponse(request, { error: "NOT_FOUND", message: `Record "${id}" not found in "${ns}".` }, 404);
      }

      const merged = { ...records[idx], ...parsed.data, id };

      if (cfg.validate) {
        const result = cfg.validate(state, merged, id);
        if (!result.ok) {
          return jsonResponse(request, result, 409);
        }
      }

      records[idx] = merged;
      await saveState(kv, session, ns, state);
      return jsonResponse(request, { record: merged, state }, 200);
    }

    // DELETE /book/:ns/:id (soft-delete)
    if (method === "DELETE" && segments.length === 3 && segments[0] === "book") {
      const [, ns, id] = segments;
      const cfg = NAMESPACES[ns];
      if (!cfg) {
        return jsonResponse(request, { error: "UNKNOWN_NAMESPACE", message: `Unknown namespace "${ns}".` }, 404);
      }

      const state = await loadState(kv, session, ns);
      const records = state[cfg.collection];
      const idx = records.findIndex((r) => r.id === id);
      if (idx === -1) {
        return jsonResponse(request, { error: "NOT_FOUND", message: `Record "${id}" not found in "${ns}".` }, 404);
      }

      records[idx] = { ...records[idx], status: "CANCELLED" };
      await saveState(kv, session, ns, state);
      return jsonResponse(request, { record: records[idx], state }, 200);
    }

    return jsonResponse(request, { error: "NOT_FOUND", message: `No route for ${method} ${url.pathname}.` }, 404);
  },
};
