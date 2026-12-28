# The three sites

| Folder | Site | Local address |
|---|---|---|
| `site-a-coordinator` | Event Coordinator | http://localhost:8001 |
| `site-b-venue` | MetroSpace Venues | http://localhost:8002 |
| `site-c-catering` | Saffron & Spice Catering | http://localhost:8003 |

Run from the repo root (Node 22+, nothing to install):

    node scripts/dev.mjs                  # all three sites, plus api/ on memory storage
    node scripts/dev.mjs --no-api         # sites only, when `wrangler dev` runs the API
    node --test "apps/tests/*.test.mjs"   # the demo scenarios

- `shared/` and `api/src/` are copied into each site's `js/shared/` by
  `scripts/sync-shared.mjs`, because each site is deployed alone. `dev.mjs` and the tests
  run it for you. Edit the originals, never the copies, and run it before you deploy.
- Prices and rules live only in each vendor's `policies.js`.
- The coordinator never writes vendor data. It calls the vendor's own actions, for now
  through `demo-bridge.html`. The official runtime's `bridge/` replaces that.
- The demo clock is fixed in `shared/time.js`, so fees do not depend on today's date.
- Before deploying, replace the `REPLACE-ME` addresses in `shared/config.js`.

Not built yet: the agent networks (`network.hocon`, manifests, `runtime/`), Live AI mode
and the cost meter. `site-a-coordinator/js/runtime-bridge.js` is where they connect.
