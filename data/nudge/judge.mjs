// The taste judge's "not Good" chance (src/lib/judges.js) for every render
// of a nudge run. Usage: node data/nudge/judge.mjs <run>
// Reads data/checkup/renders/nudge-<run>.jsonl and data/nudge/<run>/jobs.json,
// writes data/nudge/<run>/judge.json ({ id: chance or null }).
import fs from "node:fs";
import zlib from "node:zlib";
import { notGoodChance } from "../../src/lib/judges.js";

const run = process.argv[2] ?? "small";
const jobs = JSON.parse(fs.readFileSync(new URL(`./${run}/jobs.json`, import.meta.url)));
const typeOf = Object.fromEntries(jobs.map((job) => [job.id, job.type]));
// The collector writes nudge-<run>.jsonl; the committed copy is gzipped.
const raw = new URL(`../checkup/renders/nudge-${run}.jsonl`, import.meta.url);
const text = fs.existsSync(raw) ? fs.readFileSync(raw, "utf8") : zlib.gunzipSync(fs.readFileSync(new URL(`${raw.href}.gz`))).toString("utf8");
const lines = text.trim().split("\n");
const out = {};
for (const line of lines) {
  const { id, measures } = JSON.parse(line);
  out[id] = notGoodChance(typeOf[id], measures);
}
fs.writeFileSync(new URL(`./${run}/judge.json`, import.meta.url), JSON.stringify(out));
console.log(`${Object.keys(out).length} judged`);
