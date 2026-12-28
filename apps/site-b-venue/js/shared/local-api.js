// Copied from apps/shared/local-api.js by scripts/sync-shared.mjs. Edit that file, not this one.
// The real API code (api/src/index.js), run on memory instead of Cloudflare KV. The local
// dev server and ?mock=1 both use it, so there is no second version of the rules.
import worker from "./worker.js";

export function createLocalApi() {
  const data = new Map();
  const env = {
    BOOKINGS_KV: {
      get: async (key) => (data.has(key) ? JSON.parse(data.get(key)) : null),
      put: async (key, value) => void data.set(key, value),
    },
  };
  return (request) => worker.fetch(request, env);
}
