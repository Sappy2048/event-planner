// Draws everything except the decisions: the scene, the resting sentence and the shelf.
import { h, $ } from "../shared/dom.js";
import { drawScene, timeOfDay } from "../shared/scene.js";
import { shortDate, inr } from "../shared/time.js";
import { VENDORS, eventFacts, optionFacts, sentence } from "../proposal-parser.js";
import { spoken } from "./confirmation-card.js";

/** What the big picture should show for the state the page is in. */
export function pictureFor({ events, selectedId, details, card, typed, eventName }) {
  const event = events.find((e) => e.id === selectedId);
  let picture = { roomId: "open", startMin: 840, guests: 0, title: "" };
  if (event && details) {
    const facts = eventFacts(event, details);
    picture = { roomId: facts.roomId ?? "open", startMin: event.startMin, guests: event.headcount, tierId: facts.tierId, title: event.eventName };
    if (event.status === "CANCELLED" || card?.type === "cancel") return { ...picture, guests: 0, tierId: null, off: true };
  }
  if (card?.type === "plan") {
    const { request, options } = card.plan;
    const facts = optionFacts(request, options[card.index]);
    return { roomId: facts.roomId ?? "open", startMin: facts.startMin, guests: facts.headcount, tierId: facts.tierId, title: request.event ? request.eventName : eventName ?? request.eventName };
  }
  if (card?.type === "conflict") return { roomId: "main-hall-b", startMin: card.plan.request.startMin, guests: 0, title: card.plan.request.eventName, off: true };
  return card ? picture : { ...picture, ...typed };
}

let shown = null;
export function renderStage(picture) {
  const key = JSON.stringify(picture);
  if (shown?.key === key) return;
  const box = $("#stage");
  const { off, ...scene } = picture;
  const samePlace = shown && shown.picture.roomId === picture.roomId && timeOfDay(shown.picture.startMin) === timeOfDay(picture.startMin);
  const next = drawScene({ ...scene, known: samePlace ? shown.picture.guests : 0, label: `${picture.title || "An empty room"}, ${picture.guests} guests` });
  const old = [...box.children];
  box.prepend(next);
  // Only the visible change moves: same room swaps at once, a new room fades in.
  if (samePlace) old.forEach((el) => el.remove());
  else old.forEach((el) => { el.classList.add("leaving"); setTimeout(() => el.remove(), 650); });
  box.classList.toggle("off", !!off);
  document.documentElement.dataset.time = timeOfDay(picture.startMin);
  shown = { key, picture };
}

export function renderResting({ events, selectedId, details, busy, canStop, steps }, links, on) {
  if (busy) {
    return [h("h1", {}, canStop ? "One moment." : "Sorting it out."), h("p", { class: "line" }, `${steps.at(-1)?.label ?? "Getting ready"}…`),
      canStop && h("div", { class: "doors" }, h("button", { type: "button", class: "link", onclick: on.stop }, "Stop"))].filter(Boolean);
  }
  const event = events.find((e) => e.id === selectedId);
  if (!event) return [h("h1", {}, "What are you planning?"), h("p", { class: "line" }, "Say when, how many people, and your budget. We'll find the room and the food.")];
  if (event.status === "CANCELLED") return [h("h1", {}, event.eventName), h("p", { class: "line" }, "This one was cancelled.")];
  return [
    h("h1", {}, event.eventName),
    spoken(sentence(eventFacts(event, details))),
    h("p", { class: "quiet" }, `${inr(event.totalInr)}, all booked. `, h("button", { type: "button", class: "link", onclick: on.startCancel }, "Cancel it")),
  ];
}

export function renderShelf({ events, selectedId, looks, busy }, on) {
  return [
    ...events.map((e) => h("button", { type: "button", disabled: busy, class: e.status === "CANCELLED" && "gone", "aria-current": String(e.id === selectedId), onclick: () => on.select(e.id) },
      h("span", { class: "pic" }, drawScene({ roomId: "open", ...looks[e.id], startMin: e.startMin, guests: e.headcount, title: e.eventName, still: true })),
      h("b", {}, e.eventName), h("span", {}, e.status === "CANCELLED" ? "Cancelled" : `${shortDate(e.date)}, ${e.headcount} people`))),
    h("button", { type: "button", class: "new", disabled: busy, "aria-current": String(!selectedId), onclick: on.startNew }, h("span", { class: "pic", "aria-hidden": "true" }, "+"), h("b", {}, "Plan something new")),
  ];
}

export function renderPresets(presets, { selectedId, needs }, on) {
  const chips = presets.filter((p) => (p.on === "event") === !!selectedId).map((p) => h("button", { type: "button", onclick: () => on.preset(p) }, p.label));
  // A new event can be just a room, or just food.
  const parts = !selectedId && ["venue", "catering"].map((id) => h("button", { type: "button", "aria-pressed": String(needs[id]), onclick: () => on.need(id, !needs[id]) }, `${needs[id] ? "✓ " : ""}${id === "venue" ? "Room" : "Food"}`));
  return [...(parts || []), ...chips];
}

export const renderVendors = (links) => ["venue", "catering"].map((id) => h("a", { href: links[id], target: "_blank", rel: "noopener" }, `${VENDORS[id].name} ↗`));

export function petals() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const colors = ["#f58a1f", "#ffc42e", "#e4365f", "#f0561d"];
  $("#petals").replaceChildren(...Array.from({ length: 70 }, (_, i) => h("i", {
    style: { left: `${Math.random() * 100}%`, background: colors[i % 4], "animation-delay": `${Math.random() * 1.6}s`, "--drift": `${Math.random() * 12 - 6}rem`, "--spin": `${Math.random() * 900 - 450}deg` },
  })));
  setTimeout(() => $("#petals").replaceChildren(), 5400);
}
