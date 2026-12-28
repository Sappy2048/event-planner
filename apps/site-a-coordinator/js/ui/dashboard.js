// The picture, the list of events, the agent's answer and the itemised bill.
import { h, $ } from "../shared/dom.js";
import { drawScene, timeOfDay } from "../shared/scene.js";
import { inr, shortDate } from "../shared/time.js";
import { VENDORS, answerView, food, optionNotes, weekday } from "../proposal-parser.js";
import { feed } from "./confirmation-card.js";

let shown = null;
export function renderStage({ event, draft, cancelling }) {
  const off = event?.status === "CANCELLED" || !!cancelling;
  const picture = { roomId: (draft.needs.venue && draft.roomId) || "open", startMin: draft.startMin, guests: off ? 0 : draft.headcount, tierId: off || !draft.needs.catering ? null : draft.tierId, title: event?.eventName ?? draft.eventName };
  const key = JSON.stringify([picture, off]);
  if (shown?.key === key) return;
  const box = $("#stage");
  const samePlace = shown && shown.picture.roomId === picture.roomId && timeOfDay(shown.picture.startMin) === timeOfDay(picture.startMin);
  const next = drawScene({ ...picture, known: samePlace ? shown.picture.guests : 0, label: `${picture.title || "Your event"}, ${picture.guests} people` });
  const old = [...box.children];
  box.prepend(next);
  // Only the visible change moves: same room swaps at once, a new room fades in.
  if (samePlace) old.forEach((el) => el.remove());
  else old.forEach((el) => { el.classList.add("leaving"); setTimeout(() => el.remove(), 650); });
  box.classList.toggle("off", off);
  document.documentElement.dataset.time = timeOfDay(picture.startMin);
  shown = { key, picture };
}

export function renderShelf({ events, selectedId, allDetails, drafts, busy }, on) {
  const tab = (id, title, status, line, pic) => h("button", { type: "button", "data-k": id ?? "new", disabled: !!busy, "aria-current": String(id === selectedId), onclick: () => on.select(id) },
    h("span", { class: "pic" }, pic), h("span", {}, h("b", {}, title), h("span", { class: `status ${status.toLowerCase()}` }, status), h("small", {}, line)));
  return [
    ...events.map((e) => tab(e.id, e.eventName, e.status === "CANCELLED" ? "Cancelled" : drafts[e.id] ? "Editing" : "Confirmed", `${shortDate(e.date)}, ${e.headcount} people, ${inr(e.totalInr)}`,
      drawScene({ roomId: allDetails[e.id]?.booking?.roomId ?? "open", tierId: allDetails[e.id]?.order?.tierId, startMin: e.startMin, guests: e.headcount, still: true }))),
    tab(null, drafts.new?.eventName || "Plan a new event", drafts.new ? "Draft" : "New", drafts.new ? `${shortDate(drafts.new.date)}, ${drafts.new.headcount} people` : "Room, food or both", h("span", { class: "plus", "aria-hidden": "true" }, "+")),
  ];
}

export function renderAnswer({ busy, steps, answer, draft }, on) {
  if (busy === "asking") return [feed(steps), h("button", { type: "button", class: "link", onclick: on.stop }, "Stop")];
  if (!answer) return [];
  if (answer.type === "message") return [h("p", { class: "reply" }, answer.text)];
  const checked = feed(steps);
  if (answer.type === "plan") {
    const view = answerView(answer.plan);
    return [
      checked,
      h("p", { class: "reply" }, h("b", {}, view.title), " I've set it up. Change anything you like, then approve it."),
      view.why.length > 0 && h("ul", { class: "why" }, view.why.map((t) => h("li", {}, t))),
      view.choices.length > 1 && h("div", { class: "chips", role: "group", "aria-label": "Plans that work" }, view.choices.map((c) =>
        h("button", { type: "button", "data-k": c.name, "aria-pressed": String(c.pick.roomId === (draft.roomId ?? null) && c.pick.tierId === (draft.tierId ?? null) && c.pick.bulk === draft.bulk), onclick: () => on.pickOption(c.pick) }, c.name, h("b", {}, c.total)))),
    ];
  }
  const { request, blockers, offers } = answer.plan;
  return [
    checked,
    h("div", { class: "conflict" },
      h("p", { class: "reply" }, h("b", {}, `${weekday(request.date)} won't work like that.`)),
      h("ul", { class: "why" }, blockers.map((b) => h("li", {}, b.text))),
      offers.length > 0 && [h("p", {}, "These would. Pick one:"), h("div", { class: "chips" }, offers.map((o) =>
        h("button", { type: "button", "data-k": o.label, onclick: () => on.tryRequest(o.request) }, o.label, h("b", {}, inr(o.totalInr)), h("small", {}, [o.room, food(o.picture.tierId)].filter(Boolean).join(" + ")))))]),
  ];
}

/** Every line of the price, by vendor, and the rules that shaped it. */
export function renderBill({ option, links }) {
  if (!option) return [h("p", { class: "quiet" }, "Pick a room and food that work to see the bill.")];
  const notes = optionNotes(option);
  return [
    ...[["venue", option.room], ["catering", option.menu]].filter(([, part]) => part).map(([vendor, part]) => h("div", { class: "vendor" },
      h("h3", {}, h("a", { href: links[vendor], target: "_blank", rel: "noopener" }, `${VENDORS[vendor].name} ↗`)),
      part.quote.items.map((i) => h("p", { class: "item" }, h("span", {}, i.label), h("span", {}, inr(i.amountInr)))))),
    h("p", { class: "item sum" }, h("span", {}, "Total"), h("span", {}, inr(option.totalInr))),
    notes.length > 0 && h("ul", { class: "why" }, notes.map((n) => h("li", {}, n))),
  ];
}

export function petals() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const colors = ["#f58a1f", "#ffc42e", "#e4365f", "#f0561d"];
  $("#petals").replaceChildren(...Array.from({ length: 50 }, (_, i) => h("i", {
    style: { left: `${Math.random() * 100}%`, background: colors[i % 4], "animation-delay": `${Math.random() * 1.6}s`, "--drift": `${Math.random() * 12 - 6}rem`, "--spin": `${Math.random() * 900 - 450}deg` },
  })));
  setTimeout(() => $("#petals").replaceChildren(), 5400);
}
