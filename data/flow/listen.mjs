// A training run's paths (data/flow/out/runs/<run>/paths.json, from
// train.py) as
// patches to play: each point read out with walk positions (compact
// layout) on top of its Chaos roll, which supplies only what positions
// leave alone (the name, the labels, the section switches). Writes
// out/runs/<run>/listen.json for index.html, and makes it the page's run
// (out/runs/index.json).
//   node data/flow/listen.mjs <run>
import { readFileSync, writeFileSync } from "node:fs";
import { writePatch } from "../../src/lib/patchFile.js";
import { compact } from "../../src/lib/walk/positions.js";
import { chaosPatch, chaosSeed } from "./make.mjs";

const { fromPositions } = compact;

const runs = new URL("./out/runs/", import.meta.url);
const dir = new URL(`./${process.argv[2]}/`, runs);
const { type, guidance, paths, report } = JSON.parse(readFileSync(new URL("paths.json", dir), "utf8"));
const sounds = paths.map(({ chaos, axis, word, points, scores }) => {
  const base = { ...chaosPatch(chaosSeed(chaos)), synthType: type };
  return { chaos, axis, word, scores, points: Object.fromEntries(Object.entries(points).map(([t, u]) => [t, writePatch(fromPositions(base, u))])) };
});
// The flow run behind it (for the page's shuffle): the name without "-g<guidance>[-past]".
const model = process.argv[2].replace(/-g[\d.]+(-past)?$/, "");
writeFileSync(new URL("listen.json", dir), JSON.stringify({ type, guidance, model, report, sounds }));
// The page shows one run: the one made last.
writeFileSync(new URL("index.json", runs), JSON.stringify([process.argv[2]]));
console.log(`${sounds.length} paths written`);
