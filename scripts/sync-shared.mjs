// Each site is deployed from its own folder, so each needs its own copy of the shared
// files. Edit apps/shared/ or api/src/, then run: node scripts/sync-shared.mjs
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITES = ["site-a-coordinator", "site-b-venue", "site-c-catering"];

export async function syncShared() {
  const shared = path.join(root, "apps/shared");
  const sources = (await readdir(shared)).filter((f) => /\.(js|css)$/.test(f)).map((f) => path.join(shared, f));
  for (const file of ["seed.js", "validators.js", "index.js"]) sources.push(path.join(root, "api/src", file));
  for (const site of SITES) {
    const out = path.join(root, "apps", site, "js/shared");
    await mkdir(out, { recursive: true });
    for (const source of sources) {
      const from = path.relative(root, source).replaceAll("\\", "/");
      const text = (await readFile(source, "utf8")).replaceAll("\r\n", "\n");
      const target = path.join(out, from === "api/src/index.js" ? "worker.js" : path.basename(source));
      const note = `Copied from ${from} by scripts/sync-shared.mjs. Edit that file, not this one.`;
      const next = `${source.endsWith(".css") ? `/* ${note} */` : `// ${note}`}\n${text}`;
      if ((await readFile(target, "utf8").catch(() => "")) !== next) await writeFile(target, next);
    }
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await syncShared();
