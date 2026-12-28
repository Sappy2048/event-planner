import { h, $ } from "./shared/dom.js";
import { clock, inr, longDate } from "./shared/time.js";
import { mountFaults, keepFresh } from "./shared/vendor-page.js";
import { api } from "./api-client.js";
import { createCateringActions } from "./site-actions.js";
import { POLICIES, TIER_DETAILS } from "./policies.js";
import { drawDish } from "./shared/dishes.js";

const DATES = ["2027-01-15", "2027-01-16", "2027-01-17"];
const TIMES = [570, 690, 750, 810, 930, 1050, 1230, 1260];
const actions = createCateringActions({ api });
// The full menu names are for the records. These are for people choosing lunch.
const SHORT = { "snack-box": "Snack box", "working-buffet": "Hot buffet", "premium-plated": "Plated meal" };
const short = (tier) => SHORT[tier?.id] ?? tier?.name;
const brief = (min) => clock(min).replace(":00", "");

const pick = { tierId: "working-buffet", date: "2027-01-17", deliveryMin: 810, plates: 60 };
let tiers = [], eventName = "", served = "", turn = 0;
const option = (label, chosen, onclick, more) => h("button", { type: "button", "aria-pressed": String(chosen), onclick, ...more }, label);

/** Redraw the choices, then price them with the same actions an agent would use. */
async function choose(change = {}) {
  Object.assign(pick, change);
  const tier = tiers.find((t) => t.id === pick.tierId);
  pick.plates = Math.max(pick.plates, tier.minPlates);
  const focus = document.activeElement?.closest?.(".menus, .pills, .tip") && document.activeElement.textContent;

  if (served !== tier.id) $("#dish").replaceChildren(drawDish(tier.id));
  served = tier.id;
  $("#menus").replaceChildren(...tiers.map((t) => option([drawDish(t.id), short(t)], t.id === tier.id, () => choose({ tierId: t.id }))));
  $("#menu-name").textContent = short(tier);
  $("#menu-blurb").textContent = TIER_DETAILS[tier.id] ?? "";
  $("#plates").min = tier.minPlates;
  $("#plates").value = pick.plates;
  $("#plate-count").textContent = pick.plates;
  const bulk = tier.bulkThreshold && pick.plates >= tier.bulkThreshold;
  $("#unit").textContent = inr(bulk ? tier.bulkPricePerPlate : tier.pricePerPlate);
  $("#dates").replaceChildren(...DATES.map((d) => option(longDate(d).replace(" January", ""), d === pick.date, () => choose({ date: d }))));

  const mine = ++turn;
  try {
    const slots = await Promise.all(TIMES.map(async (deliveryMin) => ({ deliveryMin, ok: (await actions.quote_event({ ...pick, deliveryMin })).ok })));
    const quote = await actions.quote_event(pick);
    if (mine !== turn) return; // a newer choice has been made since
    $("#times").replaceChildren(...slots.map(({ deliveryMin, ok }) => option(brief(deliveryMin), deliveryMin === pick.deliveryMin, () => choose({ deliveryMin }), { disabled: !ok, title: ok ? null : "The kitchen can't deliver hot food then" })));
    $("#tip").replaceChildren(...(quote.cheaperPlates
      ? [h("button", { type: "button", onclick: () => choose({ plates: quote.cheaperPlates }) }, `Take ${quote.cheaperPlates} plates`), " and pay less. The price drops there."]
      : [bulk ? `Bulk price. You save ${inr(tier.pricePerPlate - tier.bulkPricePerPlate)} on every plate.` : ""]));
    showQuote(quote);
  } catch {
    if (mine === turn) $("#quote").replaceChildren(h("p", { class: "bad" }, "Can't reach the kitchen. Try again in a moment."));
  }
  if (focus) [...document.querySelectorAll(".menus button, .pills button")].find((b) => b.textContent === focus)?.focus();
}

function showQuote(quote) {
  if (!quote.ok) return $("#quote").replaceChildren(h("p", { class: "bad" }, quote.reason));
  const key = crypto.randomUUID();
  const wanted = { ...pick };
  const name = h("input", { class: "name", maxlength: 60, placeholder: "What's the occasion?", "aria-label": "Event name", value: eventName, oninput: (e) => { eventName = e.target.value; } });
  const order = h("button", { type: "button", class: "go", onclick: async () => {
    if (!eventName.trim()) return name.focus();
    order.disabled = true;
    try {
      const result = await actions.create_order({ ...wanted, eventName: eventName.trim(), expectedTotalInr: quote.totalInr, idempotencyKey: key });
      turn++;
      $("#quote").replaceChildren(h("p", { class: result.ok ? "great" : "bad" }, result.ok ? `We're on it. ${result.order.id}.` : result.reason));
      update();
    } catch {
      // The key makes pressing the button again safe: it can't order twice.
      order.disabled = false;
      order.textContent = "No clear answer. Try again";
    }
  } }, `Order for ${inr(quote.totalInr)}`);
  $("#quote").replaceChildren(name, order);
}

let shown = "";
async function refresh() {
  const state = await api.getState();
  const text = JSON.stringify(state);
  if (text === shown) return;
  const first = !shown;
  shown = text;
  ({ tiers } = state);
  $("#orders").replaceChildren(...state.orders.map((o) => h("article", { id: o.id, class: `ticket ${o.status === "CANCELLED" ? "off" : ""} ${location.hash === `#${o.id}` ? "target" : ""}` },
    h("h3", {}, o.eventName), h("p", { class: "big" }, `${o.plates} × ${short(tiers.find((t) => t.id === o.tierId)) ?? o.tierId}`),
    h("p", {}, `${longDate(o.date)}, ${brief(o.deliveryMin)}`), h("p", {}, `${o.id}, ${inr(o.totalInr)}, ${o.status === "CANCELLED" ? "cancelled" : "confirmed"}`))));
  if (first) {
    await choose();
    if (/^#CAT-\d+$/.test(location.hash)) $(location.hash)?.scrollIntoView({ block: "center" });
  }
}

$("#plates").addEventListener("input", (e) => choose({ plates: Number(e.target.value) }));
$("#ordering").addEventListener("submit", (e) => { e.preventDefault(); $("#quote .go")?.click(); });
$("#policies").replaceChildren(...POLICIES.map(([name, text]) => h("div", {}, h("dt", {}, name), h("dd", {}, text))));
mountFaults();
const update = keepFresh(refresh);
