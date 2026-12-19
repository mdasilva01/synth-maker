// The flow's training set: Randomize rolls (targets, labelled with every
// word the roll records: its categories and its hidden picks) and Chaos
// rolls (starting points), each as walk positions
// (src/lib/walk/positions.js, the compact layout: drawn shapes as 32
// heights), stored as half floats. Writes data/flow/out/.
//   node data/flow/make.mjs [rolls of each, 100000]
import { mkdirSync, writeFileSync } from "node:fs";
import { initialPatchState } from "../../src/lib/patchDefaults.js";
import { rollChaos } from "../../src/lib/randomizer/rollChaos.js";
import { seededRandom } from "../../src/lib/randomizer/rollKit.js";
import { rollPatch } from "../../src/lib/randomizer/rollPatch.js";
import { compact } from "../../src/lib/walk/positions.js";

// Chaos rolls are read with Type "lead": only off parts' depth depends on it.
export const chaosPatch = (seed) => ({ ...initialPatchState, ...rollChaos(initialPatchState, { random: seededRandom(seed) }), synthType: "lead" });
export const chaosSeed = (k) => 2000000 + k;
// Every label a roll records.
export const labelAxes = ["type", "character", "motion", "quality", "density", "variant", "spread", "widePan"];

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2] ?? 100000);
  const out = new URL("./out/", import.meta.url);
  mkdirSync(out, { recursive: true });
  const { coordinates, toPositions } = compact;
  const dims = coordinates.length;
  const targets = new Float16Array(n * dims);
  const labels = [];
  for (let k = 0; k < n; k++) {
    const picks = {};
    const patch = { ...initialPatchState, ...rollPatch(initialPatchState, { random: seededRandom(1000000 + k), picks }) };
    targets.set(toPositions(patch), k * dims);
    labels.push([patch.synthType, patch.synthCharacter, patch.synthMotion, patch.synthQuality, picks.density, picks.variant ?? "none", String(picks.spread), String(picks.widePan)]);
  }
  writeFileSync(new URL("targets.f16", out), Buffer.from(targets.buffer));
  const starts = new Float16Array(n * dims);
  for (let k = 0; k < n; k++) starts.set(toPositions(chaosPatch(chaosSeed(k))), k * dims);
  writeFileSync(new URL("starts.f16", out), Buffer.from(starts.buffer));
  writeFileSync(new URL("meta.json", out), JSON.stringify({ n, dims, names: coordinates.map((c) => c.name), labelAxes, labels }));
  console.log(`${n} targets and ${n} starts, ${dims} positions each`);
}
