-- Initial D1 schema for namespaced session state with optimistic concurrency.
-- Each (session, ns) row stores the namespace JSON document and a monotonically
-- increasing version number checked on every update to prevent lost writes.
CREATE TABLE IF NOT EXISTS namespaces (
  session TEXT NOT NULL,
  ns TEXT NOT NULL,
  data TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (session, ns)
);
