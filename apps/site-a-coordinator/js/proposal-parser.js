// Turns events and plans into the words the page says. No page code in here.
import { inr, longDate, shortDate, shortRange } from "./shared/time.js";

export const VENDORS = { venue: { name: "MetroSpace Venues", kind: "room" }, catering: { name: "Saffron & Spice", kind: "food" } };
const FOOD = { "working-buffet": "a hot buffet", "snack-box": "snack boxes", "premium-plated": "a plated meal" };
export const food = (tierId, fallback) => FOOD[tierId] ?? fallback;
export const weekday = (date) => longDate(date).split(" ")[0];

/**
 * An event as one sentence, in pieces: [{ text, changed }]. `was` marks what is new.
 * An event has { date, startMin, endMin, headcount, room, tierId, tierName, plates }.
 */
export function sentence(e, was) {
  const piece = (text, old) => ({ text, changed: !!was && text !== old });
  const day = (x) => longDate(x.date), time = (x) => shortRange(x.startMin, x.endMin), people = (x) => `${x.headcount} people`;
  const menu = (x) => x.tierId && food(x.tierId, x.tierName);
  const parts = [piece(day(e), was && day(was)), { text: ", " }, piece(time(e), was && time(was)), { text: ". " }, piece(people(e), was && people(was))];
  if (e.room) parts.push({ text: " in " }, piece(e.room, was?.room));
  if (menu(e)) parts.push({ text: ", with " }, piece(menu(e), was && menu(was)));
  if (e.plates && e.plates !== e.headcount) parts.push({ text: ` (${e.plates} plates)` });
  parts.push({ text: "." });
  return parts;
}

export const eventFacts = (event, details) => ({
  ...event, room: details?.roomName, roomId: details?.booking?.roomId, tierId: details?.order?.tierId, tierName: details?.tierName, plates: details?.order?.plates,
});
export const optionFacts = ({ date, startMin, endMin, headcount }, { room, menu }) => ({
  date, startMin, endMin, headcount, room: room?.name, roomId: room?.id, tierId: menu?.id, tierName: menu?.name, plates: menu?.args.plates,
});

function choiceName(option, best, options) {
  if (option.menu?.extraPlates && option.room?.id === best.room?.id) return `Order ${option.menu.args.plates} plates`;
  return option.room?.name ?? options[0].menu?.name;
}

export function planView({ request, options }, index) {
  const option = options[index];
  const { room, menu } = option;
  const { event, current } = request;
  const now = event && eventFacts(event, current);
  const next = optionFacts(request, option);
  const parts = sentence(next, now);
  const notes = [...(room?.quote.notes ?? []), ...(menu?.quote.notes ?? [])];
  // Things to know before saying yes stay in view. The rest sits under "Why this price".
  const heads = [];
  if (now && menu && now.tierId && menu.id !== now.tierId && !request.menu) heads.push(`${food(now.tierId, now.tierName).replace(/^a /, "The ")} doesn't fit your budget, so this has ${food(menu.id, menu.name)}.`);
  if (menu?.extraPlates) heads.push(`${menu.args.plates} plates cost less than ${request.headcount}, because of the bulk price.`);
  if (room?.semiCovered) heads.push(`${room.name} is partly open to the weather.`);
  heads.push(...notes.filter((n) => /Check with them/.test(n)));

  const money = [];
  if (event) {
    const delta = option.totalInr - event.totalInr;
    money.push(delta === 0 ? "Same price as before" : `${inr(Math.abs(delta))} ${delta > 0 ? "more" : "less"} than before`);
  }
  if (request.budgetInr) money.push(`${inr(request.budgetInr - option.totalInr)} under budget`);
  return {
    title: `${weekday(request.date)} works.`,
    parts,
    before: now && `Now: ${shortDate(event.date)}, ${sentence(now).map((p) => p.text).join("").split(", ").slice(1).join(", ")}`,
    unchanged: !!now && parts.every((p) => !p.changed) && option.totalInr === event.totalInr,
    choices: options.map((o) => ({ name: choiceName(o, options[0], options), total: inr(o.totalInr) })),
    heads,
    notes: notes.filter((n) => !/Check with them|semi-covered/.test(n)),
    bills: [["venue", room], ["catering", menu]].filter(([, part]) => part).map(([vendor, part]) => ({ vendor, items: part.quote.items })),
    total: inr(option.totalInr),
    money: money.join(". "),
  };
}
