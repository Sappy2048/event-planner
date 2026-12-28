// Carries out an approved plan across the vendors and keeps them in step. If one vendor
// refuses, changes already made at the others are undone. No page code in here.

const WRITE = {
  venue: { create: "create_booking", change: "reschedule_booking", cancel: "cancel_booking", record: "booking" },
  catering: { create: "create_order", change: "reschedule_order", cancel: "cancel_order", record: "order" },
};
const NAMES = { venue: "MetroSpace Venues", catering: "Saffron & Spice Catering", coord: "Your event list" };

/** Run writes in order. Each is { vendor, id, run }, where run returns a result object. */
async function inStep(writes, { ask, onStep }) {
  const done = [];
  for (const write of writes) {
    const step = onStep(write.vendor, write.label);
    let result;
    try {
      result = await write.run();
    } catch (error) {
      result = { ok: false, unknown: true, reason: error.message };
    }
    if (result.ok) {
      done.push({ ...write, result });
      step?.("Done");
      continue;
    }
    step?.(result.unknown ? "No clear answer" : "Refused");
    const vendor = NAMES[write.vendor];
    // Never retry or undo on a guess: the write may have gone through.
    if (result.unknown) {
      return { ok: false, text: `${vendor} did not confirm the change, so it may or may not have gone through (${result.reason}) Check each vendor's site before you try again.` };
    }
    const stuck = [];
    for (const earlier of done.reverse()) {
      const back = await ask(earlier.vendor, "undo_change", { id: earlier.result[WRITE[earlier.vendor].record].id }).catch(() => ({ ok: false }));
      if (!back.ok) stuck.push(NAMES[earlier.vendor]);
    }
    if (stuck.length) return { ok: false, text: `${vendor} refused: ${result.reason} The change at ${stuck.join(" and ")} could not be undone, so check that site.` };
    return { ok: false, text: `${vendor} refused: ${result.reason} Nothing has been changed.` };
  }
  return { ok: true, done };
}

export async function commitPlan({ request, option, eventName, key }, { ask, coordApi, onStep }) {
  const { event } = request;
  const parts = [["venue", option.room, event?.venueBookingId], ["catering", option.menu, event?.cateringOrderId]].filter(([, part]) => part);
  const ids = {};
  const writes = parts.map(([vendor, part, id]) => ({
    vendor,
    label: id ? `Updating ${id}` : `Booking ${part.name}`,
    async run() {
      const args = { ...part.args, expectedTotalInr: part.quote.totalInr };
      const result = id
        ? await ask(vendor, WRITE[vendor].change, { ...args, id })
        : await ask(vendor, WRITE[vendor].create, { ...args, eventName, idempotencyKey: `${key}-${vendor}` });
      if (result.ok) ids[vendor] = result[WRITE[vendor].record].id;
      return result;
    },
  }));
  let saved;
  writes.push({
    vendor: "coord",
    label: "Saving the event",
    async run() {
      const { date, startMin, endMin, headcount } = request;
      const record = { eventName, date, startMin, endMin, headcount, totalInr: option.totalInr, venueBookingId: ids.venue ?? null, cateringOrderId: ids.catering ?? null };
      saved = (event ? await coordApi.updateRecord(event.id, record) : await coordApi.createRecord({ ...record, idempotencyKey: `${key}-coord` })).record;
      return { ok: true };
    },
  });
  const result = await inStep(writes, { ask, onStep });
  return result.ok ? { ok: true, event: saved } : result;
}

export async function quoteCancellation(event, { ask }) {
  const lines = [];
  for (const [vendor, id] of [["venue", event.venueBookingId], ["catering", event.cateringOrderId]]) {
    if (!id) continue;
    const quote = await ask(vendor, "quote_cancellation", { id });
    if (!quote.ok) throw new Error(quote.reason);
    lines.push({ vendor, id, ...quote });
  }
  return lines;
}

export async function commitCancellation(event, lines, { ask, coordApi, onStep }) {
  const writes = lines.map(({ vendor, id }) => ({ vendor, label: `Cancelling ${id}`, run: () => ask(vendor, WRITE[vendor].cancel, { id }) }));
  let saved;
  writes.push({
    vendor: "coord",
    label: "Updating the event",
    async run() {
      saved = (await coordApi.cancelRecord(event.id)).record;
      return { ok: true };
    },
  });
  const result = await inStep(writes, { ask, onStep });
  return result.ok ? { ok: true, event: saved } : result;
}
