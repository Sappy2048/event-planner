// Connects the store, the vendors and the interface.
import { $ } from "./shared/dom.js";
import { getSession, siteUrl } from "./shared/config.js";
import { createStore } from "./state.js";
import { createCoordApi } from "./api-client.js";
import { createVendorClient } from "./vendor-client.js";
import { createRuntime } from "./runtime-bridge.js";
import { PRESETS, peek } from "./demo-router.js";
import { commitPlan, quoteCancellation, commitCancellation } from "./bookings.js";
import { renderCard } from "./ui/confirmation-card.js";
import { pictureFor, renderStage, renderResting, renderShelf, renderPresets, renderVendors, petals } from "./ui/dashboard.js";

const session = getSession();
const coordApi = createCoordApi(session);
const vendors = createVendorClient(session);
const runtime = createRuntime({ call: vendors.call });
const links = { venue: siteUrl("venue", session), catering: siteUrl("catering", session) };

const store = createStore({
  events: [], selectedId: null, details: null, needs: { venue: true, catering: true },
  looks: {}, typed: {}, eventName: null, busy: false, canStop: false, steps: [], card: null, banner: "",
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
    store.set({ card: { type: "message", title: stopped ? "Stopped." : "That didn't work.", text: stopped ? "Nothing was booked or changed." : error.message } });
  } finally {
    store.set({ busy: false, canStop: false });
  }
}

async function loadEvents() {
  try {
    const { events } = await coordApi.getState();
    store.set({ events, banner: "" });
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

/** Find out which room and menu each event has, for the small pictures. */
async function loadLooks() {
  const looks = {};
  await Promise.all(store.get().events.map(async (event) => {
    const details = await loadDetails(event).catch(() => null);
    if (details) looks[event.id] = { roomId: details.booking?.roomId ?? "open", tierId: details.order?.tierId };
  }));
  store.set({ looks });
}

async function select(id) {
  const event = store.get().events.find((e) => e.id === id);
  // The words are extra: planning asks the vendors again and reports any real problem.
  const details = event ? await loadDetails(event).catch(() => null) : null;
  $("#prompt").value = "";
  store.set({ selectedId: id, details, card: null, steps: [], typed: {} });
}

const planFor = (request) => work(async (signal) => {
  if (request.event) request = { ...request, current: await loadDetails(request.event) };
  const plan = await runtime.plan(request, { signal, onStep });
  store.set({ typed: {}, eventName: request.eventName, card: { type: plan.kind, plan, index: 0, steps: store.get().steps } });
}, { canStop: true });

function submit(text) {
  const event = selected();
  const say = (title, message) => store.set({ steps: [], card: { type: "message", title, text: message } });
  if (event?.status === "CANCELLED") return say("This one was cancelled.", "Plan something new, or start over to bring it back.");
  const { needs } = store.get();
  if (!event && !needs.venue && !needs.catering) return say("Room, food, or both?", "Turn on at least one of them.");
  const answer = runtime.read(text, event);
  if (answer.cancel) return actions.startCancel();
  if (answer.missing) return say("Tell me a little more.", answer.missing);
  planFor(event ? answer.request : { ...answer.request, needs });
}

const actions = {
  select,
  need: (id, value) => store.set({ needs: { ...store.get().needs, [id]: value } }),
  stop: () => stopper?.abort(),
  dismiss: () => store.set({ card: null, steps: [] }),
  adjust: () => { store.set({ card: null, steps: [] }); $("#prompt").focus(); },
  rename: (eventName) => store.set({ eventName }),
  async startNew() { $("#petals").replaceChildren(); await select(null); $("#prompt").focus(); },
  choose: (index) => store.set({ card: { ...store.get().card, index, name: store.get().eventName } }),
  tryRequest: planFor,
  async preset(preset) {
    if (preset.on === "new") await select(null);
    else {
      const { events } = store.get();
      const target = selected()?.status === "CONFIRMED" ? selected() : events.find((e) => e.status === "CONFIRMED");
      if (!target) return store.set({ card: { type: "message", title: "There's nothing to move.", text: "Start over to bring back the sample workshop." } });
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
    finish((tools) => commitCancellation(event, lines, tools), "It's cancelled.");
  },
  approve(eventName) {
    const { plan, index } = store.get().card;
    const key = crypto.randomUUID();
    finish((tools) => commitPlan({ request: plan.request, option: plan.options[index], eventName, key }, tools), plan.request.event ? "All moved." : "It's booked.");
  },
};

// Writes can't be stopped half-way, so there is no Stop button here.
const finish = (commit, title) => work(async () => {
  const result = await commit({ ...runtime.tools(null, onStep), coordApi });
  await loadEvents();
  if (!result.ok) return store.set({ card: { type: "message", title: "That didn't go through.", text: result.text } });
  const { event } = result;
  await select(event.id);
  await loadLooks();
  if (event.status === "CONFIRMED") petals();
  store.set({
    card: {
      type: "done", title, event,
      links: [["venue", event.venueBookingId], ["catering", event.cateringOrderId]].filter(([, id]) => id).map(([vendor, id]) => ({ vendor, id, href: `${links[vendor]}#${id}` })),
    },
  });
});

const draw = (node, content) => node.replaceChildren(...content);
store.subscribe((state, before) => {
  const changed = (...keys) => keys.some((k) => state[k] !== before[k]);
  const { card, busy } = state;
  if (!busy) renderStage(pictureFor(state));
  if (changed("events", "selectedId", "details", "card", "busy", "steps")) {
    // Pressing a button in the decision must not lose the keyboard's place.
    const pressed = document.activeElement?.closest?.(".choices") && [...document.activeElement.parentNode.children].indexOf(document.activeElement);
    draw($("#say"), card ? renderCard(card, actions) : renderResting(state, links, actions));
    if (Number.isInteger(pressed)) $(`.choices button:nth-child(${pressed + 1})`)?.focus();
  }
  $("#ask").hidden = !!card || busy;
  if (changed("events", "selectedId", "looks", "busy")) draw($("#shelf"), renderShelf(state, actions));
  if (changed("selectedId", "needs")) draw($("#presets"), renderPresets(PRESETS, state, actions));
  if (changed("selectedId")) {
    $("#prompt-label").textContent = state.selectedId ? "What should change?" : "What are you planning?";
    $("#prompt").placeholder = state.selectedId ? "What should change?" : "Friday evening, 60 people…";
  }
  if (card && card.type !== before.card?.type) {
    $("#say").focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  $("#banner").hidden = !state.banner;
  $("#banner").textContent = state.banner;
  $("#reset").disabled = busy;
});

const prompt = $("#prompt");
prompt.addEventListener("input", () => store.set({ typed: peek(prompt.value) }));
prompt.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#ask").requestSubmit(); }
});
$("#ask").addEventListener("submit", (e) => { e.preventDefault(); submit(prompt.value); });
$("#live").addEventListener("click", () => $("#live-dialog").showModal());
async function start() {
  await loadEvents();
  await select(store.get().events[0]?.id ?? null);
  await loadLooks();
}
$("#reset").addEventListener("click", () => work(async () => {
  await coordApi.resetDemo();
  vendors.reconnect();
  await start();
}));

draw($("#vendors"), renderVendors(links));
draw($("#presets"), renderPresets(PRESETS, store.get(), actions));
await start();
