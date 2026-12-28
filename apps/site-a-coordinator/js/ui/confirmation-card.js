// What the page says when it needs a decision. Nothing is written until the main button
// here is pressed. The words and prices come ready-made from proposal-parser.js.
import { h } from "../shared/dom.js";
import { drawScene } from "../shared/scene.js";
import { inr, longDate, shortRange } from "../shared/time.js";
import { VENDORS, food, planView, weekday } from "../proposal-parser.js";

const go = (label, onclick, more = "") => h("button", { type: "button", class: `go ${more}`, onclick }, label);
const link = (label, onclick) => h("button", { type: "button", class: "link", onclick }, label);
export const spoken = (parts) => h("p", { class: "line" }, parts.map((p) => (p.changed ? h("mark", {}, p.text) : p.text)));

function why(title, bills, notes, steps) {
  return h("details", { class: "why" }, h("summary", {}, title), h("div", {},
    bills.map((b) => [h("h2", {}, VENDORS[b.vendor].name), b.items.map((i) => h("div", { class: "item" }, h("span", {}, i.label), h("span", {}, inr(i.amountInr))))]),
    notes.length > 0 && [h("h2", {}, "How the rules apply"), h("ul", {}, notes.map((n) => h("li", {}, n)))],
    steps?.length > 0 && [h("h2", {}, "What was checked"), h("ul", {}, steps.map((s) => h("li", {}, `${s.label}. ${s.outcome}.`)))]));
}

function planCard({ plan, index, steps, name: typedName }, on) {
  const view = planView(plan, index);
  const change = !!plan.request.event;
  if (view.unchanged) return [h("h1", {}, "It's already like that."), h("div", { class: "doors" }, go("Okay", on.dismiss))];
  const name = !change && h("input", { id: "event-name", maxlength: 60, value: typedName ?? plan.request.eventName, "aria-label": "Event name", oninput: (e) => on.rename(e.target.value) });
  return [
    h("h1", {}, view.title),
    spoken(view.parts),
    view.before && h("p", { class: "quiet" }, view.before),
    view.heads.map((t) => h("p", { class: "quiet" }, t)),
    view.choices.length > 1 && h("div", { class: "choices", role: "group", "aria-label": "Options" }, view.choices.map((c, i) =>
      h("button", { type: "button", "aria-pressed": String(i === index), onclick: () => on.choose(i) }, c.name, h("span", {}, c.total)))),
    name && h("div", { class: "named" }, name),
    h("div", { class: "doors deal" },
      h("div", {}, h("p", { class: "price" }, view.total), view.money && h("p", { class: "quiet" }, view.money)),
      go(change ? "Make the change" : "Book it", () => on.approve(name ? name.value.trim() || "New Event" : plan.request.eventName)),
      link(change ? "Keep it as it was" : "Change something", change ? on.dismiss : on.adjust)),
    why("Why this price", view.bills, view.notes, steps),
  ];
}

function conflictCard({ plan, steps }, on) {
  const { request, blockers, offers } = plan;
  return [
    h("h1", {}, `${weekday(request.date)} won't work like that.`),
    blockers.map((b) => h("p", { class: "line" }, b.text)),
    offers.length > 0 && [
      h("p", { class: "quiet" }, "These would:"),
      h("div", { class: "offers" }, offers.map((o) => h("button", { type: "button", onclick: () => on.tryRequest(o.request) },
        h("span", { class: "pic" }, drawScene({ ...o.picture, title: request.eventName, still: true })), h("b", {}, o.label), h("span", {}, `${[o.room, food(o.picture.tierId, o.menu)].filter(Boolean).join(" with ")}, ${inr(o.totalInr)}`)))),
    ],
    h("div", { class: "doors" }, link("Change what I asked for", on.adjust)),
    why("What was checked", [], [], steps),
  ];
}

function cancelCard({ event, lines }, on) {
  const refund = lines.reduce((n, l) => n + l.refundInr, 0), fee = lines.reduce((n, l) => n + l.feeInr, 0);
  return [
    h("h1", {}, `Cancel ${event.eventName}?`),
    h("p", { class: "line" }, fee ? `You get ${inr(refund)} back. ${inr(fee)} goes in fees.` : `You get all ${inr(refund)} back.`),
    lines.map((l) => h("p", { class: "quiet" }, `${VENDORS[l.vendor].name}: ${inr(l.refundInr)} back. ${l.note}.`)),
    h("div", { class: "doors" }, go("Cancel the event", on.confirmCancel, "stop"), link("Keep it", on.dismiss)),
  ];
}

function doneCard({ title, event, links }, on) {
  return [
    h("h1", {}, title),
    h("p", { class: "line" }, event.status === "CANCELLED" ? `${event.eventName} is off.` : `${longDate(event.date)}, ${shortRange(event.startMin, event.endMin)}. See you there.`),
    h("p", { class: "quiet" }, "Check it yourself: ", links.map((l, i) => [i > 0 && ", ", h("a", { href: l.href, target: "_blank", rel: "noopener" }, `${VENDORS[l.vendor].kind} ${l.id} ↗`)])),
    h("div", { class: "doors" }, go("Done", on.dismiss)),
  ];
}

const messageCard = ({ title, text }, on) => [h("h1", {}, title), h("p", { class: "line" }, text), h("div", { class: "doors" }, go("Okay", on.dismiss))];

const CARDS = { plan: planCard, conflict: conflictCard, cancel: cancelCard, done: doneCard, message: messageCard };
export const renderCard = (card, on) => CARDS[card.type](card, on).flat(3).filter(Boolean);
