import { h, $ } from "./shared/dom.js";
import { clock, inr, longDate } from "./shared/time.js";
import { mountFaults, keepFresh } from "./shared/vendor-page.js";
import { api } from "./api-client.js";
import { createCateringActions } from "./site-actions.js";
import { POLICIES, TIER_DETAILS } from "./policies.js";

const actions = createCateringActions({ api });

let shown = "";
async function refresh() {
  const state = await api.getState();
  const text = JSON.stringify(state);
  if (text === shown) return;
  const first = !shown;
  shown = text;
  const { tiers, orders } = state;
  const tierName = (id) => tiers.find((t) => t.id === id)?.name ?? id;

  $("#menu-list").replaceChildren(...tiers.map((t) => h("article", { class: "menu" },
    h("div", {}, h("h3", {}, t.name), h("p", {}, TIER_DETAILS[t.id])),
    h("p", { class: "price num" }, h("b", {}, inr(t.pricePerPlate)), `a plate, from ${t.minPlates}`, t.bulkThreshold && h("br"), t.bulkThreshold && `${inr(t.bulkPricePerPlate)} from ${t.bulkThreshold}`))));

  const select = $("#tier-select"), chosen = select.value;
  select.replaceChildren(...tiers.map((t) => h("option", { value: t.id }, t.name)));
  select.value = chosen || "working-buffet";

  $("#orders").replaceChildren(...orders.map((o) => h("article", { id: o.id, class: `ticket ${o.status === "CANCELLED" ? "off" : ""} ${location.hash === `#${o.id}` ? "target" : ""}` },
    h("p", {}, o.id),
    h("div", {}, h("p", {}, o.eventName), h("p", { class: "num" }, `${o.plates} × ${tierName(o.tierId)}`), h("p", {}, `${longDate(o.date)}, delivered ${clock(o.deliveryMin)}`)),
    h("div", { class: "right" }, h("p", { class: "num" }, inr(o.totalInr)), h("p", {}, o.status === "CANCELLED" ? "Cancelled" : "Confirmed")))));
  if (first && /^#CAT-\d+$/.test(location.hash)) $(location.hash)?.scrollIntoView({ block: "center" });
}

const say = (...content) => $("#quote").replaceChildren(...content);

$("#ordering").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = Object.fromEntries(new FormData(e.target));
  const [hour, min] = form.delivery.split(":").map(Number);
  const draft = { tierId: form.tierId, date: form.date, deliveryMin: hour * 60 + min, plates: Number(form.plates) };
  try {
    const quote = await actions.quote_event(draft);
    if (!quote.ok) return say(h("p", { class: "bad" }, quote.reason));
    const key = crypto.randomUUID();
    const order = h("button", { type: "button", onclick: async () => {
      order.disabled = true;
      try {
        const result = await actions.create_order({ ...draft, eventName: form.eventName, expectedTotalInr: quote.totalInr, idempotencyKey: key });
        say(h("p", { class: result.ok ? "" : "bad" }, result.ok ? `Ordered. Your reference is ${result.order.id}.` : result.reason));
        update();
      } catch {
        // The key makes pressing the button again safe: it can't order twice.
        order.disabled = false;
        order.textContent = "No clear answer. Try again";
      }
    } }, `Order for ${inr(quote.totalInr)}`);
    say(...quote.items.map((i) => h("div", { class: "line" }, h("span", {}, i.label), h("span", { class: "num" }, inr(i.amountInr)))),
      h("div", { class: "line sum" }, h("span", {}, "Total"), h("span", { class: "num" }, inr(quote.totalInr))),
      ...quote.notes.map((n) => h("p", {}, n)),
      ...(quote.cheaperPlates ? [h("p", { class: "tip" }, `Ordering ${quote.cheaperPlates} plates would cost less, because it reaches the bulk price.`)] : []), order);
  } catch {
    say(h("p", { class: "bad" }, "Can't reach the order server. Try again in a moment."));
  }
});
$("#ordering").addEventListener("input", () => say());

$("#policies").replaceChildren(...POLICIES.flatMap(([name, text]) => [h("dt", {}, name), h("dd", {}, text)]));
mountFaults();
const update = keepFresh(refresh);
