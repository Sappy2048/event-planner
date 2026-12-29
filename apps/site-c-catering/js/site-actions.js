// What an agent, the coordinator site, or this page's own buttons can do here.
// Every action returns { ok: true, ... } or { ok: false, reason }. A thrown error means
// the outcome is unknown.
import { validateCateringOrder } from "./shared/validators.js";
import { ApiRefusal } from "./shared/state-api.js";
import { isDate, isMinute, inr } from "./shared/time.js";
import { withFaults, NO_FAULTS } from "./shared/faults.js";
import { quoteMenu, quoteCancel, POLICY_TEXT } from "./policies.js";

const no = (reason, extra) => ({ ok: false, reason, ...extra });

function badInput({ date, deliveryMin, plates }) {
  if (!isDate(date)) return "Give the date as YYYY-MM-DD.";
  if (!isMinute(deliveryMin)) return "Give a delivery time.";
  if (!Number.isInteger(plates) || plates < 1) return "Give the number of plates as a whole number.";
  return null;
}
/** The API's reasons, reworded for people. */
function explain(check, state, { tierId, plates }) {
  const tier = state.tiers.find((t) => t.id === tierId);
  if (check.error === "SUNDAY_WINDOW_VIOLATION") return "Hot food can't arrive before 12:30 PM on a Sunday.";
  if (check.error === "FRIDAY_CUTOFF_VIOLATION") return "Hot food can't arrive after 8:30 PM on a Friday.";
  if (check.error === "BELOW_MIN_PLATES") return `${tier.name} starts at ${tier.minPlates} plates, and this is ${plates}.`;
  return check.message;
}
const pick = ({ tierId, date, deliveryMin, plates }) => ({ tierId, date, deliveryMin, plates });

export function createCateringActions({ api, getFaults = () => NO_FAULTS }) {
  const undo = new Map();

  async function write(run) {
    try {
      return { ok: true, order: (await run()).record };
    } catch (error) {
      if (error instanceof ApiRefusal) return no(error.message, { code: error.code });
      throw error;
    }
  }

  async function assess(args, existingId) {
    const problem = badInput(args);
    if (problem) return no(problem);
    const state = await api.getState();
    const existing = existingId ? state.orders.find((o) => o.id === existingId) : null;
    if (existingId && existing?.status !== "CONFIRMED") return no(`There is no confirmed order ${existingId}.`);
    const check = validateCateringOrder(state, args);
    if (!check.ok) return no(explain(check, state, args), { code: check.error });
    return { ok: true, existing, ...quoteMenu(state, args, existing) };
  }

  const reads = {
    /** How this site introduces itself to a site that connects to it. */
    async get_site_info() {
      const { tiers } = await api.getState();
      return {
        ok: true, name: "Saffron & Spice Catering", about: "Food for events, priced by the plate", icon: "/icon.svg",
        offers: tiers.map((t) => t.name),
        can: ["Check which menus can be delivered", "Give a price", "Order, change or cancel food"],
      };
    },
    /** serveMin is when guests eat. Hot menus are delivered 30 minutes earlier. */
    async check_menu_availability({ date, serveMin, plates }) {
      const problem = badInput({ date, deliveryMin: serveMin, plates });
      if (problem) return no(problem);
      const state = await api.getState();
      return {
        ok: true,
        tiers: state.tiers.map((tier) => {
          const deliveryMin = tier.hotSetupRequired ? serveMin - 30 : serveMin;
          const draft = { tierId: tier.id, date, deliveryMin, plates };
          const check = deliveryMin < 0 ? { ok: false, message: "Hot food needs 30 minutes to set up." } : validateCateringOrder(state, draft);
          return { id: tier.id, name: tier.name, hot: tier.hotSetupRequired, deliveryMin, available: check.ok, code: check.error, reason: check.ok ? undefined : check.error ? explain(check, state, draft) : check.message };
        }),
      };
    },
    /** The hours hot food can arrive on a day, found by asking the same rules an order faces. */
    async get_day({ date }) {
      if (!isDate(date)) return no("Give the date as YYYY-MM-DD.");
      const state = await api.getState();
      const hot = state.tiers.find((t) => t.hotSetupRequired);
      const open = [];
      for (let min = 0; min <= 1440; min += 30) if (validateCateringOrder(state, { tierId: hot.id, date, deliveryMin: min, plates: hot.minPlates }).ok) open.push(min);
      return { ok: true, hotFromMin: open[0], hotUntilMin: open.at(-1) };
    },
    async quote_event({ existingOrderId, ...args }) {
      const { existing, ...quote } = await assess(args, existingOrderId);
      return quote;
    },
    async get_order({ id }) {
      const state = await api.getState();
      const order = state.orders.find((o) => o.id === id);
      if (!order) return no(`There is no order ${id}.`);
      return { ok: true, order, tierName: state.tiers.find((t) => t.id === order.tierId).name };
    },
    async quote_cancellation({ id }) {
      const order = (await api.getState()).orders.find((o) => o.id === id);
      if (order?.status !== "CONFIRMED") return no(`There is no confirmed order ${id}.`);
      return { ok: true, ...quoteCancel(order) };
    },
  };

  const writes = {
    async create_order({ eventName, expectedTotalInr, idempotencyKey, ...args }) {
      const quote = await assess(args);
      if (!quote.ok) return quote;
      if (quote.totalInr !== expectedTotalInr) return no(`The price is now ${inr(quote.totalInr)}, not the amount you approved.`);
      const name = String(eventName || "Private event").slice(0, 80);
      const result = await write(() => api.createRecord({ eventName: name, ...pick(args), totalInr: quote.totalInr, idempotencyKey }));
      if (result.ok) undo.set(result.order.id, () => api.cancelRecord(result.order.id));
      return result;
    },
    async reschedule_order({ id, expectedTotalInr, ...args }) {
      const quote = await assess(args, id);
      if (!quote.ok) return quote;
      if (quote.totalInr !== expectedTotalInr) return no(`The price is now ${inr(quote.totalInr)}, not the amount you approved.`);
      const result = await write(() => api.updateRecord(id, { ...pick(args), totalInr: quote.totalInr }));
      if (result.ok) undo.set(id, () => api.updateRecord(id, { ...pick(quote.existing), totalInr: quote.existing.totalInr }));
      return result;
    },
    async cancel_order({ id }) {
      const result = await write(() => api.cancelRecord(id));
      if (result.ok) undo.set(id, () => api.updateRecord(id, { status: "CONFIRMED" }));
      return result;
    },
    /** Reverse the last change made here, when another vendor could not go ahead. */
    async undo_change({ id }) {
      if (!undo.has(id)) return no(`There is no recent change to ${id} to undo.`);
      const result = await write(undo.get(id));
      if (result.ok) undo.delete(id);
      return result;
    },
  };

  return { ...withFaults(reads, getFaults, POLICY_TEXT), ...writes };
}
