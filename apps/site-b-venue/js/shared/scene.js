// Copied from apps/shared/scene.js by scripts/sync-shared.mjs. Edit that file, not this one.
// Draws an event: the room, the time of day, the food, and one person per guest.
//   drawScene({ roomId, startMin, guests, tierId, title })
// Everything is plain SVG built from shapes, so there are no image files to load.

const NS = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
  el.append(...kids.flat(Infinity).filter(Boolean));
  return el;
}
const rect = (x, y, width, height, fill, more) => s("rect", { x, y, width, height, fill, ...more });
const circle = (cx, cy, r, fill, more) => s("circle", { cx, cy, r, fill, ...more });
const path = (d, fill, more) => s("path", { d, fill, ...more });
const line = (d, stroke, width, more) => s("path", { d, fill: "none", stroke, "stroke-width": width, "stroke-linecap": "round", ...more });
const at = (x, y, scale, ...kids) => s("g", { transform: `translate(${x} ${y}) scale(${scale})` }, ...kids);

export const timeOfDay = (min = 840) => (min < 720 ? "morning" : min < 1020 ? "afternoon" : "evening");

const SKY = {
  morning: ["#8fd0ee", "#d8eff2", "#ffe3ac"],
  afternoon: ["#3fa9e0", "#8fd3f2", "#d9f2fa"],
  evening: ["#251a5c", "#8c3a7f", "#ff9a56"],
};
const SKIN = ["#8d5a3b", "#a86f48", "#c68a5e", "#7a4a30", "#d9a274"];
const HAIR = ["#1d1512", "#2b1c16", "#14110f", "#3d2619", "#8f8a86"];
const CLOTHES = ["#e4365f", "#ffb21a", "#1c8f7a", "#3557d6", "#f4f0e6", "#8a3fb0", "#f2703a", "#1f3a5f", "#e88fb0", "#6fb544"];

let nextId = 0;

/** A guest seen from behind, sitting down. `i` picks a steady look for each seat. */
function guest(i, x, y, scale, delay) {
  const skin = SKIN[(i * 7) % 5], hair = HAIR[(i * 11 + 3) % 5], top = CLOTHES[(i * 7 + (i >> 3)) % 10], style = (i * 13 + (i >> 2)) % 8;
  const head = [circle(-15, -51, 4, skin), circle(15, -51, 4, skin), circle(0, -53, 16, skin)];
  if (style === 0) head.push(path("M-18-50C-22-76 22-76 18-50C8-42-8-42-18-50Z", CLOTHES[(i * 3 + 1) % 10]), line("M-15-60Q0-52 15-60M-13-66Q0-59 13-66", "#0002", 2)); // turban
  else if (style < 4) head.push(path("M-17-54C-19-74 19-74 17-54L19-26C10-20-10-20-19-26Z", hair)); // long hair
  else if (style === 4) head.push(path("M-17-52C-18-73 18-73 17-52C12-42-12-42-17-52Z", hair), circle(0, -75, 8, hair)); // bun
  else head.push(path("M-17-52C-19-74 19-74 17-52C13-47-13-47-17-52Z", hair)); // short
  return at(x, y, scale, s("g", { class: delay === null ? null : "guest-in", style: delay === null ? null : `animation-delay:${delay}ms` },
    rect(-6, -40, 12, 14, skin),
    path("M-29 6C-30-24-16-33 0-33C16-33 30-24 29 6Z", top),
    head,
    rect(-22, -14, 44, 26, "#5b2f1c", { rx: 7 }), rect(-22, -14, 44, 5, "#7a4329", { rx: 2.5 })));
}

function crowd(count, known, still) {
  const n = Math.min(count, 130);
  if (!n) return null;
  const rows = n <= 16 ? 2 : n <= 45 ? 3 : n <= 75 ? 4 : n <= 100 ? 5 : 6;
  const out = [];
  let i = 0;
  for (let r = 0; r < rows; r++) {
    const depth = rows === 1 ? 1 : r / (rows - 1);
    const scale = 0.62 + depth * 0.5;
    const inRow = Math.floor(n / rows) + (r < n % rows ? 1 : 0);
    const gap = Math.min(78 * scale, 1130 / inRow);
    const y = 432 + depth * 118;
    for (let c = 0; c < inRow; c++, i++) {
      const x = 600 + (c - (inRow - 1) / 2) * gap + (r % 2 ? gap / 4 : -gap / 4);
      out.push(guest(i, x, y, scale, still || i < known ? null : Math.min(900, (i - known) * 14)));
    }
  }
  return s("g", {}, out);
}

/** A garland of marigolds with mango leaves, as hung over a doorway. */
function garland(width, loops, y, drop) {
  const out = [], step = width / loops;
  for (let l = 0; l < loops; l++) {
    for (let k = 0; k <= 11; k++) {
      const t = k / 11;
      out.push(circle(l * step + t * step, y + Math.sin(Math.PI * t) * drop, 9.5, k % 2 ? "#ffc42e" : "#f58a1f"));
    }
  }
  for (let l = 0; l <= loops; l++) {
    const x = l * step;
    out.push([-24, 0, 24].map((a) => s("g", { transform: `translate(${x} ${y}) rotate(${a})` }, path("M0 0C13 16 10 40 0 54C-10 40-13 16 0 0Z", "#2e8b4a"), line("M0 6V46", "#1f6e38", 1.5))));
    out.push(circle(x, y, 13, "#f0561d"), circle(x, y, 6, "#ffc42e"));
  }
  return s("g", {}, out);
}

function lights(id, y, drop) {
  const out = [line(Array.from({ length: 4 }, (_, i) => `M${i * 300} ${y}Q${i * 300 + 150} ${y + drop * 2} ${(i + 1) * 300} ${y}`).join(""), "#2a1c3a", 2.5)];
  for (let i = 0; i < 4; i++) for (let k = 1; k < 8; k++) {
    const t = k / 8, x = i * 300 + t * 300, by = y + 4 * drop * t * (1 - t) + 10;
    out.push(circle(x, by, 26, `url(#${id}glow)`), circle(x, by, 6.5, "#fff1c4", { class: "bulb", style: `animation-delay:${((i * 7 + k) % 5) * 400}ms` }));
  }
  return s("g", {}, out);
}

const plant = (x, y, scale) => at(x, y, scale,
  [-52, -28, -8, 14, 34, 56].map((a, i) => s("g", { transform: `rotate(${a})` }, path("M0 0C26-40 22-104 0-140C-22-104-26-40 0 0Z", i % 2 ? "#2e8b4a" : "#1f6e4a"))),
  path("M-36-6H36L27 62H-27Z", "#c24d2c"), rect(-41, -14, 82, 16, "#db6238", { rx: 4 }));

function windowPane(id, x, y, w, h) {
  return s("g", {}, rect(x - 10, y - 10, w + 20, h + 20, "#fffaf0", { rx: 6 }), rect(x, y, w, h, `url(#${id}sky)`),
    path(`M${x} ${y + h}V${y + h - 46}h34v-26h30v40h26v-62h38v50h40v-24h34v68Z`, "#1f3a5f", { opacity: 0.35 }),
    rect(x + w / 2 - 4, y, 8, h, "#fffaf0"), rect(x, y + h * 0.42, w, 8, "#fffaf0"), rect(x - 18, y + h + 10, w + 36, 12, "#e8d3ad", { rx: 3 }));
}

const ROOMS = {
  "studio-a": (id) => [
    rect(0, 0, 1200, 402, "#ffd27a"), rect(0, 402, 1200, 158, "#c9793f"), rect(0, 392, 1200, 12, "#a85f2e"),
    windowPane(id, 70, 112, 236, 208),
    [["#ff7a59", 938, 128, -4], ["#fff", 1000, 120, 3], ["#6cc6b8", 1062, 132, -2], ["#fff", 950, 186, 4], ["#f4a6c0", 1014, 184, -3], ["#7fa8ff", 1076, 190, 5]].map(([fill, x, y, a]) => s("g", { transform: `rotate(${a} ${x} ${y})` }, rect(x, y, 50, 46, fill, { rx: 2 }), line(`M${x + 9} ${y + 16}h32M${x + 9} ${y + 27}h22`, "#0003", 3))),
  ],
  "main-hall-b": () => [
    rect(0, 0, 1200, 402, "#0f6b63"), Array.from({ length: 13 }, (_, i) => rect(i * 100 - 3, 0, 6, 402, "#0c5a54")),
    rect(0, 402, 1200, 158, "#7c2740"), rect(0, 388, 1200, 16, "#d9a441"),
    [[0, 1], [1200, -1]].map(([x, dir]) => s("g", { transform: `translate(${x} 0) scale(${dir} 1)` },
      path("M0 0H250C236 140 150 250 78 300C100 330 104 366 100 400H0Z", "#d42a55"),
      [40, 90, 140, 190].map((v) => line(`M${v} 0C${v - 4} 130 ${v * 0.5 + 10} 240 ${v * 0.3 + 18} 296`, "#a81c42", 7)),
      path("M0 288Q50 312 86 292L82 312Q46 330 0 308Z", "#ffc42e"))),
    [330, 930].map((x) => s("g", {}, line(`M${x} 0V92`, "#d9a441", 4), path(`M${x - 40} 128C${x - 40} 84 ${x + 40} 84 ${x + 40} 128Z`, "#ffc42e"), s("ellipse", { cx: x, cy: 128, rx: 40, ry: 8, fill: "#fff3cc" }))),
  ],
  "terrace-lounge": (id) => [
    rect(0, 0, 1200, 402, `url(#${id}sky)`), circle(1030, 120, 40, "#fff4d0", { opacity: 0.95 }),
    path("M0 350V262h70v-44h58v72h54v-104h70v80h62v-42h84v76h70v-120h52v96h92v-60h66v44h80v-88h74v116h84v-54h70v80h90v-50h54v106Z", "#1b2a5a", { opacity: 0.32 }),
    rect(0, 334, 1200, 70, "#f0a25a"), rect(0, 326, 1200, 14, "#ffc78a"), rect(0, 402, 1200, 158, "#c25a35"),
    line("M0 440H1200M0 490H1200", "#a94826", 2.5),
    rect(676, 40, 10, 364, "#6d3a22"),
    path("M0 0H740L690 74H0Z", "#fff6e2"), Array.from({ length: 6 }, (_, i) => path(`M${i * 124} 0h62l${-4 * i - 2} 74h-58Z`, "#e4365f")),
    Array.from({ length: 12 }, (_, i) => path(`M${i * 58} 73h58a29 24 0 0 1-58 0Z`, i % 2 ? "#fff6e2" : "#e4365f")),
    plant(84, 372, 0.85), plant(262, 380, 0.6),
  ],
  open: (id) => [
    rect(0, 0, 1200, 402, `url(#${id}sky)`), circle(180, 130, 42, "#fff4d0"),
    path("M0 402V320Q200 250 430 316T860 300T1200 322V402Z", "#3f9a56"), rect(0, 392, 1200, 168, "#5fb35f"),
    plant(90, 380, 0.9),
  ],
};

function stage(title) {
  const words = (title ?? "").trim().split(/\s+/).filter(Boolean);
  const lines = [];
  for (const word of words) {
    if (lines.length && `${lines.at(-1)} ${word}`.length <= Math.max(11, title.length / 2.4)) lines[lines.length - 1] += ` ${word}`;
    else lines.push(word);
  }
  const shown = lines.slice(0, 3);
  const size = Math.min(58, 640 / Math.max(6, ...shown.map((l) => l.length)), 156 / Math.max(1, shown.length));
  const text = shown.map((l, i) => s("text", { x: 650, y: 226 + (i - (shown.length - 1) / 2) * size + size * 0.34, "text-anchor": "middle", "font-size": size, "font-weight": 800, fill: "#2a1238", class: "banner-text" }, l));
  return s("g", {},
    rect(452, 128, 10, 236, "#5b2f1c"), rect(838, 128, 10, 236, "#5b2f1c"),
    rect(440, 122, 420, 204, "#fff8ea", { rx: 6 }), rect(440, 122, 420, 12, "#e4365f", { rx: 4 }), rect(440, 314, 420, 12, "#e4365f", { rx: 4 }),
    s("g", { opacity: text.length ? 0.16 : 0.9, transform: "translate(650 224)" },
      [0, 1].map((ring) => Array.from({ length: 12 }, (_, i) => s("g", { transform: `rotate(${i * 30 + ring * 15}) translate(0 ${ring ? -26 : -50})` }, path("M0-24C14-10 12 14 0 22C-12 14-14-10 0-24Z", ring ? "#ffb21a" : "#e4365f")))), circle(0, 0, 15, "#1c8f7a")),
    text,
    path("M318 362H890L912 398H296Z", "#a85f2e"), rect(296, 396, 616, 14, "#7a4329"));
}

function speaker() {
  return at(384, 366, 1,
    path("M-27 0C-30-62-20-88 0-88C20-88 30-62 27 0Z", "#1c8f7a"), path("M-7-88L0-62L7-88Z", "#fff"), rect(-7, -100, 14, 16, "#a86f48"),
    circle(0, -114, 19, "#a86f48"), path("M-20-114C-24-142 24-142 20-114C14-126-6-130-20-114Z", "#1d1512"),
    circle(-7, -112, 2, "#1d1512"), circle(7, -112, 2, "#1d1512"), line("M-6-104Q0-99 6-104", "#5e3722", 2.2),
    line("M23-66Q48-78 52-104", "#1c8f7a", 13), circle(53, -108, 7.5, "#a86f48"),
    path("M-30-46H30L24 2H-24Z", "#7a4329"), rect(-36, -52, 72, 9, "#5b2f1c", { rx: 3 }), line("M-12-52L-6-74", "#222", 3), circle(-5, -77, 5, "#222"));
}

const steam = (x, y, i) => line(`M${x} ${y}c-9-11 9-17 0-30`, "#fff", 4, { class: "steam", opacity: 0.75, style: `animation-delay:${i * 500}ms` });
const FOOD = {
  "working-buffet": () => [["#f2703a", -62], ["#fff8ea", 0], ["#4c9a3e", 62]].map(([fill, x], i) => s("g", {},
    s("ellipse", { cx: x, cy: -101, rx: 27, ry: 9, fill }), path(`M${x - 29}-101C${x - 27}-76 ${x + 27}-76 ${x + 29}-101Z`, "#d9a441"), rect(x - 12, -82, 24, 6, "#a87a24"), steam(x, -116, i))),
  "snack-box": () => [[-66, 0], [-22, 0], [22, 0], [66, 0], [-44, 1], [0, 1], [44, 1], [-22, 2], [22, 2]].map(([x, level]) => s("g", {},
    rect(x - 20, -101 - level * 25, 40, 24, "#fff8ea", { rx: 3 }), rect(x - 4, -101 - level * 25, 8, 24, "#e4365f"))),
  "premium-plated": () => [-58, 0, 58].map((x) => s("g", {}, s("ellipse", { cx: x, cy: -79, rx: 29, ry: 5, fill: "#fff" }), path(`M${x - 24}-81a24 24 0 0 1 48 0Z`, "#dfe5ec"), line(`M${x - 14}-88a16 16 0 0 1 9-11`, "#fff", 3), circle(x, -108, 4.5, "#d9a441"))),
};
function foodTable(tierId) {
  if (!FOOD[tierId]) return null;
  return at(1030, 392, 1,
    path("M-22-76C-24-138-16-158 0-158C16-158 24-138 22-76Z", "#fff"), circle(0, -176, 17, "#c68a5e"),
    circle(-6, -175, 1.8, "#1d1512"), circle(6, -175, 1.8, "#1d1512"), line("M-5-168Q0-164 5-168", "#5e3722", 2),
    path("M-15-188C-32-206-12-222-3-212C4-226 28-212 15-188Z", "#fff"), rect(-15, -192, 30, 9, "#eadfd0"),
    rect(-104, -76, 208, 82, "#8a3fb0", { rx: 3 }), rect(-110, -80, 220, 13, "#fff8ea", { rx: 4 }),
    Array.from({ length: 8 }, (_, i) => path(`M${-104 + i * 26}-67h26l-13 21Z`, "#ffc42e")), FOOD[tierId]());
}

/** `known` is how many guests were already in the picture, so only new ones walk in. */
export function drawScene({ roomId = "open", startMin = 840, guests = 0, tierId = null, title = "", known = 0, still = false, label } = {}) {
  const id = `scene${++nextId}`, time = timeOfDay(startMin), evening = time === "evening", inside = roomId !== "terrace-lounge" && roomId !== "open";
  const room = ROOMS[roomId] ?? ROOMS.open;
  return s("svg", { viewBox: "0 0 1200 560", preserveAspectRatio: "xMidYMid slice", role: label ? "img" : null, "aria-label": label, "aria-hidden": label ? null : "true", class: `scene ${still ? "still" : ""}` },
    s("defs", {},
      s("linearGradient", { id: `${id}sky`, x1: 0, y1: 0, x2: 0, y2: 1 }, SKY[time].map((c, i) => s("stop", { offset: i / 2, "stop-color": c }))),
      s("radialGradient", { id: `${id}glow` }, s("stop", { offset: 0, "stop-color": "#ffdf8a", "stop-opacity": 0.75 }), s("stop", { offset: 1, "stop-color": "#ffdf8a", "stop-opacity": 0 })),
      s("radialGradient", { id: `${id}dusk`, cx: 0.54, cy: 0.42, r: 0.75 }, s("stop", { offset: 0.1, "stop-color": "#2a1250", "stop-opacity": 0 }), s("stop", { offset: 1, "stop-color": "#1c0f42", "stop-opacity": 0.62 }))),
    room(id),
    stage(title), guests ? speaker() : null, foodTable(tierId),
    evening && rect(0, 0, 1200, 560, `url(#${id}dusk)`),
    roomId !== "terrace-lounge" && garland(1200, inside ? 6 : 5, 12, 40),
    evening && lights(id, roomId === "terrace-lounge" ? 96 : 66, 26),
    crowd(guests, known, still));
}
