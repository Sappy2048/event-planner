// Run the three sites on their own origins, plus the booking API.
//   node scripts/dev.mjs            sites on 8001-8003, api/src on 8787 with memory storage
//   node scripts/dev.mjs --no-api   sites only, when `wrangler dev` runs the API
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { syncShared } from "./sync-shared.mjs";

await syncShared();
const { createLocalApi } = await import("../apps/site-b-venue/js/shared/local-api.js");
const apps = fileURLToPath(new URL("../apps/", import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const CORS = { "Access-Control-Allow-Origin": "*" };

function serveSite(name, port) {
  const root = path.join(apps, name);
  createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const file = path.join(root, pathname.endsWith("/") ? pathname + "index.html" : pathname);
      if (!file.startsWith(root + path.sep)) throw new Error("outside the site");
      const body = await readFile(file);
      const type = TYPES[path.extname(file)] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store", ...CORS }).end(body);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
    }
  }).listen(port, "localhost", () => console.log(`${name.padEnd(20)} http://localhost:${port}`));
}

function serveApi(port) {
  const api = createLocalApi();
  createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const answer = await api(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: req.headers, body }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(await answer.text());
  }).listen(port, "localhost", () => console.log(`${"api (in memory)".padEnd(20)} http://localhost:${port}`));
}

serveSite("site-a-coordinator", 8001);
serveSite("site-b-venue", 8002);
serveSite("site-c-catering", 8003);
if (!process.argv.includes("--no-api")) serveApi(8787);
