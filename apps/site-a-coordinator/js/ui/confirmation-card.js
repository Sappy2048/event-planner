// The cards that stop for the visitor's decision. Nothing is written until one of the
// buttons here is pressed. Prices and rules come ready-made from proposal-parser.js.
import { h } from "../shared/dom.js";
import { inr, longDate, timeRange } from "../shared/time.js";
import { VENDORS, planView } from "../proposal-parser.js";

const tone = (vendor) => ({ "--tone": VENDORS[vendor].tone });
const button = (label, onclick, className) => h("button", { type: "button", class: className, onclick }, label);
const notes = (list) => list.length > 0 && h("ul", { class: "notes" }, list.map((text) => h("li", {}, text)));
const heading = (title, sub) => h("header", {}, h("h2", {}, title), sub && h("p", {}, sub));

function vendorRow({ vendor, what, items }) {
  return h("div", { class: "row", style: tone(vendor) },
    h("p", { class: "who" }, VENDORS[vendor].name),
    h("h3", {}, what),
    h("div", { class: "lines" }, items.map((i) => h("div", {}, h("span", {}, i.label), h("span", { class: "num" }, inr(i.amountInr))))));
}

function planCard({ plan, index }, on) {
  const view = planView(plan, index);
  if (view.noChange) {
    return h("div", { class: "card" }, heading("Nothing would change", "Your event already matches that request."), h("div", { class: "actions" }, button("Close", on.dismiss)));
  }
  const isChange = !!plan.request.event;
  const name = !isChange && h("input", { id: "event-name", maxlength: 80, value: plan.request.eventName });
  return h("div", { class: "card" },
    heading(view.title, view.subtitle),
    view.choices.length > 1 && h("div", { class: "options", role: "group", "aria-label": "Options" }, view.choices.map((c, i) =>
      h("button", { type: "button", "aria-pressed": String(i === index), onclick: () => on.choose(i) }, h("b", {}, `${c.name}, ${c.total}`), h("span", {}, c.title)))),
    view.rows && h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, h("span", {}, "")), h("th", { scope: "col" }, "Now"), h("th", { scope: "col" }, "After"))),
      h("tbody", {}, view.rows.map((r) => h("tr", {}, h("th", { scope: "row" }, r.label), h("td", {}, r.before), h("td", { class: r.changed && "changed" }, r.after))))),
    view.vendors.map(vendorRow),
    notes(view.notes),
    h("div", { class: "total" }, h("div", {}, h("b", { class: "num" }, view.total), view.delta && h("p", { class: "fine" }, view.delta)), h("span", {}, view.headroom)),
    name && h("div", { class: "field" }, h("label", { for: "event-name" }, "Event name"), name),
    h("div", { class: "actions" },
      button(isChange ? "Approve and update all" : "Confirm and book all", () => on.approve(name ? name.value.trim() || "New Event" : plan.request.eventName), "primary"),
      button(isChange ? "Keep original event" : "Adjust request", isChange ? on.dismiss : on.adjust)));
}

function conflictCard({ plan }, on) {
  const { request, blockers, offers } = plan;
  return h("div", { class: "card bad" },
    heading("This can't be booked as asked", `${longDate(request.date)}, ${timeRange(request.startMin, request.endMin)}, ${request.headcount} guests. Nothing has been changed.`),
    blockers.map((b) => h("div", { class: "row", style: tone(b.vendor) }, h("p", { class: "who" }, VENDORS[b.vendor].name), h("p", {}, b.text))),
    offers.length > 0 && h("div", { class: "offers" }, h("h3", {}, "What would work"), offers.map((o) =>
      h("button", { type: "button", onclick: () => on.tryRequest(o.request) }, h("b", {}, o.label), h("span", {}, o.detail)))),
    h("div", { class: "actions" }, button("Change my request", on.adjust)));
}

function cancelCard({ event, lines }, on) {
  const refund = lines.reduce((n, l) => n + l.refundInr, 0);
  const fee = lines.reduce((n, l) => n + l.feeInr, 0);
  return h("div", { class: "card bad" },
    heading(`Cancel ${event.eventName}?`, "Nothing is cancelled until you confirm."),
    lines.map((l) => h("div", { class: "row", style: tone(l.vendor) },
      h("p", { class: "who" }, VENDORS[l.vendor].name), h("p", { class: "fine" }, l.note),
      h("div", { class: "lines" },
        h("div", {}, h("span", {}, "You lose"), h("span", { class: "num" }, inr(l.feeInr))),
        h("div", {}, h("span", {}, "You get back"), h("span", { class: "num" }, inr(l.refundInr)))))),
    h("div", { class: "total" }, h("div", {}, h("b", { class: "num" }, `${inr(refund)} back`)), h("span", {}, `${inr(fee)} in fees`)),
    h("div", { class: "actions" }, button("Cancel this event", on.confirmCancel, "danger"), button("Keep it", on.dismiss)));
}

function doneCard({ title, event, links }, on) {
  return h("div", { class: "card good" },
    heading(title, `${event.eventName} is saved as ${event.id}.`),
    links.map((l) => h("div", { class: "row", style: tone(l.vendor) },
      h("p", { class: "who" }, `${VENDORS[l.vendor].name}, ${l.id}`),
      h("a", { href: l.href, target: "_blank", rel: "noopener" }, `Check it on the ${VENDORS[l.vendor].kind.toLowerCase()} site ↗`))),
    h("div", { class: "actions" }, button("Done", on.dismiss)));
}

const messageCard = ({ title, text }, on) => h("div", { class: "card bad" }, heading(title), h("p", {}, text), h("div", { class: "actions" }, button("Close", on.dismiss)));

const CARDS = { plan: planCard, conflict: conflictCard, cancel: cancelCard, done: doneCard, message: messageCard };
export const renderCard = (card, on) => CARDS[card.type](card, on);
