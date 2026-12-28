// Copied from apps/shared/state-api.js by scripts/sync-shared.mjs. Edit that file, not this one.
// The five calls every site makes to the shared state API.
import { createLocalApi } from "./local-api.js";

/** The API answered and said no. Nothing was changed. */
export class ApiRefusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function createStateApi({ ns, session, baseUrl, useMock = false, local = createLocalApi() }) {
  async function send(method, path, body) {
    const request = new Request((useMock ? "http://local" : baseUrl) + path, {
      method,
      headers: { "Content-Type": "application/json", "X-Demo-Session": session },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    const res = await (useMock ? local(request) : fetch(request));
    const { status } = res;
    const data = await res.json();
    if (status >= 400 && status < 500) throw new ApiRefusal(data.error, data.message);
    if (status >= 500) throw new Error(`The booking server failed (${status}).`);
    return data;
  }
  const at = (id) => `/book/${ns}/${encodeURIComponent(id)}`;
  return {
    getState: () => send("GET", `/state/${ns}`),
    createRecord: (record) => send("POST", `/book/${ns}`, record),
    updateRecord: (id, patch) => send("PATCH", at(id), patch),
    cancelRecord: (id) => send("DELETE", at(id)),
    resetDemo: () => send("POST", "/reset", {}),
  };
}
