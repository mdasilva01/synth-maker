// The audit: every category config (Type x Character x Motion x Quality,
// 1,386 of them) rolled 3 times, each with a different Density, so that
// across all configs every Density comes up equally often. Labelled blind on
// data/audit/index.html.
//
// Order: round 1 has every config once, then round 2, then round 3, each
// shuffled, so stopping after any round still covers everything evenly.
//
// Writes data/audit/sounds.json.gz: [{ id, round, seed, categories (with
// density), picks, patch }], the patch as a patch file (lib/patchFile.js),
// so each sound can be played again exactly whatever Randomize becomes.
//
// Usage (from the repo root): node data/audit/make.mjs
import fs from "node:fs";
import zlib from "node:zlib";
import { characterOptions, densityOptions, initialPatchState, motionOptions, qualityOptions, synthTypeOptions } from "../../src/lib/patchDefaults.js";
import { writePatch } from "../../src/lib/patchFile.js";
import { rollPatch } from "../../src/lib/randomizer/rollPatch.js";
import { seededRandom } from "../../src/lib/randomizer/rollKit.js";

const ids = (options) => options.map((option) => option.id);
const densities = ids(densityOptions);
const configs = [];
for (const type of ids(synthTypeOptions))
  for (const character of ids(characterOptions))
    for (const motion of ids(motionOptions)) for (const quality of ids(qualityOptions)) configs.push({ type, character, motion, quality });

// Config c gets Densities c, c+2, c+4 (mod 6) in rounds 1-3: three different
// ones, and each Density equally often in every round.
const shuffle = (list, seed) => {
  const random = seededRandom(seed);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};
const sounds = [];
for (let round = 1; round <= 3; round++) {
  const batch = configs.map((config, c) => {
    const seed = 300000 + round * 10000 + c;
    const categories = { ...config, density: densities[(c + 2 * (round - 1)) % densities.length] };
    const picks = {};
    const patch = {
      ...initialPatchState,
      ...rollPatch(initialPatchState, { categories, random: seededRandom(seed), picks }),
      synthType: config.type, synthCharacter: config.character, synthMotion: config.motion, synthQuality: config.quality,
    };
    return { id: `r${round}-${c}`, round, seed, categories, picks, patch: writePatch(patch) };
  });
  sounds.push(...shuffle(batch, round));
}
const out = new URL("./sounds.json.gz", import.meta.url);
fs.writeFileSync(out, zlib.gzipSync(JSON.stringify(sounds), { level: 9 }));
console.log(`${sounds.length} sounds (${configs.length} configs x 3) -> data/audit/sounds.json.gz, ${(fs.statSync(out).size / 1e6).toFixed(2)} MB`);
