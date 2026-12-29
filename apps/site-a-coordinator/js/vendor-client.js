// Calls actions on the vendors' own sites, through a hidden frame on each vendor's origin.
// The official runtime's bridge replaces this file once the agent networks are built.
import { ORIGINS, siteUrl } from "./shared/config.js";

const READ_TIMEOUT = 8000;
const WRITE_TIMEOUT = 20000;
const NAMES = { venue: "MetroSpace Venues", catering: "Saffron & Spice Catering" };
const isRead = (action) => /^(check|quote|get)_/.test(action);

export function createVendorClient(session) {
  const links = {};

  function connect(vendor) {
    links[vendor]?.frame.remove();
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = `${NAMES[vendor]} connection`;
    frame.src = siteUrl(vendor, session, "/demo-bridge.html");
    const link = { frame, waiting: new Map() };
    link.ready = new Promise((resolve) => (link.markReady = resolve));
    links[vendor] = link;
    document.body.append(frame);
  }

  addEventListener("message", (event) => {
    const vendor = Object.keys(links).find((v) => event.origin === ORIGINS[v] && event.source === links[v].frame.contentWindow);
    if (!vendor) return;
    const { type, id, result } = event.data ?? {};
    if (type === "ready") links[vendor].markReady();
    if (type === "result") links[vendor].waiting.get(id)?.(result);
  });

  const reconnect = () => ["venue", "catering"].forEach(connect);
  reconnect();

  async function call(vendor, action, args, signal) {
    const link = links[vendor];
    const id = crypto.randomUUID();
    const seconds = (isRead(action) ? READ_TIMEOUT : WRITE_TIMEOUT) / 1000;
    let timer, stop, sent = false;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          // A write that was sent but not answered may still have happened.
          if (sent && !isRead(action)) resolve({ ok: false, unknown: true, reason: `${NAMES[vendor]} did not confirm within ${seconds} seconds.` });
          else reject(new Error(`${NAMES[vendor]} did not answer within ${seconds} seconds. Its site may be down or slow.`));
        }, seconds * 1000);
        stop = () => reject(new DOMException("Stopped", "AbortError"));
        if (signal?.aborted) return stop();
        signal?.addEventListener("abort", stop);
        link.waiting.set(id, resolve);
        link.ready.then(() => {
          if (!link.waiting.has(id)) return;
          sent = true;
          link.frame.contentWindow.postMessage({ type: "call", id, action, args }, ORIGINS[vendor]);
        });
      });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      link.waiting.delete(id);
    }
  }

  /** Ask a site to introduce itself, and time the answer. Never throws. */
  async function introduce(vendor) {
    const began = performance.now();
    try {
      const info = await call(vendor, "get_site_info", {});
      return info.ok ? { ...info, up: true, ms: Math.round(performance.now() - began) } : { up: false, reason: info.reason };
    } catch (error) {
      return { up: false, reason: error.message };
    }
  }

  return { call, reconnect, connect, introduce, vendors: Object.keys(NAMES) };
}
