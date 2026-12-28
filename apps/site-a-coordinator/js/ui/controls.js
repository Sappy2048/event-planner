// The hands-on part: day, a timeline you can drag, people, room, food and budget. Built
// once and updated in place, so a slider or a drag is never interrupted by a redraw.
import { h, $ } from "../shared/dom.js";
import { drawScene } from "../shared/scene.js";
import { drawDish } from "../shared/dishes.js";
import { clock, inr, longDate, shortRange } from "../shared/time.js";
import { food } from "../proposal-parser.js";

const OPEN = 480, CLOSE = 1380, SNAP = 30; // the timeline runs 8 AM to 11 PM
const DAYS = ["2027-01-15", "2027-01-16", "2027-01-17"];
const NO_LIMIT = 80000;
const brief = (min) => clock(min).replace(":00", "");
const pct = (min) => `${((Math.min(CLOSE, Math.max(OPEN, min)) - OPEN) / (CLOSE - OPEN)) * 100}%`;
const span = (from, to) => ({ left: pct(from), width: `calc(${pct(to)} - ${pct(from)})` });
const press = (label, pressed, onclick, more) => h("button", { type: "button", "aria-pressed": String(pressed), onclick, ...more }, label);

export function mountControls(on) {
  let now = null, dragging = null;

  // ---- the timeline ----
  const block = h("div", { class: "block", role: "slider", tabindex: 0, "aria-label": "Your event. Left and right arrows change the time, up and down change the room." });
  const timeline = $("#timeline");
  const rowsNow = () => [...timeline.querySelectorAll("[data-room]")];

  function moveTo(startMin, roomId) {
    const { draft } = now;
    const length = draft.endMin - draft.startMin;
    const start = Math.max(OPEN, Math.min(CLOSE - length, Math.round(startMin / SNAP) * SNAP));
    if (start === draft.startMin && roomId === draft.roomId) return;
    on.edit({ startMin: start, endMin: start + length, roomId });
  }
  const minAt = (track, x) => { const box = track.getBoundingClientRect(); return OPEN + ((x - box.left) / box.width) * (CLOSE - OPEN); };
  const rowAt = (y) => rowsNow().find((row) => { const b = row.getBoundingClientRect(); return y >= b.top && y <= b.bottom; });

  block.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    block.focus({ preventScroll: true });
    dragging = { grip: minAt(block.parentNode, e.clientX) - now.draft.startMin };
    block.classList.add("held");
    // The block changes rows while it is held, so the window follows the pointer, not the block.
    const move = (ev) => {
      const row = rowAt(ev.clientY);
      moveTo(minAt(block.parentNode, ev.clientX) - dragging.grip, row ? row.dataset.room || now.draft.roomId : now.draft.roomId);
    };
    const drop = () => {
      dragging = null;
      block.classList.remove("held");
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", drop);
      removeEventListener("pointercancel", drop);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", drop);
    addEventListener("pointercancel", drop);
  });
  block.addEventListener("keydown", (e) => {
    const { draft } = now;
    const rooms = rowsNow().map((r) => r.dataset.room);
    const side = { ArrowLeft: -SNAP, ArrowRight: SNAP }[e.key], step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!side && !step) return;
    e.preventDefault();
    if (side) moveTo(draft.startMin + side, draft.roomId);
    else if (draft.needs.venue) moveTo(draft.startMin, rooms[Math.max(0, Math.min(rooms.length - 1, rooms.indexOf(draft.roomId) + step))]);
    block.focus({ preventScroll: true });
  });
  // Clicking an empty part of a row puts the event there.
  timeline.addEventListener("click", (e) => {
    const track = e.target.closest("[data-room] .track");
    if (!track || e.target.closest(".block")) return;
    const { draft } = now;
    moveTo(minAt(track, e.clientX) - (draft.endMin - draft.startMin) / 2, track.parentNode.dataset.room || draft.roomId);
  });

  let rowsKey = "";
  function drawTimeline() {
    const { draft, day, event, problems } = now;
    if (!day) return;
    const rooms = draft.needs.venue ? day.rooms : [{ id: "", name: "Your event", busy: [] }];
    const hot = draft.needs.catering && draft.tierId !== "snack-box";
    const arrive = draft.startMin - (hot ? 30 : 0);
    const key = JSON.stringify([rooms, day.date, day.hotFromMin, day.hotUntilMin, hot, draft.needs, event?.id]);
    if (key !== rowsKey) {
      rowsKey = key;
      const held = document.activeElement === block;
      timeline.replaceChildren(
        h("div", { class: "row hours", "aria-hidden": "true" }, h("span", {}), h("div", {}, [480, 660, 840, 1020, 1200, 1380].map((m) => h("span", {}, brief(m))))),
        ...rooms.map((r) => {
          const busy = r.busy.filter((b) => b.id !== event?.venueBookingId);
          return h("div", { class: "row", "data-room": r.id }, h("span", {}, r.name), h("div", { class: "track" },
            busy.map((b) => h("i", { style: span(b.startMin - 60, b.endMin + 60) })),
            busy.map((b) => h("b", { style: span(b.startMin, b.endMin), title: `Someone else has it ${shortRange(b.startMin, b.endMin)}` }, "Taken"))));
        }),
        ...(draft.needs.catering ? [h("div", { class: "row kitchen" }, h("span", {}, "Kitchen"), h("div", { class: "track" },
          hot && day.hotFromMin > OPEN && h("i", { style: span(OPEN, day.hotFromMin), title: "No hot deliveries yet" }),
          hot && day.hotUntilMin < CLOSE && h("i", { style: span(day.hotUntilMin, CLOSE), title: "No hot deliveries after this" }),
          h("em", {})))] : []));
      if (held) queueMicrotask(() => block.focus({ preventScroll: true }));
    }
    const row = rowsNow().find((r) => r.dataset.room === (draft.needs.venue ? draft.roomId : "")) ?? rowsNow()[0];
    const track = row.querySelector(".track");
    if (block.parentNode !== track) { const held = document.activeElement === block; track.append(block); if (held) block.focus({ preventScroll: true }); }
    Object.assign(block.style, span(draft.startMin, draft.endMin));
    const taken = (day.rooms.find((r) => r.id === draft.roomId)?.busy ?? []).some((b) => b.id !== event?.venueBookingId && draft.startMin < b.endMin + 60 && draft.endMin + 60 > b.startMin);
    block.classList.toggle("bad", draft.needs.venue && day.date === draft.date && (taken || problems.some((p) => p.part === "roomId")));
    block.textContent = shortRange(draft.startMin, draft.endMin);
    block.setAttribute("aria-valuemin", OPEN);
    block.setAttribute("aria-valuemax", CLOSE);
    block.setAttribute("aria-valuenow", draft.startMin);
    block.setAttribute("aria-valuetext", `${shortRange(draft.startMin, draft.endMin)}${draft.needs.venue ? `, ${row.firstChild.textContent}` : ""}`);
    const van = timeline.querySelector("em");
    if (van) {
      van.style.left = pct(arrive);
      van.textContent = `Food ${brief(arrive)}`;
      van.classList.toggle("bad", hot && (arrive < day.hotFromMin || arrive > day.hotUntilMin));
      van.classList.toggle("flip", arrive > 1140);
    }
  }

  // ---- the plain controls ----
  const people = $("#people"), budget = $("#budget"), name = $("#event-name"), other = $("#other-day");
  const setPeople = (n) => on.edit({ headcount: Math.max(1, Math.min(150, n)) });
  people.addEventListener("input", () => setPeople(Number(people.value)));
  $("#fewer").addEventListener("click", () => setPeople(now.draft.headcount - 1));
  $("#more").addEventListener("click", () => setPeople(now.draft.headcount + 1));
  budget.addEventListener("input", () => on.edit({ budgetInr: Number(budget.value) >= NO_LIMIT ? null : Number(budget.value) }, { answer: now.answer }));
  name.addEventListener("input", () => on.edit({ eventName: name.value }, { answer: now.answer }));
  other.addEventListener("change", () => other.value && on.edit({ date: other.value }));
  $("#days").prepend(...DAYS.map((date) => press(longDate(date).replace(" January", ""), false, () => on.edit({ date }), { "data-date": date })));
  for (const [id, need] of [["need-venue", "venue"], ["need-catering", "catering"]]) {
    $(`#${id}`).addEventListener("change", (e) => on.edit({ needs: { ...now.draft.needs, [need]: e.target.checked } }));
  }

  // Cards are made once per room and menu, then only their words and state change.
  const cards = (box, key) => {
    const made = new Map();
    return (items, chosen, describe, picture) => {
      for (const item of items) {
        if (!made.has(item.id)) {
          const card = press([h("span", { class: "pic" }), h("b", {}), h("span", { class: "cost" }), h("small", {})], false, () => on.edit({ [key]: item.id }));
          made.set(item.id, { card, pictured: "" });
          box.append(card);
        }
        const entry = made.get(item.id);
        const { title, cost, note, bad } = describe(item);
        const [pic, b, price, small] = entry.card.children;
        entry.card.setAttribute("aria-pressed", String(item.id === chosen));
        entry.card.classList.toggle("no", !!bad);
        b.textContent = title; price.textContent = cost; small.textContent = note;
        const { id, draw } = picture(item);
        if (entry.pictured !== id) { entry.pictured = id; pic.replaceChildren(draw()); }
      }
    };
  };
  const roomCards = cards($("#rooms"), "roomId"), foodCards = cards($("#menus"), "tierId");

  return (next) => {
    now = next;
    const { draft, event, day, rooms, menus, tier, totalInr } = now;
    if (event?.status === "CANCELLED") return;
    for (const b of $("#days").querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.date === draft.date));
    other.value = draft.date;
    other.classList.toggle("on", !DAYS.includes(draft.date));
    drawTimeline();

    if (document.activeElement !== name) name.value = draft.eventName;
    name.hidden = !!event;
    people.value = draft.headcount;
    $("#people-count").textContent = draft.headcount;

    for (const [id, need] of [["need-venue", "venue"], ["need-catering", "catering"]]) {
      $(`#${id}`).checked = draft.needs[need];
      $(`#${id}`).parentNode.hidden = !!event;
    }
    $("#rooms").hidden = !draft.needs.venue;
    $("#menus").hidden = !draft.needs.catering;
    if (day && draft.needs.venue) {
      roomCards(day.rooms, draft.roomId, (r) => {
        const live = rooms.find((x) => x.id === r.id);
        const taken = live?.code === "SLOT_BUFFER_CONFLICT";
        return { title: r.name, cost: live?.quote ? inr(live.quote.totalInr) : taken ? "Taken then" : "Too small", bad: live && !live.available, note: `Holds ${r.maxGuests}${live?.semiCovered ? ", half open-air" : ""}` };
      }, (r) => ({ id: "still", draw: () => drawScene({ roomId: r.id, startMin: 840, guests: Math.round(r.maxGuests * 0.6), still: true }) }));
    }
    if (menus.length && draft.needs.catering) {
      foodCards(menus, draft.tierId, (m) => {
        const each = m.quote && Math.round(m.quote.items[0].amountInr / m.args.plates);
        return { title: food(m.id, m.name), cost: m.quote ? inr(m.quote.totalInr) : "Not possible", bad: !m.available, note: m.quote ? `${inr(each)} a plate, arrives ${brief(m.deliveryMin)}` : m.reason };
      }, (m) => ({ id: m.id, draw: () => drawDish(m.id) }));
    }
    const tip = $("#bulk");
    tip.hidden = !draft.needs.catering || !tier?.bulk;
    if (!tip.hidden) {
      const saves = tier.quote.totalInr - tier.bulk.quote.totalInr;
      tip.replaceChildren(h("input", { type: "checkbox", checked: draft.bulk, onchange: (e) => on.edit({ bulk: e.target.checked }) }), `Order ${tier.bulk.args.plates} plates instead and pay ${inr(saves)} less`);
      tip.firstChild.checked = draft.bulk;
    }

    const limit = draft.budgetInr;
    budget.value = limit ?? NO_LIMIT;
    $("#budget-now").textContent = limit ? inr(limit) : "No limit";
    const over = limit && totalInr != null && totalInr > limit;
    $("#meter").hidden = !limit || totalInr == null;
    if (!$("#meter").hidden) {
      $("#meter i").style.width = `${Math.min(100, (totalInr / limit) * 100)}%`;
      $("#meter").classList.toggle("over", !!over);
      $("#meter-text").textContent = over ? `${inr(totalInr - limit)} over.` : `${inr(limit - totalInr)} left.`;
    }
    $("#fit").hidden = !over;
    $("#fit").textContent = `Find what fits ${limit ? inr(limit) : ""}`;
    $("#fit").onclick = on.fitBudget;
  };
}
