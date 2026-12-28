// Draws everything except the decision cards.
import { h } from "../shared/dom.js";
import { inr, longDate, shortDate, timeRange } from "../shared/time.js";
import { VENDORS } from "../proposal-parser.js";

const badge = (status) => h("span", { class: status === "CANCELLED" ? "badge off" : "badge" }, status === "CANCELLED" ? "Cancelled" : "Confirmed");

export function renderEvents({ events, selectedId, busy }, on) {
  if (!events.length) return [h("p", { class: "fine" }, "No events yet.")];
  return events.map((e) => h("button", { type: "button", class: "event", "aria-current": String(e.id === selectedId), disabled: busy, onclick: () => on.select(e.id) },
    h("b", {}, e.eventName),
    h("span", { class: "num" }, `${shortDate(e.date)}, ${e.headcount} guests, ${inr(e.totalInr)}`),
    badge(e.status)));
}

export function renderVendors({ needs, selectedId, busy }, links, on) {
  return ["venue", "catering"].map((id) => {
    const { name, kind, tone } = VENDORS[id];
    // The switches choose what a new event needs. An existing event keeps its vendors.
    const box = h("input", { type: "checkbox", disabled: busy || !!selectedId, onchange: (e) => on.need(id, e.target.checked) });
    box.checked = needs[id];
    return h("div", { class: "vendor", style: { "--tone": tone } },
      selectedId ? h("b", {}, name) : h("label", {}, box, name),
      h("a", { href: links[id], target: "_blank", rel: "noopener" }, `Open ${kind.toLowerCase()} site ↗`));
  });
}

export function renderContext({ events, selectedId, details, busy }, on) {
  const event = events.find((e) => e.id === selectedId);
  if (!event) {
    return h("div", { class: "context" }, h("h2", {}, "Plan a new event"), h("p", {}, "Say the day, time, guests, food and budget. You approve before anything is booked."));
  }
  const live = event.status === "CONFIRMED";
  return h("div", { class: "context" },
    h("h2", {}, event.eventName),
    h("p", {}, `${longDate(event.date)}, ${timeRange(event.startMin, event.endMin)}, ${event.headcount} guests, ${inr(event.totalInr)}. `, badge(event.status)),
    details?.booking && h("div", { class: "row", style: { "--tone": VENDORS.venue.tone } }, h("p", {}, h("b", {}, details.roomName), `, ${details.booking.id}, ${inr(details.booking.totalInr)}`)),
    details?.order && h("div", { class: "row", style: { "--tone": VENDORS.catering.tone } }, h("p", {}, h("b", {}, `${details.order.plates} × ${details.tierName}`), `, ${details.order.id}, ${inr(details.order.totalInr)}`)),
    live && h("button", { type: "button", class: "quiet", disabled: busy, onclick: on.startCancel }, "Cancel this event"));
}

export function renderPresets(presets, { busy }, on) {
  return presets.map((p) => h("button", { type: "button", disabled: busy, onclick: () => on.preset(p) }, h("b", {}, p.label), h("span", {}, p.hint)));
}

export function renderSteps({ steps, canStop }, on) {
  return [
    h("ul", {}, steps.map((s) => h("li", { class: !s.outcome && "waiting", style: { "--tone": VENDORS[s.vendor].tone } },
      h("span", {}, s.label, s.outcome && h("em", {}, `. ${s.outcome}.`))))),
    canStop && h("button", { type: "button", onclick: on.stop }, "Stop"),
  ].filter(Boolean);
}
