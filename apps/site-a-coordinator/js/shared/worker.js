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
const SESSION_PATTERN = /^[a-zA-Z0-9-]{1,64}$/;
const MAX_CAS_RETRIES = 5;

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
  if (raw === null) return null;
  const trimmed = raw.trim();
  return SESSION_PATTERN.test(trimmed) ? trimmed : null;
}

/**
 * Load a session's namespace from D1, lazily seeding it if missing.
 * Uses INSERT OR IGNORE + re-SELECT so concurrent first reads share one row.
 */
async function loadState(db, session, ns) {
  const selectSql =
    "SELECT data, version FROM namespaces WHERE session = ? AND ns = ?";
  let row = await db.prepare(selectSql).bind(session, ns).first();

  if (!row) {
    const fresh = JSON.stringify(NAMESPACES[ns].seed());
    await db
      .prepare(
        "INSERT OR IGNORE INTO namespaces (session, ns, data, version) VALUES (?, ?, ?, 1)"
      )
      .bind(session, ns, fresh)
      .run();
    row = await db.prepare(selectSql).bind(session, ns).first();
  }

  return { state: JSON.parse(row.data), version: row.version };
}

/**
 * Execute a read-modify-write cycle on a namespace using optimistic concurrency
 * (compare-and-swap on `version`). If another request updated the row between
 * read and write, re-read the latest state and retry.
 */
async function mutateNamespace(db, session, ns, request, transform) {
  for (let attempt = 0; attempt < MAX_CAS_RETRIES; attempt++) {
    const { state, version } = await loadState(db, session, ns);
    const outcome = transform(state);

    if (!outcome.write) {
      return jsonResponse(request, outcome.body, outcome.status);
    }

    const result = await db
      .prepare(
        "UPDATE namespaces SET data = ?, version = version + 1 WHERE session = ? AND ns = ? AND version = ?"
      )
      .bind(JSON.stringify(outcome.state), session, ns, version)
      .run();

    if (result.meta?.changes === 1) {
      return jsonResponse(request, outcome.body, outcome.status);
    }
  }

  return jsonResponse(
    request,
    {
      error: "CONCURRENT_MODIFICATION",
      message: "Another update changed this schedule at the same time. Please try again.",
    },
    409
  );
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
    const data = await request.json();
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      return {
        ok: false,
        error: "INVALID_JSON",
        message: "Request body must be a JSON object.",
      };
    }
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      error: "INVALID_JSON",
      message: "Request body must be valid JSON.",
    };
  }
}

export default {
  async fetch(request, env) {
    // Handle CORS preflight requests before requiring custom headers.
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: getCorsHeaders(request),
      });
    }

    const session = getSessionId(request);
    if (!session) {
      return jsonResponse(
        request,
        {
          error: "MISSING_SESSION",
          message:
            "A valid X-Demo-Session header (1–64 letters, digits, or hyphens) is required.",
        },
        400
      );
    }

    const url = new URL(request.url);
    const segments = url.pathname.split("/").filter(Boolean);
    const method = request.method.toUpperCase();
    const db = env.DB;

    // POST /reset -> overwrite all 3 namespaces atomically for this session
    if (method === "POST" && segments.length === 1 && segments[0] === "reset") {
      const stmts = Object.entries(NAMESPACES).map(([ns, cfg]) =>
        db
          .prepare(
            "INSERT INTO namespaces (session, ns, data, version) VALUES (?, ?, ?, 1) ON CONFLICT(session, ns) DO UPDATE SET data = excluded.data, version = version + 1"
          )
          .bind(session, ns, JSON.stringify(cfg.seed()))
      );
      await db.batch(stmts);
      return jsonResponse(request, { reset: true, session }, 200);
    }

    // GET /state/:ns
    if (method === "GET" && segments.length === 2 && segments[0] === "state") {
      const ns = segments[1];
      if (!NAMESPACES[ns]) {
        return jsonResponse(
          request,
          { error: "UNKNOWN_NAMESPACE", message: `Unknown namespace "${ns}".` },
          404
        );
      }
      const { state } = await loadState(db, session, ns);
      return jsonResponse(request, state, 200);
    }

    // POST /book/:ns
    if (method === "POST" && segments.length === 2 && segments[0] === "book") {
      const ns = segments[1];
      const cfg = NAMESPACES[ns];
      if (!cfg) {
        return jsonResponse(
          request,
          { error: "UNKNOWN_NAMESPACE", message: `Unknown namespace "${ns}".` },
          404
        );
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok) {
        return jsonResponse(
          request,
          { error: parsed.error, message: parsed.message },
          400
        );
      }

      const payload = parsed.data;
      return mutateNamespace(db, session, ns, request, (state) => {
        const records = state[cfg.collection];

        // Idempotency check: return existing record without creating a duplicate.
        if (payload.idempotencyKey) {
          const existing = records.find(
            (r) => r.idempotencyKey === payload.idempotencyKey
          );
          if (existing) {
            return { write: false, status: 200, body: { record: existing, state } };
          }
        }

        if (cfg.validate) {
          const result = cfg.validate(state, payload);
          if (!result.ok) {
            return { write: false, status: 409, body: result };
          }
        }

        const record = {
          ...payload,
          id: nextId(cfg.prefix, records),
          status: "CONFIRMED",
        };
        records.push(record);

        return {
          write: true,
          state,
          status: 201,
          body: { record, state },
        };
      });
    }

    // PATCH /book/:ns/:id
    if (method === "PATCH" && segments.length === 3 && segments[0] === "book") {
      const [, ns, id] = segments;
      const cfg = NAMESPACES[ns];
      if (!cfg) {
        return jsonResponse(
          request,
          { error: "UNKNOWN_NAMESPACE", message: `Unknown namespace "${ns}".` },
          404
        );
      }

      const parsed = await readJsonBody(request);
      if (!parsed.ok) {
        return jsonResponse(
          request,
          { error: parsed.error, message: parsed.message },
          400
        );
      }

      return mutateNamespace(db, session, ns, request, (state) => {
        const records = state[cfg.collection];
        const idx = records.findIndex((r) => r.id === id);
        if (idx === -1) {
          return {
            write: false,
            status: 404,
            body: {
              error: "NOT_FOUND",
              message: `Record "${id}" not found in "${ns}".`,
            },
          };
        }

        const merged = { ...records[idx], ...parsed.data, id };
        if (cfg.validate) {
          const result = cfg.validate(state, merged, id);
          if (!result.ok) {
            return { write: false, status: 409, body: result };
          }
        }

        records[idx] = merged;
        return {
          write: true,
          state,
          status: 200,
          body: { record: merged, state },
        };
      });
    }

    // DELETE /book/:ns/:id (soft-delete)
    if (method === "DELETE" && segments.length === 3 && segments[0] === "book") {
      const [, ns, id] = segments;
      const cfg = NAMESPACES[ns];
      if (!cfg) {
        return jsonResponse(
          request,
          { error: "UNKNOWN_NAMESPACE", message: `Unknown namespace "${ns}".` },
          404
        );
      }

      return mutateNamespace(db, session, ns, request, (state) => {
        const records = state[cfg.collection];
        const idx = records.findIndex((r) => r.id === id);
        if (idx === -1) {
          return {
            write: false,
            status: 404,
            body: {
              error: "NOT_FOUND",
              message: `Record "${id}" not found in "${ns}".`,
            },
          };
        }

        records[idx] = { ...records[idx], status: "CANCELLED" };
        return {
          write: true,
          state,
          status: 200,
          body: { record: records[idx], state },
        };
      });
    }

    return jsonResponse(
      request,
      {
        error: "NOT_FOUND",
        message: `No route for ${method} ${url.pathname}.`,
      },
      404
    );
  },
};
