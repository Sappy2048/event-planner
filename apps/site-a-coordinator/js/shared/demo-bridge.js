// Copied from apps/shared/demo-bridge.js by scripts/sync-shared.mjs. Edit that file, not this one.
// Lets the coordinator site call this vendor's actions from a hidden frame. It stands in
// for the official bridge/ that build_network.mjs will generate, and goes when that lands.
export function serveDemoBridge(actions, callerOrigin) {
  addEventListener("message", async (event) => {
    if (event.origin !== callerOrigin || event.source !== parent) return;
    const { type, id, action, args } = event.data ?? {};
    if (type !== "call") return;
    let result;
    try {
      result = Object.hasOwn(actions, action)
        ? await actions[action](args ?? {})
        : { ok: false, reason: `This site has no action called "${action}".` };
    } catch (error) {
      // Something broke part-way, so the caller must not assume it failed or worked.
      result = { ok: false, unknown: true, reason: error.message };
    }
    event.source.postMessage({ type: "result", id, result }, callerOrigin);
  });
  parent.postMessage({ type: "ready" }, callerOrigin);
}
