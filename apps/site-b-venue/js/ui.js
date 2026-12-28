import { h, $ } from "./shared/dom.js";
import { clock, inr, longDate, shortDate, timeRange } from "./shared/time.js";
import { mountFaults, keepFresh } from "./shared/vendor-page.js";
import { api } from "./api-client.js";
import { createVenueActions } from "./site-actions.js";
import { POLICIES, ROOM_DETAILS } from "./policies.js";

const DATES = ["2027-01-15", "2027-01-16", "2027-01-17"];
const OPEN = 480, CLOSE = 1380; // the hours the calendar draws, 8 AM to 11 PM
const actions = createVenueActions({ api });
const at = (min) => `${((Math.min(CLOSE, Math.max(OPEN, min)) - OPEN) / (CLOSE - OPEN)) * 100}%`;
const span = (from, to) => ({ left: at(from), right: `calc(100% - ${at(to)})` });

function track(room, date, bookings) {
  const mine = bookings.filter((b) => b.roomId === room.id && b.date === date && b.status === "CONFIRMED");
  const says = mine.length ? mine.map((b) => `${b.eventName}, ${timeRange(b.startMin, b.endMin)}`).join("; ") : "Open all day";
  return h("div", { class: "track-row" }, h("span", {}, room.name),
    h("div", { class: "track", role: "img", "aria-label": `${room.name}, ${longDate(date)}: ${says}` },
      mine.map((b) => h("i", { style: span(b.startMin - 60, b.endMin + 60) })),
      mine.map((b) => h("b", { style: span(b.startMin, b.endMin), title: `${b.eventName}, ${timeRange(b.startMin, b.endMin)}` }, b.eventName))));
}

let shown = "";
async function refresh() {
  const state = await api.getState();
  const text = JSON.stringify(state);
  if (text === shown) return;
  const first = !shown;
  shown = text;
  const { rooms, bookings } = state;
  const roomName = (id) => rooms.find((r) => r.id === id)?.name ?? id;

  $("#room-list").replaceChildren(...rooms.map((r) => h("article", { class: "room" },
    h("h3", {}, r.name), h("p", {}, ROOM_DETAILS[r.id]?.blurb), h("p", { class: "num" }, `Up to ${r.maxGuests} guests, ${inr(r.basePrice)} for 3 hours`))));

  const select = $("#room-select"), chosen = select.value;
  select.replaceChildren(...rooms.map((r) => h("option", { value: r.id }, `${r.name} (${r.maxGuests})`)));
  if (chosen) select.value = chosen;

  $("#grid").replaceChildren(...DATES.map((date) => h("div", { class: "day" }, h("h3", {}, longDate(date)),
    rooms.map((r) => track(r, date, bookings)),
    h("div", { class: "track-row hours-row" }, h("span", {}), h("div", { class: "hours" }, [480, 660, 840, 1020, 1200, 1380].map((m) => h("span", {}, clock(m).replace(":00", ""))))))));

  $("#bookings").replaceChildren(h("table", {},
    h("thead", {}, h("tr", {}, ["Booking", "Event", "Room", "When", "Guests", "Total", "Status"].map((t) => h("th", { scope: "col" }, t)))),
    h("tbody", {}, bookings.map((b) => h("tr", { id: b.id, class: `${b.status === "CANCELLED" ? "off" : ""} ${location.hash === `#${b.id}` ? "target" : ""}` },
      [b.id, b.eventName, roomName(b.roomId), `${shortDate(b.date)}, ${timeRange(b.startMin, b.endMin)}`, b.headcount, inr(b.totalInr), b.status === "CANCELLED" ? "Cancelled" : "Confirmed"].map((c) => h("td", { class: "num" }, String(c))))))));
  if (first && /^#VEN-\d+$/.test(location.hash)) $(location.hash)?.scrollIntoView({ block: "center" });
}

const minutes = (value) => { const [hour, min] = value.split(":").map(Number); return hour * 60 + min; };
const say = (...content) => $("#quote").replaceChildren(...content);

$("#booking").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = Object.fromEntries(new FormData(e.target));
  const draft = { roomId: form.roomId, date: form.date, startMin: minutes(form.start), endMin: minutes(form.end), headcount: Number(form.headcount) };
  try {
    const quote = await actions.quote_event(draft);
    if (!quote.ok) return say(h("p", { class: "bad" }, quote.reason));
    const key = crypto.randomUUID();
    const book = h("button", { type: "button", onclick: async () => {
      book.disabled = true;
      try {
        const result = await actions.create_booking({ ...draft, eventName: form.eventName, expectedTotalInr: quote.totalInr, idempotencyKey: key });
        say(h("p", { class: result.ok ? "" : "bad" }, result.ok ? `Booked. Your reference is ${result.booking.id}.` : result.reason));
        update();
      } catch {
        // The key makes pressing the button again safe: it can't book twice.
        book.disabled = false;
        book.textContent = "No clear answer. Try again";
      }
    } }, `Book for ${inr(quote.totalInr)}`);
    say(...quote.items.map((i) => h("div", { class: "line" }, h("span", {}, i.label), h("span", { class: "num" }, inr(i.amountInr)))),
      h("div", { class: "line sum" }, h("span", {}, "Total"), h("span", { class: "num" }, inr(quote.totalInr))),
      ...quote.notes.map((n) => h("p", {}, n)), book);
  } catch {
    say(h("p", { class: "bad" }, "Can't reach the booking server. Try again in a moment."));
  }
});
$("#booking").addEventListener("input", () => say());

$("#policies").replaceChildren(...POLICIES.flatMap(([name, text]) => [h("dt", {}, name), h("dd", {}, text)]));
mountFaults();
const update = keepFresh(refresh);
