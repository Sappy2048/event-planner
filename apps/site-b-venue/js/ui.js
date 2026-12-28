import { h, $ } from "./shared/dom.js";
import { drawScene, timeOfDay } from "./shared/scene.js";
import { clock, inr, longDate, shortRange } from "./shared/time.js";
import { mountFaults, keepFresh } from "./shared/vendor-page.js";
import { api } from "./api-client.js";
import { createVenueActions } from "./site-actions.js";
import { POLICIES, ROOM_DETAILS, SLOT_MINUTES } from "./policies.js";

const DATES = ["2027-01-15", "2027-01-16", "2027-01-17"];
const STARTS = [540, 660, 780, 840, 960, 1080, 1140];
const OPEN = 480, CLOSE = 1380; // the hours the day view draws, 8 AM to 11 PM
const actions = createVenueActions({ api });
const brief = (min) => clock(min).replace(":00", "");

const pick = { roomId: "main-hall-b", date: "2027-01-17", startMin: 840, headcount: 40 };
let rooms = [], eventName = "", drawn = null, turn = 0;
const draft = (more) => ({ ...pick, endMin: (more?.startMin ?? pick.startMin) + SLOT_MINUTES, ...more });

function drawPicture() {
  const place = pick.roomId + timeOfDay(pick.startMin);
  const same = drawn?.place === place;
  const next = drawScene({ roomId: pick.roomId, startMin: pick.startMin, guests: pick.headcount, title: eventName, known: same ? drawn.guests : 0, label: `${$("#room-name").textContent} with ${pick.headcount} people` });
  const old = [...$("#picture").children];
  $("#picture").prepend(next);
  old.forEach((el) => { if (same) return el.remove(); el.classList.add("leaving"); setTimeout(() => el.remove(), 550); });
  drawn = { place, guests: pick.headcount };
}

const option = (label, chosen, onclick, more) => h("button", { type: "button", "aria-pressed": String(chosen), onclick, ...more }, label);

/** Redraw the choices, then ask the same actions an agent would use what is free and what it costs. */
async function choose(change = {}) {
  Object.assign(pick, change);
  const room = rooms.find((r) => r.id === pick.roomId);
  pick.headcount = Math.min(pick.headcount, room.maxGuests);
  const focus = document.activeElement?.closest?.(".rooms, .pills") && document.activeElement.textContent;

  $("#rooms").replaceChildren(...rooms.map((r) => option(r.name, r.id === room.id, () => choose({ roomId: r.id }))));
  $("#room-name").textContent = room.name;
  $("#room-blurb").textContent = ROOM_DETAILS[room.id]?.blurb ?? "";
  $("#guests").max = room.maxGuests;
  $("#guests").value = pick.headcount;
  $("#guest-count").textContent = pick.headcount;
  $("#room-limit").textContent = pick.headcount === room.maxGuests ? "That's a full house." : `Room for ${room.maxGuests - pick.headcount} more.`;
  $("#dates").replaceChildren(...DATES.map((d) => option(longDate(d).replace(" January", ""), d === pick.date, () => choose({ date: d }))));
  drawPicture();

  const mine = ++turn;
  try {
    const slots = await Promise.all(STARTS.map(async (startMin) => {
      const answer = await actions.check_availability(draft({ startMin }));
      return { startMin, free: answer.rooms.find((r) => r.id === room.id).available };
    }));
    const quote = await actions.quote_event(draft());
    if (mine !== turn) return; // a newer choice has been made since
    $("#starts").replaceChildren(...slots.map(({ startMin, free }) => option(brief(startMin), startMin === pick.startMin, () => choose({ startMin }), { disabled: !free, title: free ? null : "Already booked" })));
    showQuote(quote);
  } catch {
    if (mine === turn) $("#quote").replaceChildren(h("p", { class: "bad" }, "Can't reach the bookings. Try again in a moment."));
  }
  if (focus) [...document.querySelectorAll(".rooms button, .pills button")].find((b) => b.textContent === focus)?.focus();
}

function showQuote(quote) {
  if (!quote.ok) return $("#quote").replaceChildren(h("p", { class: "bad" }, quote.reason));
  const key = crypto.randomUUID();
  const wanted = draft();
  const name = h("input", { class: "name", maxlength: 60, placeholder: "What's the event called?", "aria-label": "Event name", value: eventName, oninput: (e) => { eventName = e.target.value; drawPicture(); } });
  const book = h("button", { type: "button", class: "go", onclick: async () => {
    if (!eventName.trim()) return name.focus();
    book.disabled = true;
    try {
      const result = await actions.create_booking({ ...wanted, eventName: eventName.trim(), expectedTotalInr: quote.totalInr, idempotencyKey: key });
      turn++;
      $("#quote").replaceChildren(h("p", { class: result.ok ? "great" : "bad" }, result.ok ? `It's yours. ${result.booking.id}.` : result.reason));
      update();
    } catch {
      // The key makes pressing the button again safe: it can't book twice.
      book.disabled = false;
      book.textContent = "No clear answer. Try again";
    }
  } }, `Book for ${inr(quote.totalInr)}`);
  $("#quote").replaceChildren(name, book,
    h("p", { class: "small" }, `${shortRange(wanted.startMin, wanted.endMin)}. ${quote.items.map((i) => `${i.label} ${inr(i.amountInr)}`).join(", ")}.`));
}

const at = (min) => `${((Math.min(CLOSE, Math.max(OPEN, min)) - OPEN) / (CLOSE - OPEN)) * 100}%`;
const span = (from, to) => ({ left: at(from), right: `calc(100% - ${at(to)})` });
function track(room, date, bookings) {
  const mine = bookings.filter((b) => b.roomId === room.id && b.date === date && b.status === "CONFIRMED");
  const says = mine.map((b) => `${b.eventName}, ${shortRange(b.startMin, b.endMin)}`).join("; ") || "free all day";
  return h("div", { class: "track-row" }, h("span", {}, room.name),
    h("div", { class: "track", role: "img", "aria-label": `${room.name}, ${longDate(date)}: ${says}` },
      mine.map((b) => h("i", { style: span(b.startMin - 60, b.endMin + 60) })),
      mine.map((b) => h("b", { style: span(b.startMin, b.endMin), title: `${b.eventName}, ${shortRange(b.startMin, b.endMin)}` }, b.eventName))));
}

let shown = "";
async function refresh() {
  const state = await api.getState();
  const text = JSON.stringify(state);
  if (text === shown) return;
  const first = !shown;
  shown = text;
  ({ rooms } = state);
  const { bookings } = state;
  $("#grid").replaceChildren(...DATES.map((date) => h("div", { class: "day" }, h("h3", {}, longDate(date)),
    rooms.map((r) => track(r, date, bookings)),
    h("div", { class: "track-row hours-row" }, h("span", {}), h("div", { class: "hours" }, [480, 660, 840, 1020, 1200, 1380].map((m) => h("span", {}, brief(m))))))),
    h("p", { class: "small" }, "The striped hour either side of a booking is kept clear for setting up."));
  $("#bookings").replaceChildren(...bookings.map((b) => h("article", { id: b.id, class: `booking ${b.status === "CANCELLED" ? "off" : ""} ${location.hash === `#${b.id}` ? "target" : ""}` },
    h("h3", {}, b.eventName), h("p", { class: "sum" }, inr(b.totalInr)),
    h("p", {}, `${longDate(b.date)}, ${shortRange(b.startMin, b.endMin)}. ${b.headcount} people in ${rooms.find((r) => r.id === b.roomId)?.name ?? b.roomId}`),
    h("p", {}, `${b.id}, ${b.status === "CANCELLED" ? "cancelled" : "confirmed"}`))));
  if (first) {
    await choose();
    if (/^#VEN-\d+$/.test(location.hash)) $(location.hash)?.scrollIntoView({ block: "center" });
  } else if (!eventName) choose();
}

$("#guests").addEventListener("input", (e) => choose({ headcount: Number(e.target.value) }));
$("#booking").addEventListener("submit", (e) => { e.preventDefault(); $("#quote .go")?.click(); });
$("#policies").replaceChildren(...POLICIES.map(([name, text]) => h("div", {}, h("dt", {}, name), h("dd", {}, text))));
mountFaults();
const update = keepFresh(refresh);
