import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { syncShared } from "../../scripts/sync-shared.mjs";

await syncShared();
const { createLocalApi } = await import(
  "../../apps/site-a-coordinator/js/shared/local-api.js"
);

async function send(local, method, path, body, headers = {}) {
  const res = await local(
    new Request("http://localhost:8787" + path, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  );
  return { status: res.status, data: await res.json() };
}

describe("API handler (D1 + optimistic concurrency + session checks)", () => {
  it("rejects requests without a valid X-Demo-Session header", async () => {
    const local = createLocalApi();

    const missing = await send(local, "GET", "/state/venue");
    assert.equal(missing.status, 400);
    assert.equal(missing.data.error, "MISSING_SESSION");

    const invalid = await send(local, "GET", "/state/venue", undefined, {
      "X-Demo-Session": "bad session!!",
    });
    assert.equal(invalid.status, 400);
    assert.equal(invalid.data.error, "MISSING_SESSION");

    const tooLong = await send(local, "GET", "/state/venue", undefined, {
      "X-Demo-Session": "a".repeat(65),
    });
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.data.error, "MISSING_SESSION");
  });

  it("isolates sessions and resets only the caller's session", async () => {
    const local = createLocalApi();
    const s1 = { "X-Demo-Session": "judge-1" };
    const s2 = { "X-Demo-Session": "judge-2" };

    const created = await send(
      local,
      "POST",
      "/book/venue",
      {
        eventName: "Judge 1 Event",
        roomId: "terrace-lounge",
        date: "2027-01-25",
        startMin: 600,
        endMin: 720,
        headcount: 20,
        totalInr: 14500,
      },
      s1
    );
    assert.equal(created.status, 201);

    // Judge 2 should not see Judge 1's booking
    const s2State = await send(local, "GET", "/state/venue", undefined, s2);
    assert.equal(s2State.data.bookings.length, 3);

    // Resetting Judge 2 should not wipe Judge 1
    await send(local, "POST", "/reset", {}, s2);
    const s1State = await send(local, "GET", "/state/venue", undefined, s1);
    assert.equal(s1State.data.bookings.length, 4);
  });

  it("keeps both concurrent non-conflicting bookings with distinct IDs", async () => {
    const local = createLocalApi({ delayMs: 15 });
    const headers = { "X-Demo-Session": "race-ok" };
    await send(local, "GET", "/state/venue", undefined, headers);

    const [a, b] = await Promise.all([
      send(
        local,
        "POST",
        "/book/venue",
        {
          eventName: "Booking A",
          roomId: "terrace-lounge",
          date: "2027-01-20",
          startMin: 600,
          endMin: 720,
          headcount: 20,
          totalInr: 14500,
          idempotencyKey: "k-a",
        },
        headers
      ),
      send(
        local,
        "POST",
        "/book/venue",
        {
          eventName: "Booking B",
          roomId: "terrace-lounge",
          date: "2027-01-20",
          startMin: 900,
          endMin: 1020,
          headcount: 25,
          totalInr: 14500,
          idempotencyKey: "k-b",
        },
        headers
      ),
    ]);

    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.notEqual(a.data.record.id, b.data.record.id);

    const final = await send(local, "GET", "/state/venue", undefined, headers);
    assert.equal(final.data.bookings.length, 5);
  });

  it("prevents concurrent double-booking of the same room and slot", async () => {
    const local = createLocalApi({ delayMs: 15 });
    const headers = { "X-Demo-Session": "race-conflict" };
    await send(local, "GET", "/state/venue", undefined, headers);

    const [a, b] = await Promise.all([
      send(
        local,
        "POST",
        "/book/venue",
        {
          eventName: "Slot Hog A",
          roomId: "terrace-lounge",
          date: "2027-01-20",
          startMin: 600,
          endMin: 720,
          headcount: 20,
          totalInr: 14500,
          idempotencyKey: "dup-a",
        },
        headers
      ),
      send(
        local,
        "POST",
        "/book/venue",
        {
          eventName: "Slot Hog B",
          roomId: "terrace-lounge",
          date: "2027-01-20",
          startMin: 600,
          endMin: 720,
          headcount: 20,
          totalInr: 14500,
          idempotencyKey: "dup-b",
        },
        headers
      ),
    ]);

    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [201, 409]);

    const final = await send(local, "GET", "/state/venue", undefined, headers);
    assert.equal(final.data.bookings.length, 4);
  });
});
