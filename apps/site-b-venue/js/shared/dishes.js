// Copied from apps/shared/dishes.js by scripts/sync-shared.mjs. Edit that file, not this one.
// Pictures of the food, seen from above. Plain SVG shapes, no image files.
const NS = "http://www.w3.org/2000/svg";
function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) el.setAttribute(k, v);
  el.append(...kids.flat(Infinity).filter(Boolean));
  return el;
}
const circle = (cx, cy, r, fill, more = {}) => s("circle", { cx, cy, r, fill, ...more });
const path = (d, fill, more = {}) => s("path", { d, fill, ...more });
const around = (n, r, draw, turn = 0) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2 + turn;
  return draw(200 + Math.cos(a) * r, 200 + Math.sin(a) * r, i, (a * 180) / Math.PI);
});
const leaf = (x, y, a, size = 1) => path("M0-13C9-5 8 8 0 14C-8 8-9-5 0-13Z", "#2e8b4a", { transform: `translate(${x} ${y}) rotate(${a}) scale(${size})` });
const bowl = (x, y, r, fill, ...bits) => s("g", { transform: `translate(${x} ${y})` }, circle(0, 4, r + 7, "#0002"), circle(0, 0, r + 6, "#e2e6ea"), circle(0, 0, r + 1, "#aeb6bf"), circle(0, 0, r, fill), bits);

const DISHES = {
  // A thali: rice in the middle, bowls around it, bread and a sweet.
  "working-buffet": () => [
    circle(200, 206, 188, "#0002"), circle(200, 200, 188, "#eef1f4"), circle(200, 200, 176, "#c8ced5"), circle(200, 200, 170, "#dde2e7"),
    circle(200, 200, 56, "#fffdf5"), around(26, 36, (x, y, i, a) => path("M-5 0Q0-3 5 0Q0 3-5 0Z", "#e9e0c8", { transform: `translate(${x + (i % 3) * 6 - 6} ${y + (i % 4) * 5 - 7}) rotate(${a * 3})` })), leaf(200, 192, 30), leaf(211, 204, 100, 0.8),
    bowl(200, 82, 40, "#e2571e", circle(-12, -6, 9, "#fff3d9"), circle(13, 4, 9, "#fff3d9"), circle(-2, 15, 8, "#fff3d9"), leaf(3, -18, 60, 0.8)),
    bowl(304, 146, 38, "#3f8f3a", [[-12, -8], [10, -12], [13, 10], [-9, 13]].map(([x, y]) => path(`M${x - 7} ${y - 7}h14v14h-14Z`, "#fffaf0", { transform: `rotate(${x * 3} ${x} ${y})` }))),
    bowl(98, 146, 38, "#f2b21d", circle(-10, 4, 4, "#8a2a14"), circle(9, -9, 4, "#8a2a14"), circle(12, 12, 3, "#8a2a14"), leaf(-4, -14, 140, 0.8)),
    s("g", { transform: "translate(110 276) rotate(-24)" }, path("M-62 0C-58-34 42-46 58-12C66 22-52 38-62 0Z", "#f3c67c"), [[-34, -4, 8], [-8, -14, 7], [18, -6, 9], [38, -14, 5], [-14, 9, 6], [12, 12, 5]].map(([x, y, r]) => circle(x, y, r, "#c07b35", { opacity: 0.75 }))),
    bowl(262, 300, 33, "#fff6e0", circle(-9, -3, 11, "#a8501f"), circle(11, 5, 11, "#a8501f"), circle(-12, -7, 3, "#d98a52"), circle(8, 1, 3, "#d98a52")),
    path("M332 222a27 27 0 0 1-8 50Z", "#c8e04a"), path("M331 230a20 20 0 0 1-6 35Z", "#eaf5a0"),
  ],
  // An open box with four compartments.
  "snack-box": () => [
    s("rect", { x: 40, y: 54, width: 320, height: 304, rx: 22, fill: "#0002" }), s("rect", { x: 40, y: 46, width: 320, height: 304, rx: 22, fill: "#c4183c" }),
    [[56, 62, 172, 132, "#fff3d9"], [240, 62, 104, 132, "#ffe0e4"], [56, 206, 104, 128, "#e3f3df"], [172, 206, 172, 128, "#fff3d9"]].map(([x, y, width, height, fill]) => s("rect", { x, y, width, height, rx: 12, fill })),
    [[104, 134, -8], [178, 128, 14]].map(([x, y, a]) => s("g", { transform: `translate(${x} ${y}) rotate(${a})` }, path("M0-46Q8-46 42 26Q44 36 32 36H-32Q-44 36-42 26Q-8-46 0-46Z", "#dc8a2c"), path("M0-46Q8-46 42 26L10 20Z", "#f0a94c"), [-28, -14, 0, 14, 28].map((v) => path(`M${v - 6} 36q6-11 12 0Z`, "#b5661a")))),
    around(9, 26, (x, y, i, a) => path("M0 0C10-7 26-6 32 0C26 6 10 7 0 0Z", i % 2 ? "#ff8a1f" : "#ffa53a", { transform: `translate(${x + 92} ${y - 72}) rotate(${a})` })), circle(292, 128, 27, "#ff9d2e"), circle(292, 128, 17, "#ffb95c"), circle(292, 128, 7, "#e5760c"),
    circle(108, 270, 40, "#fff"), circle(108, 270, 32, "#b5703c"), path("M84 262q12-9 24 0t24 0", "none", { stroke: "#e7c39c", "stroke-width": 4 }), path("M88 278q10-7 20 0t20 0", "none", { stroke: "#e7c39c", "stroke-width": 4 }),
    [[216, 252], [266, 246], [312, 262], [238, 294], [290, 300]].map(([x, y], i) => s("g", {}, circle(x, y, 21, "#c96f22"), circle(x - 5, y - 5, 12, "#e08d3c"), i % 2 ? leaf(x + 6, y, 40, 0.6) : null)),
  ],
  // A dark plate with one careful arrangement.
  "premium-plated": () => [
    circle(200, 206, 188, "#0002"), circle(200, 200, 188, "#1f2a4a"), circle(200, 200, 180, "#2b3a63"), circle(200, 200, 128, "#1f2a4a"),
    path("M108 236C120 130 230 96 296 158C262 140 156 154 132 250Z", "#ffb21a"), [[300, 176, 8], [308, 200, 6], [306, 221, 4.5], [301, 238, 3]].map(([x, y, r]) => circle(x, y, r, "#ffb21a")),
    [[172, 208, -28], [212, 222, -10], [250, 214, 12]].map(([x, y, a]) => s("g", { transform: `translate(${x} ${y}) rotate(${a})` }, s("rect", { x: -20, y: -30, width: 40, height: 60, rx: 13, fill: "#d9662b" }), s("rect", { x: -20, y: -30, width: 40, height: 60, rx: 13, fill: "none", stroke: "#8d3512", "stroke-width": 4 }), path("M-14-12L14-18M-14 4L14-2M-14 20L14 14", "none", { stroke: "#8d3512", "stroke-width": 5, "stroke-linecap": "round" }))),
    [[176, 168], [204, 176], [236, 172]].map(([x, y]) => s("g", {}, circle(x, y, 10, "#e4365f"), circle(x, y, 5, "#ffd1da"))),
    leaf(190, 160, 20, 1.2), leaf(222, 162, -40, 1.2), leaf(254, 178, 70, 1.1),
    around(7, 9, (x, y, i, a) => path("M0 0C6-5 17-5 21 0C17 5 6 5 0 0Z", "#fff", { transform: `translate(${x - 52} ${y + 66}) rotate(${a})` })), circle(148, 266, 6, "#ffc42e"),
  ],
};
export const drawDish = (tierId) => s("svg", { viewBox: "0 0 400 400", "aria-hidden": "true" }, (DISHES[tierId] ?? DISHES["working-buffet"])());
