// Connects the store, the vendors and the interface.
import { $ } from "./shared/dom.js";
import { getSession, siteUrl } from "./shared/config.js";
import { createStore } from "./state.js";
import { createCoordApi } from "./api-client.js";
import { createVendorClient } from "./vendor-client.js";
import { createRuntime } from "./runtime-bridge.js";
import { PRESETS } from "./demo-router.js";
import { commitPlan, quoteCancellation, commitCancellation } from "./bookings.js";
import { renderCard } from "./ui/confirmation-card.js";
import { renderEvents, renderVendors, renderContext, renderPresets, renderSteps } from "./ui/dashboard.js";

const session = getSession();
const coordApi = createCoordApi(session);
const vendors = createVendorClient(session);
const runtime = createRuntime({ call: vendors.call });
const links = { venue: siteUrl("venue", session), catering: siteUrl("catering", session) };

const store = createStore({
  events: [], selectedId: null, details: null, needs: { venue: true, catering: true },
  busy: false, canStop: false, steps: [], card: null, banner: "",
});
const selected = () => store.get().events.find((e) => e.id === store.get().selectedId) ?? null;
let stopper = null;

function onStep(vendor, label) {
  const step = { vendor, label, outcome: "" };
  store.set({ steps: [...store.get().steps, step] });
  return (outcome) => store.set({ steps: store.get().steps.map((s) => (s === step ? { ...step, outcome } : s)) });
}

/** Run one job at a time, turning any failure into a card. */
async function work(job, { canStop = false } = {}) {
  if (store.get().busy) return;
  stopper = new AbortController();
  store.set({ busy: true, canStop, steps: [], card: null });
  try {
    await job(stopper.signal);
  } catch (error) {
    const stopped = error.name === "AbortError";
    store.set({ card: { type: "message", title: stopped ? "Stopped" : "That didn't work", text: stopped ? "Nothing was booked or changed." : error.message } });
  } finally {
    store.set({ busy: false, canStop: false });
  }
}

async function loadEvents() {
  try {
    const { events } = await coordApi.getState();
    store.set({ events, banner: "" });
  } catch {
    store.set({ banner: "Can't reach the booking server. If you're running this locally, start it with: node scripts/dev.mjs" });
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

async function select(id) {
  store.set({ selectedId: id, details: null, card: null, steps: [] });
  const event = selected();
  if (!event) return;
  // The summary is extra: planning asks again and reports any real problem.
  const details = await loadDetails(event).catch(() => null);
  if (store.get().selectedId === id) store.set({ details });
}

const planFor = (request) => work(async (signal) => {
  if (request.event) request = { ...request, current: await loadDetails(request.event) };
  const plan = await runtime.plan(request, { signal, onStep });
  store.set({ card: { type: plan.kind, plan, index: 0 } });
}, { canStop: true });

function submit(text) {
  const event = selected();
  const say = (title, message) => store.set({ steps: [], card: { type: "message", title, text: message } });
  if (event?.status === "CANCELLED") return say("This event is cancelled", "Plan a new event, or reset the demo to bring it back.");
  const { needs } = store.get();
  if (!event && !needs.venue && !needs.catering) return say("Choose a vendor", "Turn on the venue, the caterer or both.");
  const answer = runtime.read(text, event);
  if (answer.cancel) return actions.startCancel();
  if (answer.missing) return say("A bit more detail", answer.missing);
  planFor(event ? answer.request : { ...answer.request, needs });
}

const actions = {
  select,
  need: (id, value) => store.set({ needs: { ...store.get().needs, [id]: value } }),
  stop: () => stopper?.abort(),
  dismiss: () => store.set({ card: null, steps: [] }),
  adjust: () => { store.set({ card: null, steps: [] }); $("#prompt").focus(); },
  choose: (index) => store.set({ card: { ...store.get().card, index } }),
  tryRequest: planFor,
  async preset(preset) {
    if (preset.on === "new") await select(null);
    else {
      const { events } = store.get();
      const target = selected()?.status === "CONFIRMED" ? selected() : events.find((e) => e.status === "CONFIRMED");
      if (!target) return store.set({ card: { type: "message", title: "No event to move", text: "Reset the demo to bring back the sample workshop." } });
      if (target.id !== store.get().selectedId) await select(target.id);
    }
    $("#prompt").value = preset.text;
    submit(preset.text);
  },
  startCancel: () => work(async (signal) => {
    const event = selected();
    const step = onStep("coord", "Asking each vendor about fees");
    const lines = await quoteCancellation(event, runtime.tools(signal, onStep));
    step("Done");
    store.set({ card: { type: "cancel", event, lines } });
  }, { canStop: true }),
  confirmCancel() {
    const { event, lines } = store.get().card;
    finish((tools) => commitCancellation(event, lines, tools), "Event cancelled");
  },
  approve(eventName) {
    const { plan, index } = store.get().card;
    const key = crypto.randomUUID();
    finish((tools) => commitPlan({ request: plan.request, option: plan.options[index], eventName, key }, tools), plan.request.event ? "Event updated" : "Event booked");
  },
};

// Writes can't be stopped half-way, so there is no Stop button here.
const finish = (commit, title) => work(async () => {
  const result = await commit({ ...runtime.tools(null, onStep), coordApi });
  await loadEvents();
  if (!result.ok) return store.set({ card: { type: "message", title: "The booking didn't complete", text: result.text } });
  const { event } = result;
  await select(event.id);
  store.set({
    card: {
      type: "done", title, event,
      links: [["venue", event.venueBookingId], ["catering", event.cateringOrderId]].filter(([, id]) => id).map(([vendor, id]) => ({ vendor, id, href: `${links[vendor]}#${id}` })),
    },
  });
});

const draw = (node, content) => node.replaceChildren(...[content].flat());
store.subscribe((state, before) => {
  const changed = (...keys) => keys.some((k) => state[k] !== before[k]);
  if (changed("events", "selectedId", "busy")) draw($("#events"), renderEvents(state, actions));
  if (changed("needs", "selectedId", "busy")) draw($("#vendors"), renderVendors(state, links, actions));
  if (changed("events", "selectedId", "details", "busy")) draw($("#context"), renderContext(state, actions));
  if (changed("busy")) {
    draw($("#presets"), renderPresets(PRESETS, state, actions));
    for (const id of ["send", "reset", "new-event"]) $(`#${id}`).disabled = state.busy;
  }
  if (changed("selectedId")) {
    $("#prompt-label").textContent = state.selectedId ? "What should change?" : "What do you need?";
    $("#prompt").placeholder = state.selectedId ? "Move it to Sunday 2–5 PM and make it 70 guests" : "Friday 6–9 PM meetup for 60 guests, hot dinner, under ₹47,000";
  }
  if (changed("steps", "canStop")) {
    $("#steps").hidden = !state.steps.length;
    draw($("#steps"), renderSteps(state, actions));
  }
  if (changed("card")) {
    const { card } = state;
    $("#card").hidden = !card;
    draw($("#card"), card ? renderCard(card, actions) : []);
    if (card && card.type !== before.card?.type) $("#card").focus({ preventScroll: true });
    if (card && !before.card) $("#card").scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  if (changed("banner")) {
    $("#banner").hidden = !state.banner;
    $("#banner").textContent = state.banner;
  }
});

$("#ask").addEventListener("submit", (e) => { e.preventDefault(); submit($("#prompt").value); });
$("#new-event").addEventListener("click", async () => { await select(null); $("#prompt").value = ""; $("#prompt").focus(); });
$("#mode-live").addEventListener("click", () => $("#live-dialog").showModal());
$("#reset").addEventListener("click", () => work(async () => {
  await coordApi.resetDemo();
  vendors.reconnect();
  $("#prompt").value = "";
  await loadEvents();
  await select(store.get().events[0]?.id ?? null);
}));

draw($("#presets"), renderPresets(PRESETS, store.get(), actions));
await loadEvents();
await select(store.get().events[0]?.id ?? null);
