// Copied from apps/shared/local-api.js by scripts/sync-shared.mjs. Edit that file, not this one.
// The real API code (api/src/index.js), run on an in-memory D1 adapter instead of
// Cloudflare D1. The local dev server and ?mock=1 both use it, so there is no second
// version of the rules or optimistic concurrency checks.
import worker from "./worker.js";

function makeInMemoryD1(delayMs = 0) {
  const rows = new Map();
  const keyOf = (session, ns) => `${session}\0${ns}`;
  const pause = () => (delayMs > 0 ? new Promise((r) => setTimeout(r, delayMs)) : Promise.resolve());

  function execRun(sql, params) {
    if (sql.startsWith("INSERT OR IGNORE INTO namespaces")) {
      const [session, ns, data] = params;
      const key = keyOf(session, ns);
      if (!rows.has(key)) {
        rows.set(key, { data, version: 1 });
        return { meta: { changes: 1 } };
      }
      return { meta: { changes: 0 } };
    }

    if (sql.startsWith("UPDATE namespaces SET data = ?, version = version + 1")) {
      const [data, session, ns, expectedVersion] = params;
      const key = keyOf(session, ns);
      const current = rows.get(key);
      if (!current || current.version !== expectedVersion) {
        return { meta: { changes: 0 } };
      }
      rows.set(key, { data, version: current.version + 1 });
      return { meta: { changes: 1 } };
    }

    if (sql.includes("ON CONFLICT(session, ns) DO UPDATE")) {
      const [session, ns, data] = params;
      const key = keyOf(session, ns);
      const current = rows.get(key);
      rows.set(key, { data, version: current ? current.version + 1 : 1 });
      return { meta: { changes: 1 } };
    }

    throw new Error(`Unsupported SQL in local D1 adapter: ${sql}`);
  }

  function prepare(sql) {
    let params = [];
    const stmt = {
      bind(...values) {
        params = values;
        return stmt;
      },
      async first() {
        await pause();
        if (sql.startsWith("SELECT data, version FROM namespaces")) {
          const [session, ns] = params;
          const row = rows.get(keyOf(session, ns));
          return row ? { data: row.data, version: row.version } : null;
        }
        throw new Error(`Unsupported SQL in local D1 adapter: ${sql}`);
      },
      async run() {
        await pause();
        return execRun(sql, params);
      },
      _execSync() {
        return execRun(sql, params);
      },
    };
    return stmt;
  }

  return {
    prepare,
    async batch(stmts) {
      await pause();
      return stmts.map((s) => s._execSync());
    },
  };
}

export function createLocalApi({ delayMs = 0 } = {}) {
  const env = { DB: makeInMemoryD1(delayMs) };
  return (request) => worker.fetch(request, env);
}
