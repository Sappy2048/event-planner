// Copied from apps/shared/config.js by scripts/sync-shared.mjs. Edit that file, not this one.
// Where each site and the API live. Replace the REPLACE-ME values before deploying.
const PROD = {
  coord: "https://coord-REPLACE-ME.pages.dev",
  venue: "https://venue-REPLACE-ME.pages.dev",
  catering: "https://catering-REPLACE-ME.pages.dev",
  api: "https://event-planner-api.REPLACE-ME.workers.dev",
};

const host = location.hostname;
const isLocal = host === "localhost" || host === "127.0.0.1";

export const ORIGINS = isLocal
  ? {
      coord: `http://${host}:8001`,
      venue: `http://${host}:8002`,
      catering: `http://${host}:8003`,
      api: `http://${host}:8787`,
    }
  : PROD;

const params = new URLSearchParams(location.search);

// true: this page keeps its own data in memory and calls no API. Turn it on for one
// visit with ?mock=1. Bookings then do not reach the other sites' own pages.
export const USE_MOCK = params.get("mock") === "1";

/** One private set of bookings per visitor, so two judges never share a calendar. */
export function getSession() {
  const fromUrl = params.get("session");
  if (fromUrl && /^[a-zA-Z0-9-]{1,64}$/.test(fromUrl)) return fromUrl;
  const KEY = "event-planner-session";
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved;
    const made = crypto.randomUUID();
    localStorage.setItem(KEY, made);
    return made;
  } catch {
    return crypto.randomUUID();
  }
}

/** Address of a site, carrying this visitor's session. */
export function siteUrl(site, session, path = "/") {
  const url = new URL(path, ORIGINS[site]);
  url.searchParams.set("session", session);
  if (USE_MOCK) url.searchParams.set("mock", "1");
  return url.href;
}
