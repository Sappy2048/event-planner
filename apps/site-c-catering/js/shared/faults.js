// Copied from apps/shared/faults.js by scripts/sync-shared.mjs. Edit that file, not this one.
// Deliberate faults, for demonstrating the circuit breaker. Set them in the page's panel
// or with ?stall_ms=10000&verbose_policy_dump=1&strict_impossible_rule=1.
const KEY = "event-planner-faults";
export const NO_FAULTS = { verbose_policy_dump: false, stall_ms: 0, strict_impossible_rule: false };

export function readFaults() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch {}
  const faults = { ...NO_FAULTS, ...saved };
  const params = new URLSearchParams(location.search);
  if (params.has("stall_ms")) faults.stall_ms = Math.min(60000, Math.max(0, Number(params.get("stall_ms")) || 0));
  for (const name of ["verbose_policy_dump", "strict_impossible_rule"]) {
    if (params.has(name)) faults[name] = params.get(name) === "1";
  }
  return faults;
}
export function saveFaults(faults) {
  try { localStorage.setItem(KEY, JSON.stringify(faults)); } catch {}
}

/** Wrap a vendor's read actions so the chosen faults apply. Writes are never touched. */
export function withFaults(reads, getFaults, policyText) {
  return Object.fromEntries(Object.entries(reads).map(([name, run]) => [name, async (args) => {
    const faults = getFaults();
    if (faults.stall_ms) await new Promise((done) => setTimeout(done, faults.stall_ms));
    if (faults.strict_impossible_rule && /^(check|quote_event)/.test(name)) {
      return { ok: false, reason: "Fault test: events must start after 6:00 PM and also finish before 5:00 PM." };
    }
    const result = await run(args);
    if (faults.verbose_policy_dump) result.policyText = Array(60).fill(policyText).join("\n");
    return result;
  }]));
}
