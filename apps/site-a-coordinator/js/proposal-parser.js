// Turns a plan into the words and numbers the cards show. No page code in here.
import { clock, inr, longDate, timeRange } from "./shared/time.js";

export const VENDORS = {
  venue: { name: "MetroSpace Venues", kind: "Venue", tone: "var(--venue)" },
  catering: { name: "Saffron & Spice Catering", kind: "Catering", tone: "var(--catering)" },
  coord: { name: "Your plan", kind: "Your plan", tone: "var(--coord)" },
};

const optionTitle = ({ room, menu }) => [room?.name, menu && `${menu.args.plates} × ${menu.name}`].filter(Boolean).join(" + ");

function optionName(option, best) {
  if (option === best) return "Best match";
  if (option.menu?.extraPlates && option.room?.id === best.room?.id) return `Order ${option.menu.extraPlates} extra plates`;
  return `Use ${option.room?.name}`;
}

export function planView({ request, options }, index) {
  const option = options[index];
  const { room, menu } = option;
  const { event, current } = request;
  const view = {
    title: event ? `Change ${event.eventName}` : `${longDate(request.date)}, ${timeRange(request.startMin, request.endMin)}`,
    subtitle: event ? "Compare before you approve. Nothing has changed yet." : `${request.headcount} guests. Nothing is booked yet.`,
    choices: options.map((o) => ({ name: optionName(o, options[0]), total: inr(o.totalInr), title: optionTitle(o) })),
    vendors: [
      room && { vendor: "venue", what: `${room.name}, ${timeRange(request.startMin, request.endMin)}`, items: room.quote.items },
      menu && { vendor: "catering", what: `${menu.name}, delivered ${clock(menu.args.deliveryMin)}`, items: menu.quote.items },
    ].filter(Boolean),
    notes: [...(room?.quote.notes ?? []), ...(menu?.quote.notes ?? [])],
    total: inr(option.totalInr),
    headroom: request.budgetInr ? `${inr(request.budgetInr - option.totalInr)} under your ${inr(request.budgetInr)} budget` : "",
  };
  const wanted = current?.order?.tierId;
  if (menu?.extraPlates) view.notes.unshift(`${menu.args.plates} plates costs less than ${request.headcount}, because it reaches the bulk price.`);
  if (event && menu && wanted && menu.id !== wanted && !request.menu) view.notes.unshift(`${current.tierName} doesn't fit the budget, so this uses ${menu.name} instead.`);

  if (event) {
    const row = (label, before, after) => ({ label, before, after, changed: before !== after });
    const delta = option.totalInr - event.totalInr;
    view.rows = [
      row("Date", longDate(event.date), longDate(request.date)),
      row("Time", timeRange(event.startMin, event.endMin), timeRange(request.startMin, request.endMin)),
      row("Guests", String(event.headcount), String(request.headcount)),
      room && row("Room", current.roomName, room.name),
      menu && row("Food", `${current.order.plates} × ${current.tierName}`, `${menu.args.plates} × ${menu.name}`),
      row("Total", inr(event.totalInr), inr(option.totalInr)),
    ].filter(Boolean);
    view.noChange = view.rows.every((r) => !r.changed);
    view.delta = delta === 0 ? "Same price as now" : `${inr(Math.abs(delta))} ${delta > 0 ? "more" : "less"} than now`;
  }
  return view;
}
