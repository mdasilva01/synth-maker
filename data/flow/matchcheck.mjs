// Part matching mustn't change a sound: decode Chaos rolls before and after
// parts.py reorders their slots, and compare what's heard, with slots and
// routes compared by content rather than by number.
import { readFileSync } from "node:fs";
import { initialPatchState } from "../../src/lib/patchDefaults.js";
import { compact } from "../../src/lib/walk/positions.js";

const { before, after } = JSON.parse(readFileSync(new URL("./out/matchcheck.json", import.meta.url), "utf8"));
const base = { ...initialPatchState, synthType: "lead" };
const plain = (o, drop) => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k]) => !drop.includes(k)).sort()));
function heard(u) {
  const p = compact.fromPositions(base, u);
  const oscs = Object.fromEntries(p.oscillators.filter((o) => o.added && o.enabled).map((o) => [`osc${o.id}`, plain(o, ["id"])]));
  const mods = Object.fromEntries(p.modulation.modulators.filter((m) => m.enabled).map((m) => [m.id, plain(m, ["id"])]));
  const name = (ref) => {
    if (!ref) return "none";
    const [part, aspect] = ref.split(".");
    return (oscs[part] ?? mods[part] ?? part) + (aspect ? `.${aspect}` : "");
  };
  // A route is heard if its source and target are (a switched-off part's routes do nothing).
  const live = (ref) => !ref || !/^(osc|lfo|env)\d/.test(ref) || Boolean(oscs[ref.split(".")[0]] ?? mods[ref.split(".")[0]]);
  const routes = p.modulation.routes.filter((r) => r.enabled && live(r.source) && live(r.target)).map((r) => `${name(r.source)} > ${name(r.target)} via ${name(r.via)} ${r.amount}`);
  const rest = plain(p, ["oscillators", "modulation"]);
  return JSON.stringify([rest, Object.values(oscs).sort(), Object.values(mods).sort(), routes.sort()]);
}
let same = 0;
before.forEach((u, i) => (heard(u) === heard(after[i]) ? same++ : console.log("differs:", i)));
console.log(`${same} of ${before.length} Chaos rolls sound the same after matching`);
