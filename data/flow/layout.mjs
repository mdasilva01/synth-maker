// The compact layout's structure, for the token model and part matching
// (train.py): which positions belong to which part (token), and each
// choice's options. Writes data/flow/out/layout.json.
import { writeFileSync } from "node:fs";
import { compact } from "../../src/lib/walk/positions.js";

const { coordinates } = compact;
// A coordinate's part: oscN, lfoN, envN, routeN, or the global token.
const partOf = (name) => {
  const m = name.match(/^(osc|lfo|env|route)(\d+)(?:\.|$)/);
  return m ? { kind: m[1], slot: Number(m[2]) - 1 } : { kind: "global", slot: 0 };
};
const kinds = {};
coordinates.forEach((c, k) => {
  const { kind, slot } = partOf(c.name);
  kinds[kind] ??= [];
  (kinds[kind][slot] ??= []).push(k);
});
// Every slot of a kind has the same coordinates in the same order.
for (const [kind, slots] of Object.entries(kinds)) {
  const strip = (k) => coordinates[k].name.replace(/^(osc|lfo|env|route)\d+/, "$1");
  slots.forEach((list) => list.forEach((k, i) => {
    if (strip(k) !== strip(slots[0][i])) throw new Error(`${kind}: slots differ at ${coordinates[k].name}`);
  }));
}
const choices = Object.fromEntries(coordinates.flatMap((c, k) => (c.range?.options ? [[k, c.range.options.map(String)]] : [])));
writeFileSync(new URL("./out/layout.json", import.meta.url), JSON.stringify({ names: coordinates.map((c) => c.name), kinds, choices }));
console.log(Object.fromEntries(Object.entries(kinds).map(([kind, slots]) => [kind, `${slots.length} × ${slots[0].length}`])));
