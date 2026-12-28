// Saffron & Spice's published rules and prices. No page or network code in here.
import { hoursUntil, hoursBetween, inr } from "./shared/time.js";

export const POLICIES = [
  ["Hot food setup", "Buffets and plated meals arrive 30 minutes before serving so we can set up. Snack boxes are dropped off and need no setup."],
  ["Kitchen hours", "Hot deliveries start at 12:30 PM on Sundays. On Fridays the last hot delivery leaves at 8:30 PM."],
  ["Bulk price", "The buffet drops from ₹450 to ₹360 a plate for the whole order once you reach 65 plates."],
  ["Late headcount changes", "Raising an order by more than 50% less than 72 hours before delivery adds a ₹2,000 rush fee. We waive it at 65 plates or more."],
  ["Moving the date", "Free when the new slot is within 48 hours of the original and the order value does not drop. Ask us about anything else."],
  ["Cancellation", "Cancelling less than 48 hours before delivery costs 20% of the order. Earlier cancellations are free."],
];
export const POLICY_TEXT = POLICIES.map(([name, text]) => `${name}: ${text}`).join("\n");

export const TIER_DETAILS = {
  "snack-box": "Two savouries, a sweet and a drink, boxed per guest.",
  "working-buffet": "Two mains, rice, breads, salad and dessert on a hot counter.",
  "premium-plated": "Three courses served at the table by our staff.",
};

const RUSH = 2000;
const RUSH_FREE_PLATES = 65;
const unitPrice = (tier, plates) => (tier.bulkThreshold && plates >= tier.bulkThreshold ? tier.bulkPricePerPlate : tier.pricePerPlate);

export function quoteMenu({ tiers }, draft, existing = null) {
  const tier = tiers.find((t) => t.id === draft.tierId);
  const { plates } = draft;
  // Nothing about the food is changing, so what was agreed (fees included) still stands.
  if (existing && ["tierId", "date", "deliveryMin", "plates"].every((k) => existing[k] === draft[k])) {
    return { items: [{ label: `${tier.name}, ${plates} plates, as booked`, amountInr: existing.totalInr }], notes: [], totalInr: existing.totalInr, cheaperPlates: null };
  }
  const unit = unitPrice(tier, plates);
  const items = [{ label: `${tier.name}, ${plates} × ${inr(unit)}`, amountInr: plates * unit }];
  const notes = [];
  if (unit !== tier.pricePerPlate) notes.push(`${plates} plates reaches the bulk price of ${inr(unit)} instead of ${inr(tier.pricePerPlate)}.`);

  if (existing) {
    if (plates > existing.plates * 1.5 && hoursUntil(existing.date, existing.deliveryMin) < 72) {
      if (plates >= RUSH_FREE_PLATES) {
        notes.push(`The ${inr(RUSH)} rush fee for a late headcount rise is waived at ${RUSH_FREE_PLATES} plates or more.`);
      } else {
        items.push({ label: "Rush fee", amountInr: RUSH });
        notes.push(`Going from ${existing.plates} to ${plates} plates this late adds a ${inr(RUSH)} rush fee.`);
      }
    }
    const moved = existing.date !== draft.date || existing.deliveryMin !== draft.deliveryMin;
    const shift = Math.abs(hoursBetween({ date: existing.date, min: existing.deliveryMin }, { date: draft.date, min: draft.deliveryMin }));
    if (moved && (shift > 48 || plates * unit < existing.totalInr)) {
      notes.push("This move falls outside the caterer's free-move rule, and they publish no price for it. Check with them before you rely on this total.");
    }
  }

  const totalInr = items.reduce((sum, i) => sum + i.amountInr, 0);
  // Sometimes a slightly bigger order costs less than the one asked for.
  let cheaperPlates = null;
  if (tier.bulkThreshold && plates < tier.bulkThreshold && tier.bulkThreshold * tier.bulkPricePerPlate < totalInr) cheaperPlates = tier.bulkThreshold;
  return { items, notes, totalInr, cheaperPlates };
}

export function quoteCancel(order) {
  const feeInr = hoursUntil(order.date, order.deliveryMin) < 48 ? Math.round(order.totalInr * 0.2) : 0;
  return { feeInr, refundInr: order.totalInr - feeInr, note: feeInr ? "20% fee, less than 48 hours before delivery" : "Free, more than 48 hours before delivery" };
}
