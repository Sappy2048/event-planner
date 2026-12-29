// Connects the store, the vendors and the interface. Every control edits one draft, and
// every edit is priced by the vendors themselves. Nothing is booked until approve().
import { $ } from "./shared/dom.js";
import { getSession, siteUrl } from "./shared/config.js";
import { createStore } from "./state.js";
import { createCoordApi } from "./api-client.js";
import { createVendorClient } from "./vendor-client.js";
import { createRuntime } from "./runtime-bridge.js";
import { PRESETS, readName } from "./demo-router.js";
import { commitPlan, quoteCancellation, commitCancellation } from "./bookings.js";
import { eventFacts } from "./proposal-parser.js";
import { mountSites } from "./ui/sites.js";
import { mountControls } from "./ui/controls.js";
import { renderPanel } from "./ui/confirmation-card.js";
import { renderStage, renderShelf, renderAnswer, renderBill, petals } from "./ui/dashboard.js";

const session = getSession();
const coordApi = createCoordApi(session);
const vendors = createVendorClient(session);
const runtime = createRuntime({ call: vendors.call });
const links = { venue: siteUrl("venue", session), catering: siteUrl("catering", session) };

const BLANK = { eventName: "", date: "2027-01-17", startMin: 840, endMin: 1020, headcount: 40, roomId: "studio-a", tierId: "working-buffet", bulk: false, budgetInr: null, needs: { venue: true, catering: true } };
const store = createStore({
  events: [], selectedId: null, details: {}, drafts: {}, // drafts are kept per event, "new" for a new one
  market: null, day: null, priceError: null,
  busy: null, steps: [], answer: null, notice: null, cancelling: null, banner: "",
});

/** Everything the interface needs, worked out from the store. */
function look() {
  const state = store.get();
  const event = state.events.find((e) => e.id === state.selectedId) ?? null;
  const details = event && state.details[event.id];
  const booked = event && eventFacts(event, details);
  const base = event ? { ...BLANK, ...booked, eventName: event.eventName, bulk: booked.plates > booked.headcount, needs: { venue: !!event.venueBookingId, catering: !!event.cateringOrderId } } : BLANK;
  const draft = state.drafts[event?.id ?? "new"] ?? base;
  const fresh = state.market?.key === priceKey(event, draft);
  const { rooms = [], menus = [], roomError, menuError } = state.market ?? {};
  const room = draft.needs.venue ? rooms.find((r) => r.id === draft.roomId) : null;
  const tier = draft.needs.catering ? menus.find((m) => m.id === draft.tierId) : null;
  const menu = draft.bulk && tier?.bulk ? tier.bulk : tier;
  const problems = [];
  if (fresh && draft.needs.venue && !room?.available) problems.push({ part: "roomId", text: roomError ?? room?.reason ?? "Pick a room.", fixes: rooms.filter((r) => r.available) });
  if (fresh && draft.needs.catering && !menu?.available) problems.push({ part: "tierId", text: menuError ?? menu?.reason ?? "Pick the food.", fixes: menus.filter((m) => m.available) });
  if (!draft.needs.venue && !draft.needs.catering) problems.push({ text: "Turn on the room, the food, or both.", fixes: [] });
  const changed = !event || ["date", "startMin", "endMin", "headcount", "roomId", "tierId", "bulk"].some((k) => draft[k] !== base[k]);
  const ready = fresh && !problems.length;
  const option = ready ? { room, menu, totalInr: (room?.quote.totalInr ?? 0) + (menu?.quote.totalInr ?? 0) } : null;
  const totalInr = event && !changed ? event.totalInr : option?.totalInr ?? null;
  const now = { ...draft, room: state.day?.rooms.find((r) => r.id === draft.roomId)?.name ?? booked?.room, tierId: draft.needs.catering ? draft.tierId : null, plates: menu?.args?.plates ?? draft.headcount, totalInr };
  if (!draft.needs.venue) now.room = null;
  return { ...state, allDetails: state.details, event, details, booked, draft, fresh, rooms, menus, room, menu, tier, problems, changed, option, totalInr, now, links };
}
const priceKey = (event, { date, startMin, endMin, headcount, needs }) => JSON.stringify([event?.id, event?.totalInr, date, startMin, endMin, headcount, needs]);

const requestFrom = ({ event, details, draft }, change = {}) => ({
  event, current: details, eventName: draft.eventName, date: draft.date, startMin: draft.startMin, endMin: draft.endMin,
  headcount: draft.headcount, budgetInr: draft.budgetInr, needs: draft.needs, menu: null, ...change,
});

// ---- prices ----
let priceTurn = 0, priceTimer;
function reprice(wait = 90) {
  clearTimeout(priceTimer);
  priceTimer = setTimeout(async () => {
    const { event, draft, details } = look();
    if (event?.status === "CANCELLED") return;
    const mine = ++priceTurn;
    try {
      const [found, venue, catering] = await Promise.all([
        runtime.price(requestFrom({ event, details, draft })),
        vendors.call("venue", "get_day", { date: draft.date }),
        vendors.call("catering", "get_day", { date: draft.date }),
      ]);
      if (mine !== priceTurn) return; // a newer change has been made since
      store.set({ market: { ...found, key: priceKey(event, draft) }, day: { date: draft.date, rooms: venue.rooms ?? [], ...catering }, priceError: null });
    } catch (error) {
      if (mine === priceTurn) store.set({ priceError: error.message });
    }
  }, wait);
}

function edit(change, keep = {}) {
  const { event, draft } = look();
  const next = { ...draft, ...change };
  if ("headcount" in change || "tierId" in change) next.bulk = change.bulk ?? false;
  store.set({ drafts: { ...store.get().drafts, [event?.id ?? "new"]: next }, answer: null, notice: null, cancelling: null, ...keep });
  const now = look();
  if (!now.fresh) reprice();
}
function dropDraft() {
  const { [store.get().selectedId ?? "new"]: gone, ...drafts } = store.get().drafts;
  store.set({ drafts, answer: null, notice: null });
  reprice(0);
}

// ---- loading ----
async function loadEvents() {
  try {
    const { events } = await coordApi.getState();
    store.set({ events, banner: "" });
    const details = {};
    await Promise.all(events.map(async (e) => { details[e.id] = await loadDetails(e).catch(() => store.get().details[e.id]); }));
    store.set({ details });
  } catch {
    store.set({ banner: "Can't reach the bookings. If you're running this yourself, start it with: node scripts/dev.mjs" });
  }
}
async function loadDetails(event) {
  const [venue, catering] = await Promise.all([
    event.venueBookingId && vendors.call("venue", "get_booking", { id: event.venueBookingId }),
    event.cateringOrderId && vendors.call("catering", "get_order", { id: event.cateringOrderId }),
  ]);
  for (const answer of [venue, catering]) if (answer && !answer.ok) throw new Error(answer.reason);
  return { booking: venue?.booking, roomName: venue?.roomName, order: catering?.order, tierName: catering?.tierName };
}

// ---- jobs: one at a time, each step shown as it happens ----
let stopper = null;
function onStep(vendor, label) {
  const step = { vendor, label, outcome: "" };
  store.set({ steps: [...store.get().steps, step] });
  return (outcome) => store.set({ steps: store.get().steps.map((s) => (s.label === label && s.vendor === vendor && !s.outcome ? { ...s, outcome } : s)) });
}
async function work(kind, job) {
  if (store.get().busy) return;
  stopper = new AbortController();
  store.set({ busy: kind, steps: [], notice: null, ...(kind === "asking" && { answer: null }) });
  try {
    await job(stopper.signal);
  } catch (error) {
    const text = error.name === "AbortError" ? "Stopped. Nothing was booked or changed." : error.message;
    store.set(kind === "asking" ? { answer: { type: "message", text } } : { notice: { bad: true, text } });
  } finally {
    store.set({ busy: null });
  }
}

/** Let the agent look for a plan, then put what it found into the controls. */
const askAgent = (request) => work("asking", async (signal) => {
  if (request.event) request.current = await loadDetails(request.event);
  const plan = await runtime.plan(request, { signal, onStep });
  const { date, startMin, endMin, headcount, budgetInr, eventName } = request;
  const best = plan.options?.[0];
  edit({
    date, startMin, endMin, headcount, budgetInr, eventName,
    ...(best ? { roomId: best.room?.id ?? null, tierId: best.menu?.id ?? null, bulk: !!best.menu?.extraPlates } : request.menu && { tierId: request.menu.tierId }),
  }, { answer: { type: plan.kind, plan } });
});

function submit(text) {
  const now = look();
  const { event, draft } = now;
  if (event?.status === "CANCELLED") return;
  // Words left out keep whatever the controls say already.
  const answer = runtime.read(text, { ...event, ...draft, venueBookingId: draft.needs.venue, cateringOrderId: draft.needs.catering });
  if (answer.cancel && event) return on.startCancel();
  if (!answer.request) return store.set({ answer: { type: "message", text: answer.missing ?? "Say what you're planning: the day, time and number of people." } });
  const r = answer.request;
  const swapped = event ? draft.tierId !== now.booked.tierId : true;
  askAgent({
    ...requestFrom(now), date: r.date, startMin: r.startMin, endMin: r.endMin, headcount: r.headcount, budgetInr: r.budgetInr ?? draft.budgetInr,
    menu: r.menu ?? (swapped && draft.tierId ? { tierId: draft.tierId } : null),
    eventName: event ? event.eventName : readName(text) ?? draft.eventName,
  });
}

const commit = (title, run) => work("writing", async () => {
  const result = await run({ ...runtime.tools(null, onStep), coordApi });
  await loadEvents();
  if (!result.ok) { reprice(0); return store.set({ cancelling: null, notice: { bad: true, text: result.text } }); }
  const { [store.get().selectedId ?? "new"]: gone, ...drafts } = store.get().drafts;
  store.set({ selectedId: result.event.id, drafts, answer: null, cancelling: null, notice: { text: title } });
  reprice(0);
  if (result.event.status === "CONFIRMED") petals();
});

const on = {
  edit,
  select(id) {
    if (store.get().busy) return;
    $("#petals").replaceChildren();
    $("#prompt").value = "";
    store.set({ selectedId: id, answer: null, notice: null, cancelling: null, steps: [] });
    reprice(0);
  },
  reprice: () => { store.set({ priceError: null }); reprice(0); },
  stop: () => stopper?.abort(),
  dropDraft,
  tryRequest: askAgent,
  pickOption: (pick) => edit(pick, { answer: store.get().answer }),
  fitBudget() { const now = look(); askAgent(requestFrom(now, { menu: now.event ? null : { tierId: now.draft.tierId } })); },
  preset(preset) {
    if (store.get().busy) return;
    if (preset.on === "new") on.select(null);
    else {
      const { event, events } = look();
      const target = event?.status === "CONFIRMED" ? event : events.find((e) => e.status === "CONFIRMED");
      if (!target) return store.set({ answer: { type: "message", text: "There's no booked event to move. Start over to bring back the sample workshop." } });
      on.select(target.id);
    }
    // A preset is a whole request, so it starts from a clean draft.
    const { [store.get().selectedId ?? "new"]: gone, ...drafts } = store.get().drafts;
    store.set({ drafts });
    $("#prompt").value = preset.text;
    submit(preset.text);
  },
  approve() {
    const now = look();
    if (!now.option) return;
    const key = crypto.randomUUID();
    commit(now.event ? "Updated on both sites." : "It's booked.", (tools) => commitPlan({ request: requestFrom(now), option: now.option, eventName: now.draft.eventName.trim() || "New Event", key }, tools));
  },
  startCancel: () => work("checking", async (signal) => {
    const { event } = look();
    store.set({ cancelling: { lines: await quoteCancellation(event, runtime.tools(signal, onStep)) } });
  }),
  keep: () => store.set({ cancelling: null }),
  confirmCancel() {
    const { event, cancelling } = look();
    commit("Cancelled on both sites.", (tools) => commitCancellation(event, cancelling.lines, tools));
  },
  copyAsNew() {
    const { draft } = look();
    store.set({ selectedId: null, drafts: { ...store.get().drafts, new: { ...draft, roomId: draft.roomId ?? BLANK.roomId, tierId: draft.tierId ?? BLANK.tierId } }, notice: null });
    reprice(0);
  },
};

// ---- drawing ----
/** Redraw a part of the page without losing the keyboard's place in it. */
function draw(node, content) {
  const held = node.contains(document.activeElement) && document.activeElement.dataset.k;
  node.replaceChildren(...content.flat(4).filter(Boolean));
  if (held) node.querySelector(`[data-k="${CSS.escape(held)}"]`)?.focus();
}
const controls = mountControls(on);
store.subscribe(() => {
  const now = look();
  const off = now.event?.status === "CANCELLED";
  renderStage(now);
  controls(now);
  draw($("#shelf"), renderShelf(now, on));
  draw($("#panel"), renderPanel(now, on));
  draw($("#answer"), renderAnswer(now, on));
  draw($("#bill"), renderBill(now));
  $("#controls").hidden = off;
  $("#controls").inert = now.busy === "writing";
  $("#send").disabled = $("#reset").disabled = !!now.busy;
  $("#ask-title").textContent = now.event ? "Tell it what to change" : "Tell it what you're planning";
  $("#banner").hidden = !now.banner;
  $("#banner").textContent = now.banner;
});

const prompt = $("#prompt");
prompt.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#ask").requestSubmit(); }
});
$("#ask").addEventListener("submit", (e) => { e.preventDefault(); submit(prompt.value); });
$("#presets").replaceChildren(...PRESETS.map((p) => Object.assign(document.createElement("button"), { type: "button", textContent: p.label, onclick: () => on.preset(p) })));
$("#live").addEventListener("click", () => $("#live-dialog").showModal());
const checkSites = mountSites({ client: vendors, links, isBusy: () => !!store.get().busy, onBack: async () => { await loadEvents(); on.reprice(); } });

async function start() {
  await loadEvents();
  store.set({ selectedId: store.get().events[0]?.id ?? null });
  reprice(0);
}
$("#reset").addEventListener("click", () => work("resetting", async () => {
  await coordApi.resetDemo();
  vendors.reconnect();
  prompt.value = "";
  store.set({ drafts: {}, answer: null, cancelling: null });
  await start();
  checkSites();
}));
// Someone may have booked on a vendor's own site in another tab.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || store.get().busy) return;
  await loadEvents();
  reprice(0);
});
await start();
