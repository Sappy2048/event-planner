// Copied from apps/shared/vendor-page.js by scripts/sync-shared.mjs. Edit that file, not this one.
// What both vendor pages share: the test-fault panel and keeping the page up to date.
import { h, $ } from "./dom.js";
import { readFaults, saveFaults } from "./faults.js";

export function mountFaults() {
  const faults = readFaults();
  const change = (name, value) => { faults[name] = value; saveFaults(faults); };
  const check = (name, label) => {
    const box = h("input", { type: "checkbox", onchange: (e) => change(name, e.target.checked) });
    box.checked = faults[name];
    return h("label", {}, box, label);
  };
  const stall = h("select", { onchange: (e) => change("stall_ms", Number(e.target.value)) },
    [[0, "No delay"], [3000, "3 seconds"], [10000, "10 seconds"]].map(([ms, text]) => h("option", { value: ms }, text)));
  stall.value = String(faults.stall_ms);
  $("#faults").replaceChildren(
    h("label", {}, "Delay every answer by ", stall),
    check("verbose_policy_dump", "Send far too much policy text"),
    check("strict_impossible_rule", "Refuse everything with a rule nobody can meet"));
}

/** Redraw now, when the visitor comes back, and every few seconds while visible. */
export function keepFresh(refresh) {
  const run = () => {
    if (document.hidden) return;
    refresh().then(() => ($("#offline").hidden = true), () => ($("#offline").hidden = false));
  };
  run();
  setInterval(run, 4000);
  document.addEventListener("visibilitychange", run);
  return run;
}
