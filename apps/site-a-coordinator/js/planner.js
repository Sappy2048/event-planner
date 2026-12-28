// Combines the vendors' answers into one plan. Vendors own their prices and rules; this
// file only asks, adds up and chooses. No page or network code in here.
import { clock, inr, longDate } from "./shared/time.js";

const sum = (list) => list.reduce((total, n) => total + n, 0);
const better = (a, b) => {
  const i = a.rank.findIndex((n, at) => n !== b.rank[at]);
  return i < 0 ? 0 : a.rank[i] - b.rank[i];
};

/**
 * Ask each vendor about one slot. Every room and menu comes back: { available, quote, args }
 * if it can be had, { reason } if it can't. `error` is set when a vendor refuses outright.
 */
export async function survey(request, { ask, onStep = () => {} }) {
  const { date, startMin, endMin, headcount, needs, event } = request;
  const found = { rooms: [], menus: [], roomError: null, menuError: null };

  if (needs.venue) {
    const step = onStep("venue", `Checking rooms for ${headcount} on ${longDate(date)}, ${clock(startMin)}`);
    const slot = { date, startMin, endMin, headcount };
    const answer = await ask("venue", "check_availability", { ...slot, ignoreBookingId: event?.venueBookingId });
    if (!answer.ok) found.roomError = answer.reason;
    else {
      found.rooms = await Promise.all(answer.rooms.map(async (room) => {
        if (!room.available) return room;
        const args = { ...slot, roomId: room.id };
        const quote = await ask("venue", "quote_event", { ...args, existingBookingId: event?.venueBookingId });
        return quote.ok ? { ...room, args, quote } : { ...room, available: false, reason: quote.reason };
      }));
    }
    const free = found.rooms.filter((r) => r.available).map((r) => r.name);
    step?.(free.length ? `${free.join(", ")} can take it` : "No room fits");
  }

  if (needs.catering) {
    const step = onStep("catering", `Checking menus and delivery for ${headcount} plates`);
    const answer = await ask("catering", "check_menu_availability", { date, serveMin: startMin, plates: headcount });
    if (!answer.ok) found.menuError = answer.reason;
    else {
      found.menus = await Promise.all(answer.tiers.map(async (tier) => {
        if (!tier.available) return tier;
        const args = { tierId: tier.id, date, deliveryMin: tier.deliveryMin, plates: headcount };
        const quote = await ask("catering", "quote_event", { ...args, existingOrderId: event?.cateringOrderId });
        if (!quote.ok) return { ...tier, available: false, reason: quote.reason };
        const menu = { ...tier, args, quote };
        if (quote.cheaperPlates) {
          const more = { ...args, plates: quote.cheaperPlates };
          const bulk = await ask("catering", "quote_event", { ...more, existingOrderId: event?.cateringOrderId });
          if (bulk.ok) menu.bulk = { ...tier, args: more, quote: bulk, extraPlates: quote.cheaperPlates - headcount };
        }
        return menu;
      }));
    }
    const free = found.menus.filter((m) => m.available).map((m) => m.name);
    step?.(free.length ? `${free.join(", ")} can be made` : "No menu fits");
  }
  return found;
}

/** Every combination the vendors allow, best first, plus the reasons others are out. */
async function search(request, tools) {
  const { needs, current } = request;
  const found = await survey(request, tools);
  const blockers = [];
  const block = (vendor, text) => text && blockers.push({ vendor, text });
  const rooms = needs.venue ? found.rooms.filter((r) => r.available) : [null];
  const menus = needs.catering ? found.menus.filter((m) => m.available).flatMap((m) => (m.bulk ? [m, m.bulk] : [m])) : [null];
  if (!rooms.length) [found.roomError, ...found.rooms.map((r) => r.reason)].forEach((text) => block("venue", text));
  const { menu } = request;
  const wanted = found.menus.filter((t) => (menu?.only ? t.id === menu.tierId : menu?.hot ? t.hot : true));
  block("catering", found.menuError);
  if (needs.catering && !wanted.some((t) => t.available)) wanted.forEach((t) => block("catering", t.reason));
  const earliestRefused = !wanted.some((t) => t.available) && wanted.some((t) => t.code === "SUNDAY_WINDOW_VIOLATION");

  const preferredTier = request.menu?.tierId ?? current?.order?.tierId;
  const all = rooms.flatMap((room) => menus.map((menu) => ({
    room, menu,
    totalInr: sum([room, menu].map((part) => part?.quote.totalInr ?? 0)),
    rank: [
      menu && preferredTier && menu.id !== preferredTier ? 1 : 0, // keep the menu they want
      menu?.extraPlates ? 1 : 0, // order for the real headcount
      room && current?.booking && room.id !== current.booking.roomId ? 1 : 0, // stay put if it still fits
      room?.semiCovered ? 1 : 0, // indoors first
    ],
  })));
  for (const option of all) option.rank.push(option.totalInr);
  const matching = all.filter(({ menu }) => !menu || !request.menu || (request.menu.only ? menu.id === request.menu.tierId : !request.menu.hot || menu.hot));
  return { all: all.sort(better), matching: matching.sort(better), blockers, earliestRefused };
}

const cheapest = (options) => options.reduce((low, o) => (!low || o.totalInr < low.totalInr ? o : low), null);
const describe = ({ room, menu }) => [room?.name, menu && `${menu.args.plates} × ${menu.name}`].filter(Boolean).join(" and ");

/** Changes that would make the request work, each one checked with the vendors. */
async function compromises(request, found, ask) {
  const tries = [];
  const add = (label, change) => tries.push({ label, request: { ...request, ...change } });
  if (found.matching.length) add("Raise the budget", {});
  if (found.earliestRefused && request.startMin < 780) {
    add("Start at 1:00 PM", { startMin: 780, endMin: 780 + request.endMin - request.startMin });
  }
  if (request.needs.catering && request.menu?.tierId !== "snack-box") add("Switch to snack boxes", { menu: { tierId: "snack-box", only: true } });
  if (request.needs.venue && request.headcount > 100) add("Cut to 100 guests", { headcount: 100 });
  if (found.blockers.some((b) => b.vendor === "venue") && request.headcount <= 100) {
    for (const startMin of [600, 840, 1080]) {
      if (startMin !== request.startMin) add(`Start at ${clock(startMin)}`, { startMin, endMin: startMin + request.endMin - request.startMin });
    }
  }
  const offers = [];
  for (const attempt of tries) {
    const best = cheapest((await search(attempt.request, { ask })).matching);
    if (!best) continue;
    const overBudget = request.budgetInr && best.totalInr > request.budgetInr;
    offers.push({
      label: overBudget && attempt.label === "Raise the budget" ? `Raise the budget to ${inr(best.totalInr)}` : attempt.label,
      room: best.room?.name, menu: best.menu?.name, totalInr: best.totalInr,
      picture: { roomId: best.room?.id, startMin: attempt.request.startMin, guests: attempt.request.headcount, tierId: best.menu?.id },
      request: { ...attempt.request, budgetInr: overBudget ? best.totalInr : request.budgetInr },
    });
    if (offers.length === 3) break;
  }
  return offers;
}

export async function makePlan(request, { ask, onStep }) {
  const found = await search(request, { ask, onStep });
  const step = onStep("coord", request.budgetInr ? `Fitting a plan under ${inr(request.budgetInr)}` : "Choosing the best plan");
  const fits = found.matching.filter((o) => !request.budgetInr || o.totalInr <= request.budgetInr);

  // With no menu named, a change may trade the current menu down to meet the budget.
  if (fits.length) {
    const best = fits[0];
    const cheaper = fits.filter((o) => o !== best && o.totalInr < best.totalInr && o.menu?.id === best.menu?.id);
    const sameRoom = cheaper.find((o) => o.room?.id === best.room?.id);
    const otherRoom = cheaper.find((o) => o.room?.id !== best.room?.id && !o.menu?.extraPlates);
    step?.(`${describe(best)}, ${inr(best.totalInr)}`);
    return { kind: "plan", request, options: [best, sameRoom, otherRoom].filter(Boolean) };
  }

  const blockers = [...found.blockers];
  const floor = cheapest(found.all);
  const low = floor && request.budgetInr && floor.totalInr > request.budgetInr ? floor : cheapest(found.matching);
  if (low) blockers.push({ vendor: "coord", text: `And ${inr(request.budgetInr)} isn't enough. ${request.headcount} people cost at least ${inr(low.totalInr)}${low === floor ? "" : " with that menu"}.`.replace(/^And /, blockers.length ? "And " : "") });
  step?.("Nothing fits. Looking for the nearest options");
  return { kind: "conflict", request, blockers: blockers.filter((b, i) => blockers.findIndex((x) => x.text === b.text) === i), offers: await compromises(request, found, ask) };
}
