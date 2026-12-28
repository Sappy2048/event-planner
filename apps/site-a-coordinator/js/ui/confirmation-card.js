// The panel beside the picture: what is booked, what would change, what it costs, and the
// one button that makes it real. Nothing is written until that button is pressed.
import { h } from "../shared/dom.js";
import { inr } from "../shared/time.js";
import { VENDORS, compare, food } from "../proposal-parser.js";

const go = (label, onclick, more = {}) => h("button", { type: "button", class: "go", "data-k": "go", onclick, ...more }, label);
const link = (label, onclick) => h("button", { type: "button", class: "link", "data-k": label, onclick }, label);
export const feed = (steps) => h("ol", { class: "feed" }, steps.map((s) => h("li", { class: s.outcome && "done" }, h("b", {}, VENDORS[s.vendor].name), ` ${s.label}`, s.outcome && h("span", {}, s.outcome))));

const verify = ({ event, links }) => h("p", { class: "verify" }, [["venue", event.venueBookingId], ["catering", event.cateringOrderId]].filter(([, id]) => id)
  .map(([vendor, id]) => h("a", { href: `${links[vendor]}#${id}`, target: "_blank", rel: "noopener", "data-k": id }, `${VENDORS[vendor].kind} ${id} ↗`)));

function cancelPanel({ event, cancelling }, on) {
  const { lines } = cancelling;
  const sum = (k) => lines.reduce((n, l) => n + l[k], 0);
  return [
    h("h1", {}, `Cancel ${event.eventName}?`),
    h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, "Fee"), h("th", {}, "You get back"))), h("tbody", {},
      lines.map((l) => h("tr", {}, h("th", {}, VENDORS[l.vendor].name, h("small", {}, l.note)), h("td", {}, inr(l.feeInr)), h("td", {}, inr(l.refundInr)))),
      h("tr", { class: "sum" }, h("th", {}, "Total"), h("td", {}, inr(sum("feeInr"))), h("td", {}, inr(sum("refundInr")))))),
    h("div", { class: "doors" }, go("Cancel both bookings", on.confirmCancel, { class: "go stop" }), link("Keep the event", on.keep)),
  ];
}

export function renderPanel(now, on) {
  const { event, booked, draft, busy, steps, notice, cancelling, changed, problems, option, totalInr, fresh, priceError } = now;
  const note = notice && h("p", { class: notice.bad ? "notice bad" : "notice", role: "status" }, notice.text);
  if (busy === "writing") return [h("h1", {}, "Sorting it out…"), feed(steps)];
  if (cancelling) return cancelPanel(now, on);
  if (event?.status === "CANCELLED") {
    return [h("h1", {}, event.eventName), note, h("p", {}, "This event is cancelled."), verify(now), h("div", { class: "doors" }, go("Plan it again", on.copyAsNew))];
  }
  const editing = !!event && changed;
  const rows = compare(now.now, editing ? booked : null).filter((r) => r.label !== "Total");
  const delta = editing && totalInr != null ? totalInr - event.totalInr : 0;
  const parts = [draft.needs.venue && "room", draft.needs.catering && "food"].filter(Boolean).join(" and ");
  return [
    event && h("h1", {}, event.eventName),
    note,
    h("table", { class: editing ? "diff" : "" },
      editing && h("thead", {}, h("tr", {}, h("th", {}, h("span", { class: "unseen" }, "Detail")), h("th", {}, "Booked"), h("th", {}, "Your change"))),
      h("tbody", {}, rows.map((r) => h("tr", { class: r.changed && "changed" }, h("th", {}, r.label), editing && h("td", {}, r.was), h("td", {}, r.now))))),
    problems.map((p) => h("div", { class: "problem", role: "status" }, h("p", {}, p.text),
      p.fixes.length > 0 && h("div", { class: "chips" }, p.fixes.map((f) => h("button", { type: "button", "data-k": `fix-${f.id}`, onclick: () => on.edit({ [p.part]: f.id }) }, `Use ${p.part === "tierId" ? food(f.id, f.name).toLowerCase() : f.name}, ${inr(f.quote.totalInr)}`))))),
    priceError && h("div", { class: "problem" }, h("p", {}, priceError), h("div", { class: "chips" }, h("button", { type: "button", onclick: on.reprice }, "Try again"))),
    h("div", { class: "deal" },
      h("div", {}, h("p", { class: `price ${fresh || !changed ? "" : "waiting"}` }, totalInr == null ? (problems.length || priceError ? "—" : "…") : inr(totalInr)),
        h("p", { class: "quiet" }, !changed ? "Booked and confirmed" : editing ? (totalInr == null ? "" : delta ? `${inr(Math.abs(delta))} ${delta > 0 ? "more" : "less"} than now` : "Same price as now") : "Nothing is booked yet")),
      changed && go(event ? "Approve the change" : `Book ${parts || "it"}`, on.approve, { disabled: !option || !!busy })),
    event && !changed && verify(now),
    h("div", { class: "doors small" },
      changed && (event || now.drafts.new) && link(event ? "Keep it as booked" : "Clear and start again", on.dropDraft),
      event && !changed && link(busy === "checking" ? "Asking about fees…" : "Cancel this event", on.startCancel)),
  ];
}
