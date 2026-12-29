// The "Connected sites" button and its panel. Everything shown about a site comes from that
// site's own answer, so a site that is down shows as down.
import { h, $ } from "../shared/dom.js";

export function mountSites({ client, links, isBusy, onBack }) {
  const found = {}; // vendor -> its last answer, or undefined while we wait
  const panel = $("#sites"), button = $("#sites-button");

  function card(vendor) {
    const site = found[vendor];
    const { host, origin } = new URL(links[vendor]);
    if (!site) return h("li", { class: "waiting" }, h("span", { class: "logo" }), h("div", {}, h("b", {}, host), h("p", { class: "state" }, "Asking…")));
    if (!site.up) return h("li", { class: "down" }, h("span", { class: "logo" }), h("div", {}, h("b", {}, host), h("p", { class: "state" }, "Not connected"), h("p", { class: "quiet" }, site.reason)));
    return h("li", {},
      h("img", { class: "logo", src: new URL(site.icon, origin).href, alt: "" }),
      h("div", {},
        h("b", {}, site.name),
        h("p", { class: "state" }, `Connected, answered in ${site.ms} ms`),
        h("p", {}, `${site.about}: ${site.offers.join(", ")}`),
        h("ul", { class: "why" }, site.can.map((c) => h("li", {}, c))),
        h("a", { href: links[vendor], target: "_blank", rel: "noopener" }, `Open ${host} ↗`)));
  }
  function draw() {
    const answers = client.vendors.map((v) => found[v]);
    const waiting = answers.some((a) => !a), up = answers.filter((a) => a?.up).length;
    $("#sites-list").replaceChildren(...client.vendors.map(card));
    $("#sites-count").textContent = waiting ? "…" : up === answers.length ? up : `${up} of ${answers.length}`;
    $("#sites-count").classList.toggle("bad", !waiting && up < answers.length);
    $("#sites-check").disabled = waiting;
  }

  let turn = 0;
  async function check() {
    const mine = ++turn;
    const wasDown = client.vendors.filter((v) => found[v] && !found[v].up);
    // A site that was down needs a new connection. Not in the middle of a booking, though.
    if (!isBusy()) wasDown.forEach(client.connect);
    client.vendors.forEach((v) => delete found[v]);
    draw();
    await Promise.all(client.vendors.map(async (v) => {
      const answer = await client.introduce(v);
      if (mine === turn) { found[v] = answer; draw(); }
    }));
    if (mine === turn && !isBusy() && wasDown.some((v) => found[v].up)) onBack();
  }

  // Sit under the button, inside the window.
  panel.addEventListener("beforetoggle", (e) => {
    if (e.newState !== "open") return;
    const spot = button.getBoundingClientRect(), room = document.documentElement.clientWidth;
    const width = Math.min(416, room - 32);
    panel.style.width = `${width}px`;
    panel.style.left = `${Math.max(16, Math.min(spot.right - width, room - width - 16))}px`;
    panel.style.top = `${spot.bottom + scrollY + 8}px`;
    check();
  });
  $("#sites-check").addEventListener("click", check);
  check();
  return check;
}
