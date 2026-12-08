// Round 3 (the by-ear test): 30 fresh rolls per Type, with seeds no model has
// seen (3001+), each Type's Character, Motion and Quality picked at random
// as a free Randomize would. Writes round3/rolls.json (id, type, categories,
// picks, patch file) for the render page and round3_pick.py.
// Usage (from the repo root): node data/checkup/round3/roll.mjs [name]
// With a name, the same seeds roll again with the current code into
// round3/rolls-<name>.json, ids r3<name>:<type>:<seed> (to measure a change
// against the rated rolls, which rolls.json keeps).
import fs from "node:fs";
import { characterOptions, initialPatchState, motionOptions, qualityOptions, synthTypeOptions } from "../../../src/lib/patchDefaults.js";
import { writePatch } from "../../../src/lib/patchFile.js";
import { rollPatch } from "../../../src/lib/randomizer/rollPatch.js";
import { seededRandom } from "../../../src/lib/randomizer/rollKit.js";

const name = process.argv[2] ?? "";
const perType = 30;
const types = synthTypeOptions.map((option) => option.id).filter((type) => type !== "impact");
const rolls = [];
types.forEach((type, typeIndex) => {
  for (let n = 0; n < perType; n++) {
    const seed = 3001 + typeIndex * 100 + n;
    const choose = seededRandom(seed * 7 + 1);
    const pickOf = (options) => options[Math.floor(choose() * options.length)].id;
    const categories = { type, character: pickOf(characterOptions), motion: pickOf(motionOptions), quality: pickOf(qualityOptions) };
    const picks = {};
    const patch = {
      ...initialPatchState,
      ...rollPatch(initialPatchState, { categories, random: seededRandom(seed), picks }),
      synthType: type,
      synthCharacter: categories.character,
      synthMotion: categories.motion,
      synthQuality: categories.quality,
    };
    rolls.push({ id: `r3${name}:${type}:${seed}`, type, seed, categories, picks, patch: writePatch(patch) });
  }
});
fs.writeFileSync(new URL(name ? `./rolls-${name}.json` : "./rolls.json", import.meta.url), JSON.stringify(rolls));
console.log(`${rolls.length} rolls, ${types.length} Types`);
