// How often Randomize uses each part, per Type: the share of rolls with it
// on. The walk's off stretch (src/lib/walk/positions.js) comes from it.
//   node data/walk/partUse.mjs [rolls per Type, 3000]
import { writeFileSync } from "node:fs";
import { initialPatchState, synthTypeOptions } from "../../src/lib/patchDefaults.js";
import { rollPatch } from "../../src/lib/randomizer/rollPatch.js";
import { seededRandom } from "../../src/lib/randomizer/rollKit.js";
import { allParts, partsOn } from "../../src/lib/walk/positions.js";

const n = Number(process.argv[2] ?? 3000);
const types = {};
synthTypeOptions.forEach(({ id }, t) => {
  const counts = Object.fromEntries(allParts.map(([name]) => [name, 0]));
  for (let s = 0; s < n; s++) {
    const patch = { ...initialPatchState, ...rollPatch(initialPatchState, { categories: { type: id }, random: seededRandom(700000 + t * 100000 + s) }) };
    for (const [name, on] of Object.entries(partsOn(patch))) if (on) counts[name]++;
  }
  types[id] = Object.fromEntries(Object.entries(counts).map(([name, c]) => [name, Number((c / n).toFixed(4))]));
});
writeFileSync(new URL("../../src/lib/walk/partUse.json", import.meta.url), JSON.stringify({ rollsPerType: n, types }, null, 1) + "\n");
const shown = ["osc3", "osc5", "noise", "object", "filter2", "chorus", "reverb", "lfo1", "lfo3", "env1", "env3", "route1", "route4", "route8", "osc1.wave.p3", "lfo1.shape.p3"];
console.table(Object.fromEntries(Object.entries(types).map(([t, v]) => [t, Object.fromEntries(shown.map((k) => [k, v[k]]))])));
