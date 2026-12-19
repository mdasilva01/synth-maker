// The render check: samples.json (sample.py) decoded to patches and written
// as render jobs for the sweep's render page, so they're rendered and
// measured offline exactly as the sweep was:
//   node data/flow/measure.mjs <run>
//   python3 data/checkup/scripts/server.py sweep-flowcheck-<run>
//   open /data/sweep/render.html?run=flowcheck-<run>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { initialPatchState } from "../../src/lib/patchDefaults.js";
import { writePatch } from "../../src/lib/patchFile.js";
import { compact } from "../../src/lib/walk/positions.js";

// A second argument picks another sample file (samples-<tag>.json, e.g. past);
// its jobs go to the same render run, so one collector covers both.
const [run, tag] = process.argv.slice(2);
const rows = JSON.parse(readFileSync(new URL(`./out/runs/${run}/samples${tag ? `-${tag}` : ""}.json`, import.meta.url), "utf8"));
const base = { ...initialPatchState, synthType: "lead" };
const jobs = rows.map(({ id, u }) => ({ id, type: "lead", patch: writePatch(compact.fromPositions(base, u)) }));
const dir = new URL(`../sweep/flowcheck-${run}/`, import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL("jobs.json", dir), JSON.stringify(jobs));
console.log(jobs.length, "jobs");
