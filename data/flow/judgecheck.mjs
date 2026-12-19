// Patches to test the judge on, written in walk positions (compact layout):
// the sound check-up's rated sounds (your Good / OK / Bad on whether each
// fits its word) and the sweep's rendered sounds (measured audio). Writes
// data/flow/out/judgecheck.{f32,json}.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readPatch } from "../../src/lib/patchFile.js";
import { compact } from "../../src/lib/walk/positions.js";

const gz = (path) => gunzipSync(readFileSync(new URL(path, import.meta.url))).toString();
const rows = [];
for (const s of JSON.parse(gz("../checkup/ratings.json.gz")).sounds) {
  rows.push({ set: "checkup", id: s.id, pass: s.pass, option: s.option, rating: s.rating, tags: s.tags, labels: { ...s.categories, ...s.picks }, patch: s.patch });
}
const measures = new Map(gz("../checkup/renders/sweep-main.jsonl.gz").trim().split("\n").map((line) => JSON.parse(line)).map((r) => [r.id, r.measures]));
for (const job of JSON.parse(readFileSync(new URL("../sweep/main/jobs.json", import.meta.url), "utf8"))) {
  const m = measures.get(job.id);
  if (!m) continue;
  const { spectrum, env, ...flat } = m;
  rows.push({ set: "sweep", id: job.id, labels: { type: job.type, ...job.patch.randomizer }, measures: flat, patch: job.patch });
}
const D = compact.coordinates.length;
const X = new Float32Array(rows.length * D);
rows.forEach((row, k) => X.set(compact.toPositions(readPatch(row.patch)), k * D));
writeFileSync(new URL("./out/judgecheck.f32", import.meta.url), Buffer.from(X.buffer));
writeFileSync(new URL("./out/judgecheck.json", import.meta.url), JSON.stringify(rows.map(({ patch, ...row }) => row)));
console.log(rows.filter((r) => r.set === "checkup").length, "check-up sounds,", rows.filter((r) => r.set === "sweep").length, "sweep sounds");
