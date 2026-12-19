// Turns the step-sensitivity results (analyze.py's summary.json) into the
// scales Randomize draws on: src/lib/randomizer/audibleScales.json.
//
// Per setting, the median change of each step along its slider, each step's
// share mixed with an even share (`even`) so no stretch is left out and the
// unchecked measure isn't trusted all the way, gives the share of change
// reached at each point. With a fine run (make.mjs's fine mode), the stretch
// Randomize draws in takes the fine curve, scaled to the share the coarse
// curve gives that stretch.
//
// Usage (from the repo root): node data/sweep/export.mjs [run] [even] [fineRun]
//   node data/sweep/export.mjs main 0.3 fine
import fs from "node:fs";
import { ranges } from "../../src/lib/ranges.js";

const [run = "main", evenArg = "0.3", fineRun] = process.argv.slice(2);
const even = Number(evenArg);
const read = (name, file) => JSON.parse(fs.readFileSync(new URL(`./${name}/${file}`, import.meta.url)));
const summary = read(run, "summary.json");
const fine = fineRun && { ...read(fineRun, "summary.json"), ranges: read(fineRun, "sounds.json").fineRanges };

// The settings Randomize draws on a scale, placed as the sweep placed them.
const logSettings = ["attack", "decay", "release", "glideTime", "filterCutoff", "filter2Cutoff", "noiseLevel", "toneCutoff", "reverbDecay", "osc.gain"];
const linearSettings = ["sustain", "drive", "delayFeedback", "delayMix", "reverbMix", "chorusMix", "osc.unisonSpread"];
const rangeOf = (name) => (name.startsWith("osc.") ? ranges.osc[name.slice(4)] : ranges[name]);

// Cumulative shares from a slider result's step medians (null if too thin).
function cumulative(result) {
  if (!result || result.n < 3) return null;
  const steps = result.steps.map((s) => Math.max(0, s.median));
  const total = steps.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  const cum = [0];
  for (const s of steps) cum.push(cum.at(-1) + (1 - even) * (s / total) + even / steps.length);
  cum[cum.length - 1] = 1;
  return cum;
}
const lerp = (x, xs, ys) => {
  let k = 0;
  while (k < xs.length - 2 && xs[k + 1] < x) k++;
  return ys[k] + ((x - xs[k]) / (xs[k + 1] - xs[k])) * (ys[k + 1] - ys[k]);
};
const round = (x) => Number(x.toFixed(4));

const out = { source: `data/sweep/${[run, fineRun].filter(Boolean).join(" + ")} (${new Date().toISOString().slice(0, 10)})`, even, settings: {} };
for (const name of [...logSettings, ...linearSettings]) {
  const cum = cumulative(summary.sliders[name]);
  if (!cum) continue;
  let pts = summary.grid.map((p, k) => [p, cum[k]]);
  const fineCum = fine && cumulative(fine.sliders[name]);
  if (fineCum) {
    const { lo, hi } = fine.ranges[name];
    const [cLo, cHi] = [lo, hi].map((x) => lerp(x, summary.grid, cum));
    pts = [
      ...pts.filter(([p]) => p < lo - 1e-6),
      ...fine.grid.map((g, k) => [lo + g * (hi - lo), cLo + fineCum[k] * (cHi - cLo)]),
      ...pts.filter(([p]) => p > hi + 1e-6),
    ];
  }
  const { min, max } = rangeOf(name);
  out.settings[name] = { min, max, log: logSettings.includes(name), n: summary.sliders[name].n, fineN: fineCum ? fine.sliders[name].n : 0, points: pts.map(([p]) => round(p)), cum: pts.map(([, c]) => round(c)) };
}
fs.writeFileSync(new URL("../../src/lib/randomizer/audibleScales.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
for (const [k, v] of Object.entries(out.settings)) console.log(k.padEnd(18), v.points.map((p, i) => `${p}:${v.cum[i]}`).join(" "));
