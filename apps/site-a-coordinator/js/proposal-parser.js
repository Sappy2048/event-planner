// Turns events and plans into the words the page says. No page code in here.
import { inr, longDate, shortDate, shortRange } from "./shared/time.js";

export const VENDORS = { venue: { name: "MetroSpace Venues", kind: "Room" }, catering: { name: "Saffron & Spice", kind: "Food" }, coord: { name: "Coordinator" } };
const FOOD = { "working-buffet": "Hot buffet", "snack-box": "Snack boxes", "premium-plated": "Plated meal" };
export const food = (tierId, fallback) => FOOD[tierId] ?? fallback;
export const weekday = (date) => longDate(date).split(" ")[0];

/** What is booked now, in the same shape as a draft. */
export const eventFacts = (event, details) => ({
  date: event.date, startMin: event.startMin, endMin: event.endMin, headcount: event.headcount, totalInr: event.totalInr,
  roomId: details?.booking?.roomId, room: details?.roomName, tierId: details?.order?.tierId, plates: details?.order?.plates,
});

/** Rows for the before-and-after table: { label, was, now, changed }. */
export function compare(now, was) {
  const words = (x) => ({
    When: `${shortDate(x.date)}, ${shortRange(x.startMin, x.endMin)}`,
    People: String(x.headcount),
    Room: x.room,
    Food: x.tierId && `${food(x.tierId)}, ${x.plates} plates`,
    Total: x.totalInr == null ? null : inr(x.totalInr),
  });
  const next = words(now), old = was && words(was);
  return Object.keys(next).filter((k) => next[k] || old?.[k]).map((label) => ({ label, now: next[label] ?? "Not available", was: old?.[label], changed: !!old && old[label] !== next[label] }));
}

const isWarning = (note) => /Check with them|semi-covered/.test(note);
export const optionNotes = ({ room, menu }) => [...(room?.quote.notes ?? []), ...(menu?.quote.notes ?? [])].sort((a, b) => isWarning(b) - isWarning(a));

/** The agent's answer when it found a plan. */
export function answerView({ request, options }) {
  const [best] = options;
  const why = optionNotes(best);
  const had = request.current?.order?.tierId;
  if (had && best.menu && best.menu.id !== had && !request.menu) why.unshift(`${food(had)} doesn't fit the budget, so this has ${food(best.menu.id).toLowerCase()}.`);
  if (best.menu?.extraPlates) why.unshift(`${best.menu.args.plates} plates cost less than ${request.headcount}, because of the bulk price.`);
  return {
    title: `${weekday(request.date)} works.`,
    why: why.slice(0, 3),
    choices: options.map((o) => ({
      name: [o.room?.name, o.menu && `${food(o.menu.id, o.menu.name)}${o.menu.extraPlates ? `, ${o.menu.args.plates} plates` : ""}`].filter(Boolean).join(" + "),
      total: inr(o.totalInr), pick: { roomId: o.room?.id ?? null, tierId: o.menu?.id ?? null, bulk: !!o.menu?.extraPlates },
    })),
  };
}
