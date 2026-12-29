// The whole flow without a browser: real vendor actions, real API code, memory storage.
import test from "node:test";
import assert from "node:assert/strict";
import { syncShared } from "../../scripts/sync-shared.mjs";

await syncShared();
const { createStateApi } = await import("../site-a-coordinator/js/shared/state-api.js");
const { createLocalApi } = await import("../site-a-coordinator/js/shared/local-api.js");
const { createVenueActions } = await import("../site-b-venue/js/site-actions.js");
const { createCateringActions } = await import("../site-c-catering/js/site-actions.js");
const { readPrompt, PRESETS } = await import("../site-a-coordinator/js/demo-router.js");
const { makePlan } = await import("../site-a-coordinator/js/planner.js");
const { commitPlan, quoteCancellation, commitCancellation } = await import("../site-a-coordinator/js/bookings.js");

function world() {
  const local = createLocalApi();
  const api = (ns) => createStateApi({ ns, session: "test", useMock: true, local });
  const sites = { venue: createVenueActions({ api: api("venue") }), catering: createCateringActions({ api: api("catering") }) };
  const onStep = () => () => {};
  const w = {
    api, sites, onStep, coordApi: api("coord"),
    ask: (vendor, action, args) => sites[vendor][action](args),
    event: async (id = "EVT-101") => (await api("coord").getState()).events.find((e) => e.id === id),
    async plan(text, event = null) {
      const { request, missing } = readPrompt(text, event);
      assert.ok(request, missing);
      if (event) request.current = { booking: (await sites.venue.get_booking({ id: event.venueBookingId })).booking, order: (await sites.catering.get_order({ id: event.cateringOrderId })).order };
      return makePlan(request, w);
    },
    commit: (plan, i = 0) => commitPlan({ request: plan.request, option: plan.options[i], eventName: plan.request.eventName, key: "k" }, w),
  };
  return w;
}
const preset = (id) => PRESETS.find((p) => p.id === id).text;
const shape = (o) => [o.room?.id, o.menu?.id, o.menu?.args.plates, o.totalInr];

test("scenario 1: new Friday meetup", async () => {
  const w = world();
  const plan = await w.plan(preset("friday"));
  assert.deepEqual(shape(plan.options[0]), ["main-hall-b", "working-buffet", 60, 46500]);
  assert.deepEqual(plan.options.slice(1).map(shape), [["main-hall-b", "working-buffet", 65, 42900], ["terrace-lounge", "working-buffet", 60, 43000]]);
  assert.match(plan.options[0].room.quote.notes.join(), /until 4:30 PM.*clears at 5:30 PM/);
  const { event } = await w.commit(plan);
  assert.deepEqual([event.id, event.venueBookingId, event.cateringOrderId, event.totalInr, event.eventName], ["EVT-102", "VEN-104", "CAT-102", 46500, "Tech Meetup"]);
});

test("scenario 2: move to Sunday with 70 guests", async () => {
  const w = world();
  const plan = await w.plan(preset("sunday"), await w.event());
  assert.deepEqual(shape(plan.options[0]), ["main-hall-b", "working-buffet", 70, 44700]);
  assert.deepEqual(shape(plan.options[1]), ["terrace-lounge", "working-buffet", 70, 43750]);
  await w.commit(plan);
  const [booking] = (await w.api("venue").getState()).bookings;
  const [order] = (await w.api("catering").getState()).orders;
  assert.deepEqual([booking.roomId, booking.date, booking.totalInr], ["main-hall-b", "2027-01-17", 19500]);
  assert.deepEqual([order.plates, order.date, order.deliveryMin, order.totalInr], [70, "2027-01-17", 810, 25200]);
  assert.equal((await w.event()).totalInr, 44700);
});

test("scenario 3: tight budget trades room and menu", async () => {
  const w = world();
  const plan = await w.plan(preset("tight"), await w.event());
  assert.deepEqual(shape(plan.options[0]), ["terrace-lounge", "snack-box", 70, 39550]);
});

test("scenario 4: impossible request explains itself, and every offer works", async () => {
  const w = world();
  const plan = await w.plan(preset("impossible"));
  assert.equal(plan.kind, "conflict");
  const why = plan.blockers.map((b) => b.text).join(" ");
  assert.match(why, /12:30 PM/);
  assert.match(why, /₹45,000/);
  assert.ok(plan.offers.length >= 2);
  for (const offer of plan.offers) assert.equal((await makePlan(offer.request, w)).kind, "plan", offer.label);
  assert.equal((await w.api("venue").getState()).bookings.length, 3);
});

test("a caterer refusal puts the hall back", async () => {
  const w = world();
  const before = JSON.stringify([await w.api("venue").getState(), await w.event()]);
  const plan = await w.plan(preset("sunday"), await w.event());
  w.sites.catering.reschedule_order = async () => ({ ok: false, reason: "Kitchen is full." });
  const result = await w.commit(plan);
  assert.equal(result.ok, false);
  assert.match(result.text, /Kitchen is full. Nothing has been changed/);
  assert.equal(JSON.stringify([await w.api("venue").getState(), await w.event()]), before);
});

test("an unclear answer is reported, not retried or undone", async () => {
  const w = world();
  const plan = await w.plan(preset("friday"));
  let calls = 0;
  w.sites.catering.create_order = async () => { calls++; throw new Error("connection lost"); };
  const result = await w.commit(plan);
  assert.match(result.text, /may or may not/);
  assert.equal(calls, 1);
  assert.equal((await w.api("venue").getState()).bookings.at(-1).status, "CONFIRMED");
});

test("a price that changed after approval is refused", async () => {
  const w = world();
  const plan = await w.plan(preset("friday"));
  plan.options[0].room.quote.totalInr = 1;
  assert.match((await w.commit(plan)).text, /price is now ₹19,500/);
});

test("cancelling shows and applies each vendor's fee", async () => {
  const w = world();
  const event = await w.event();
  const lines = await quoteCancellation(event, w);
  assert.deepEqual(lines.map((l) => [l.feeInr, l.refundInr]), [[4250, 12750], [3600, 14400]]);
  assert.equal((await commitCancellation(event, lines, w)).event.status, "CANCELLED");
});

test("65 plates rescues a budget that 60 plates misses", async () => {
  const plan = await world().plan("60-person tech meetup Friday 6-9 PM with a hot dinner, under ₹42,000");
  assert.deepEqual(shape(plan.options[0]), ["terrace-lounge", "working-buffet", 65, 39400]);
});

test("a later change to the food keeps the room fee already agreed", async () => {
  const w = world();
  await w.commit(await w.plan(preset("tight"), await w.event()));
  const plan = await w.plan("switch to the buffet", await w.event());
  const { room, menu } = plan.options[0];
  assert.deepEqual([room.id, room.quote.totalInr, menu.id], ["terrace-lounge", 18550, "working-buffet"]);
});

test("a day shows when rooms are taken and when hot food can arrive", async () => {
  const { sites } = world();
  const friday = await sites.venue.get_day({ date: "2027-01-15" });
  assert.deepEqual(friday.rooms.map((r) => r.busy.map((b) => [b.startMin, b.endMin])), [[[1020, 1200]], [[780, 990]], []]);
  assert.equal(JSON.stringify(friday).includes("FinTech"), false);
  assert.equal((await sites.catering.get_day({ date: "2027-01-15" })).hotUntilMin, 1230);
  assert.equal((await sites.catering.get_day({ date: "2027-01-17" })).hotFromMin, 750);
});

test("each site introduces itself from its own data", async () => {
  const { sites } = world();
  const [venue, catering] = [await sites.venue.get_site_info(), await sites.catering.get_site_info()];
  assert.deepEqual([venue.name, venue.offers.length], ["MetroSpace Venues", 3]);
  assert.deepEqual([catering.name, catering.offers.length], ["Saffron & Spice Catering", 3]);
});

test("vendors refuse malformed input", async () => {
  const { sites } = world();
  const slot = { roomId: "main-hall-b", date: "2027-01-17", startMin: 840, endMin: 1020, headcount: 60 };
  for (const bad of [{ date: undefined }, { date: "banana" }, { headcount: NaN }, { headcount: 60.5 }, { endMin: 5000 }]) {
    assert.equal((await sites.venue.quote_event({ ...slot, ...bad })).ok, false, JSON.stringify(bad));
  }
  assert.equal((await sites.catering.quote_event({ tierId: "snack-box", date: "2027-01-17", deliveryMin: "noon", plates: 30 })).ok, false);
});

test("reading requests", () => {
  const event = { eventName: "W", date: "2027-01-16", startMin: 840, endMin: 1020, headcount: 40, venueBookingId: "VEN-101" };
  const read = (text, e = null) => readPrompt(text, e).request;
  assert.deepEqual([read("Move to Sunday", event).date, read("Move to Sunday", event).startMin], ["2027-01-17", 840]);
  assert.equal(read("make it 55 people instead of 40", event).headcount, 55);
  assert.equal(read("bump headcount from 40 to 70", event).headcount, 70);
  assert.equal(read("party on 23 January 11-2 pm for 30 guests").startMin, 660);
  assert.equal(read("Sat 5pm, 30 guests, budget 40k").budgetInr, 40000);
  assert.equal(readPrompt("cancel it", event).cancel, true);
  assert.match(readPrompt("plan a party").missing, /a day, a start time, and the number of guests/);
  assert.match(readPrompt("make it nicer", event).missing, /what should change/);
});
