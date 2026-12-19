// How much each position changes the sound, for the audible pairing metric
// (data/flow/metric.py). Every weight is in the step-sensitivity sweep's
// units (data/sweep/main/summary.json: the drift test's distance between
// renders), and every cost is a squared distance:
//   - a number of a part that sounds in both rolls: (weight × change)²,
//     weight = the sweep's length for that slider (its whole range);
//   - a part on in one roll only: (the sweep's cost of turning it off)²;
//     its settings then count for nothing, nor do settings of parts off in both;
//   - a choice of a part that sounds in both: 0 if the same option, else
//     (the sweep's cost of that switch)²;
//   - a route: its amount (target's weight × signed depth) counts if it's
//     live (on, source on, target on); two routes in a slot with the same
//     target differ by their amounts (fully alike with the same source and
//     via, half alike otherwise), routes to different targets both count.
// Settings the sweep didn't measure get a stated stand-in; they're listed
// in "guessed".
// Writes data/flow/out/metric.json.
import { readFileSync, writeFileSync } from "node:fs";
import { compact } from "../../src/lib/walk/positions.js";

const sweep = JSON.parse(readFileSync(new URL("../sweep/main/summary.json", import.meta.url), "utf8"));
const { coordinates } = compact;
const names = coordinates.map((c) => c.name);
const at = (name) => names.indexOf(name);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const slider = Object.fromEntries(Object.entries(sweep.sliders).map(([k, v]) => [k, v.length.median]));
const routeWeights = Object.entries(slider).filter(([k]) => k.startsWith("route.")).map(([, v]) => v);
const choiceCosts = Object.entries(sweep.choices).filter(([k]) => k.includes(" -> ")).map(([, v]) => v.median);
const defaults = { slider: median(Object.values(slider)), route: median(routeWeights), choice: median(choiceCosts), pitch: Math.max(...Object.values(slider)) };
const guessed = [];

// Which part each position belongs to: the index of the part's switch, or -1 (always sounds).
const switchOf = {
  ...Object.fromEntries(compact.allParts.map(([part, , , presence]) => [part, at(presence ?? part)])),
};
function owner(name) {
  const m = name.match(/^(osc\d+|lfo\d+|env\d+|route\d+)/);
  if (m) return switchOf[m[1]];
  const prefixes = [["object.", "object"], ["noise", "noise"], ["filter2", "filter2"], ["filter", "filter"], ["distortion", "drive"], ["drive", "drive"],
    ["bitcrush", "crush"], ["ringMod", "ring"], ["chorus", "chorus"], ["delay", "delay"], ["reverb", "reverb"], ["ott", "ott"]];
  const hit = prefixes.find(([p]) => name.startsWith(p));
  return hit ? switchOf[hit[1]] : -1;
}
const switches = new Set(Object.values(switchOf));

// The sweep's name for a position's slider, if it measured one.
const sweepName = (name) => name.replace(/^osc\d+\./, "osc.");
const stand = { bitcrushBits: "bitcrushAmount", filter2Keytrack: "filterKeytrack", "object.strikeU": "object.hardness", "object.strikeV": "object.hardness", "object.stretch": "object.decay" };
function weightOf(name) {
  if (slider[sweepName(name)] !== undefined) return slider[sweepName(name)];
  if (/^osc\d+\.(octave|semi)$/.test(name)) return guess(name, defaults.pitch, "pitch: the largest slider weight");
  if (stand[name]) return guess(name, slider[stand[name]], `as ${stand[name]}`);
  if (/^(lfo|env)\d+\./.test(name)) return guess(name, defaults.route, "modulator setting: median route weight");
  return guess(name, defaults.slider, "median slider weight");
}
function guess(name, w, why) {
  guessed.push(`${name}: ${why}`);
  return w;
}

// Cost of switching parts off, from the sweep's "off" renders.
const offName = { noise: "noiseEnabled", object: "modal.enabled", filter: "filterEnabled", filter2: "filter2Enabled", drive: "driveEnabled", crush: "bitcrushEnabled",
  ring: "ringModEnabled", chorus: "chorusEnabled", delay: "delayEnabled", reverb: "reverbEnabled", ott: "ottEnabled" };
function offCost(part) {
  if (offName[part]) return sweep.off[offName[part]].median ?? sweep.off[offName[part]];
  if (/^osc\d/.test(part)) return guess(part, slider["osc.gain"], "oscillator off: as its whole gain range");
  return 0; // modulators and routes are heard only through routes, which count their amounts
}

// A choice's cost table, from the sweep's measured switches (both ways averaged).
const sweepChoice = (name) => (/^osc\d+\.type$/.test(name) ? "osc.main.type" : name);
function costTable(name, options) {
  const key = sweepChoice(name);
  const measured = (a, b) => sweep.choices[`${key}: ${a} -> ${b}`]?.median;
  const own = Object.entries(sweep.choices).filter(([k]) => k.startsWith(`${key}: `)).map(([, v]) => v.median);
  const fallback = own.length ? median(own) : defaults.choice;
  if (!own.length) guessed.push(`${name}: median choice cost`);
  return options.map((a) => options.map((b) => {
    if (a === b) return 0;
    const both = [measured(a, b), measured(b, a)].filter((x) => x !== undefined);
    return (both.length ? both.reduce((s, x) => s + x, 0) / both.length : fallback) ** 2;
  }));
}

// Route targets: each option's weight and the part it needs to be on.
const routeTarget = coordinates[at("route1.target")].range.options;
const routeSource = coordinates[at("route1.source")].range.options;
const routeVia = coordinates[at("route1.via")].range.options.map(String);
const targetFamily = { res1: "filterResonance", res2: "filter2Resonance", noise: "noiseLevel", object: "object.level", tone: "toneCutoff", crush: "bitcrushAmount", ring: "ringModMix" };
function targetWeight(t) {
  const aspect = t.match(/^osc\d+\.(\w+)$/)?.[1];
  const key = aspect ? { level: "route.amp", pitch: "route.pitch", pan: "route.pan", fm: "osc.fmIndex", position: "route.position" }[aspect] : slider[`route.${t}`] !== undefined ? `route.${t}` : targetFamily[t];
  if (key && slider[key] !== undefined) return slider[key];
  return guess(`route target ${t}`, defaults.route, "median route weight");
}
const partOfRef = (ref) => {
  const m = String(ref).match(/^(osc\d+|lfo\d+|env\d+)/);
  return m ? switchOf[m[1]] : -1;
};

const numbers = [], choices = [], shapes = {}, routeCols = [];
coordinates.forEach((c, k) => {
  const name = c.name;
  if (/^route\d+\./.test(name)) return routeCols.push(k);
  const own = owner(name);
  const shape = name.match(/^(.*\.(?:wave|shape))\.h\d+$/);
  if (shape) {
    (shapes[shape[1]] ??= { owner: own, idx: [] }).idx.push(k);
  } else if (c.range?.options) {
    choices.push({ idx: k, owner: own, cost: costTable(name, c.range.options.map(String)) });
  } else if (switches.has(k) && /^(lfo|env)\d+$|^filter2?$/.test(name)) {
    // a bare switch: nothing to compare while on
  } else {
    numbers.push({ idx: k, owner: switches.has(k) ? k : own, w: weightOf(name) });
  }
});
// A drawn shape counts as one setting: its 32 heights' RMS change, weighted like changing that oscillator's wave.
const waveCost = Math.sqrt(median(Object.entries(sweep.choices).filter(([k]) => k.startsWith("osc.main.type: ")).map(([, v]) => v.median)));
for (const [name, { owner: own, idx }] of Object.entries(shapes)) {
  const w = /^osc/.test(name) ? 2 * waveCost ** 2 : defaults.route;
  guessed.push(`${name}: RMS of heights × ${w.toFixed(2)}`);
  idx.forEach((k) => numbers.push({ idx: k, owner: own, w: w / Math.sqrt(idx.length) }));
}
const parts = compact.allParts.filter(([part]) => !/^route/.test(part)).map(([part]) => ({ part, idx: switchOf[part], off: offCost(part) }));
const routes = Array.from({ length: routeCols.length / 5 }, (_, r) => Object.fromEntries(["source", "target", "via", "sign", "depth"].map((f) => [f, at(`route${r + 1}.${f}`)])));

const out = {
  numbers, choices, parts, routes,
  route: {
    sourceOwner: routeSource.map(partOfRef), viaOwner: routeVia.map((v) => (v === "null" ? -1 : partOfRef(v))),
    targetOwner: routeTarget.map(partOfRef), targetWeight: routeTarget.map(targetWeight),
    K: { source: routeSource.length, target: routeTarget.length, via: routeVia.length, sign: 2 },
  },
  defaults, guessed: [...new Set(guessed)],
};
writeFileSync(new URL("./out/metric.json", import.meta.url), JSON.stringify(out));
console.log(`${numbers.length} numbers, ${choices.length} choices, ${Object.keys(shapes).length} shapes, ${parts.length} parts, ${routes.length} routes; ${out.guessed.length} guessed; defaults`, defaults);
const covered = numbers.length + choices.length + routeCols.length + parts.filter((p) => p.idx >= 0).length;
console.log("positions accounted for:", new Set([...numbers.map((x) => x.idx), ...choices.map((x) => x.idx), ...routeCols, ...parts.map((p) => p.idx)]).size, "of", names.length, covered >= 0 ? "" : "");
