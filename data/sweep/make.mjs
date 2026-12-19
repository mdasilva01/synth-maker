// Step sensitivity: how much does a step along each setting change the sound?
//
// Rolls base sounds with Randomize (5 per Type by default), then for each
// one makes a render job for:
//   - every slider it uses, moved to 5 evenly spaced positions along its
//     control (0, 0.25, 0.5, 0.75, 1), everything else held;
//   - every choice it uses (wave of the main oscillator, filter types,
//     distortion type, noise filter type, voice mode), switched to each
//     other option;
//   - every part that is on (effects, Filter 2, noise, the struck object,
//     modulation), switched off;
//   - the base sound itself, twice, so render noise can be told from change.
// Positions are the drift test's (data/nudge/roll.mjs): settings Nudge moves
// in octaves sit on a log scale, the rest linear across their range.
//
// Writes data/sweep/<run>/:
//   sounds.json  the base sounds (seed, categories) and, per job, what moved
//   jobs.json    every job as a render job for data/sweep/render.html
//
// Fine mode (a 4th argument "fine") sweeps only the settings Randomize draws
// on an audible scale (src/lib/randomizer/audible.js), on the pitched Types,
// and only across the range Randomize actually draws them in (2nd to 98th
// percentile of 4,000 rolls), so the curve inside that range is measured.
//
// Usage (from the repo root):
//   node data/sweep/make.mjs <run> [perType] [points] [fine]
//   node data/sweep/make.mjs main 5 5
//   node data/sweep/make.mjs fine 8 6 fine
import fs from "node:fs";
import {
  characterOptions,
  distortionTypes,
  filter2Types,
  filterTypes,
  initialPatchState,
  motionOptions,
  noiseFilterTypes,
  qualityOptions,
  voiceModes,
} from "../../src/lib/patchDefaults.js";
import { writePatch } from "../../src/lib/patchFile.js";
import { ranges } from "../../src/lib/ranges.js";
import { getModTarget } from "../../src/lib/modulation.js";
import { rollPatch } from "../../src/lib/randomizer/rollPatch.js";
import { seededRandom } from "../../src/lib/randomizer/rollKit.js";

const [run = "main", perTypeArg = "5", pointsArg = "5", mode = ""] = process.argv.slice(2);
const fine = mode === "fine";
const perType = Number(perTypeArg);
const points = Number(pointsArg);
const grid = Array.from({ length: points }, (_, k) => k / (points - 1));
const types = fine ? ["lead", "pad", "bass", "pluck"] : ["lead", "pad", "bass", "pluck", "riser", "downlifter", "drone"];
const audible = ["attack", "decay", "sustain", "release", "glideTime", "filterCutoff", "filter2Cutoff", "noiseLevel", "drive", "toneCutoff", "delayFeedback", "delayMix", "reverbDecay", "reverbMix", "chorusMix", "osc.gain", "osc.unisonSpread"];

// --- The base sounds --------------------------------------------------------

const pickOf = (choose, options) => options[Math.floor(choose() * options.length)].id;
function randomCategories(type, seed) {
  const choose = seededRandom(seed * 7 + 1);
  return { type, character: pickOf(choose, characterOptions), motion: pickOf(choose, motionOptions), quality: pickOf(choose, qualityOptions) };
}
function randomizeSound(categories, seed) {
  return {
    ...initialPatchState,
    ...rollPatch(initialPatchState, { categories, random: seededRandom(seed) }),
    synthType: categories.type,
    synthCharacter: categories.character,
    synthMotion: categories.motion,
    synthQuality: categories.quality,
  };
}

// --- Positions along a control (as the drift test places them) ---------------

const octaveSettings = new Set(["attack", "decay", "release", "glideTime", "filterCutoff", "filter2Cutoff", "noiseLevel", "noiseColor", "noiseDecay", "toneCutoff", "reverbDecay"]);
const octaveOsc = new Set(["gain", "fmIndex"]);
// Position a (0 to 1) to a value and back. A log range starting at 0 is
// floored at 1/1000 of its top, as in the drift test.
const floorOf = (min, max) => (min > 0 ? min : max / 1000);
function valueAt(a, { min, max, integer }, log) {
  const lo = floorOf(min, max);
  const value = log ? lo * (max / lo) ** a : min + a * (max - min);
  return integer ? Math.round(value) : Number(value.toPrecision(6));
}
function positionOf(value, { min, max }, log) {
  const lo = floorOf(min, max);
  return log ? Math.min(1, Math.max(0, Math.log(Math.max(value, lo) / lo) / Math.log(max / lo))) : (value - min) / (max - min);
}

// Which top-level sliders are heard in this patch (as in the drift test).
function heard(patch) {
  const fx = patch.effectsEnabled;
  const shaping = patch.shapingEnabled;
  const voice = patch.voiceEnabled;
  const filter = shaping && patch.filterSectionEnabled && patch.filterEnabled;
  const cutoff = filter && patch.filterType !== "formant";
  const filter2 = filter && patch.filter2Enabled;
  const noise = patch.sourcesEnabled && patch.noiseEnabled;
  const drive = shaping && patch.driveEnabled;
  return {
    attack: voice, decay: voice, sustain: voice, release: voice, glideTime: voice && patch.voiceMode !== "poly",
    filterCutoff: cutoff, filterResonance: filter, filterKeytrack: cutoff, filterVowel: filter && patch.filterType === "formant", filterDrive: filter,
    filter2Cutoff: filter2, filter2Resonance: filter2,
    noiseLevel: noise, noiseColor: noise, noiseResonance: noise, noiseDecay: noise,
    drive, toneCutoff: drive, toneResonance: drive,
    bitcrushAmount: fx && patch.bitcrushEnabled, ringModMix: fx && patch.ringModEnabled,
    chorusMix: fx && patch.chorusEnabled, chorusDepthMs: fx && patch.chorusEnabled,
    delayFeedback: fx && patch.delayEnabled, delayMix: fx && patch.delayEnabled,
    reverbDecay: fx && patch.reverbEnabled, reverbMix: fx && patch.reverbEnabled, ottDepth: fx && patch.ottEnabled,
  };
}
const topSettings = Object.keys(heard(initialPatchState));
const oscSettings = [
  ["detune", () => true], ["gain", () => true], ["pan", () => true], ["skew", () => true],
  ["unisonSpread", (osc) => osc.unison > 1], ["fmIndex", (osc) => osc.mod === "fm"],
  ["syncRatio", (osc) => osc.mod === "sync"], ["tablePosition", (osc) => osc.type === "table"],
];

// Every slider move for this patch: { setting, group, apply(a) -> patch }.
function sliders(patch) {
  const out = [];
  const on = heard(patch);
  for (const field of topSettings) {
    if (!on[field]) continue;
    out.push({ setting: field, group: field, apply: (a) => ({ ...patch, [field]: valueAt(along(field, a), ranges[field], octaveSettings.has(field)) }) });
  }
  if (patch.sourcesEnabled && patch.oscillatorsEnabled) {
    patch.oscillators.forEach((osc, i) => {
      if (!osc.enabled) return;
      for (const [field, applies] of oscSettings) {
        if (!applies(osc)) continue;
        out.push({
          setting: `osc${i}.${field}`,
          group: `osc.${field}`,
          apply: (a) => ({ ...patch, oscillators: patch.oscillators.map((o, j) => (j === i ? { ...o, [field]: valueAt(along(`osc.${field}`, a), ranges.osc[field], octaveOsc.has(field)) } : o)) }),
        });
      }
    });
  }
  if (patch.sourcesEnabled && patch.modal?.enabled) {
    for (const [field, log] of [["hardness", false], ["decay", true], ["level", true]]) {
      out.push({ setting: `object.${field}`, group: `object.${field}`, apply: (a) => ({ ...patch, modal: { ...patch.modal, [field]: valueAt(a, ranges.object[field], log) } }) });
    }
  }
  if (patch.modulationEnabled) {
    patch.modulation.modulators.forEach((modulator, i) => {
      if (modulator.kind !== "lfo" || modulator.sync) return;
      out.push({
        setting: `${modulator.id}.rate`,
        group: "lfo.rate",
        apply: (a) => ({ ...patch, modulation: { ...patch.modulation, modulators: patch.modulation.modulators.map((m, j) => (j === i ? { ...m, rate: valueAt(a, ranges.lfo.rate, true) } : m)) } }),
      });
    });
    patch.modulation.routes.forEach((route, i) => {
      const range = getModTarget(route.target)?.range ?? 100;
      const sign = Math.sign(route.amount) || 1;
      out.push({
        setting: `route${i}:${route.source}>${route.target}`,
        group: `route.${route.target}`,
        apply: (a) => ({ ...patch, modulation: { ...patch.modulation, routes: patch.modulation.routes.map((r, j) => (j === i ? { ...r, amount: sign * valueAt(a, { min: 0, max: range }, true) } : r)) } }),
      });
    });
  }
  return out;
}

// Every choice it uses, switched to each other option.
function choices(patch) {
  const out = [];
  const main = patch.oscillators.findIndex((osc) => osc.enabled);
  const swap = (setting, current, options, apply) => {
    for (const option of options) if (option !== current) out.push({ setting, group: setting, option, from: current, apply: () => apply(option) });
  };
  if (main >= 0 && ["sine", "saw", "square", "triangle"].includes(patch.oscillators[main].type)) {
    swap("osc.main.type", patch.oscillators[main].type, ["sine", "saw", "square", "triangle"], (type) => ({ ...patch, oscillators: patch.oscillators.map((o, j) => (j === main ? { ...o, type } : o)) }));
  }
  if (patch.filterEnabled) swap("filterType", patch.filterType, filterTypes, (filterType) => ({ ...patch, filterType }));
  if (patch.filter2Enabled) swap("filter2Type", patch.filter2Type, filter2Types, (filter2Type) => ({ ...patch, filter2Type }));
  if (patch.driveEnabled) swap("distortionType", patch.distortionType, distortionTypes, (distortionType) => ({ ...patch, distortionType }));
  if (patch.noiseEnabled) swap("noiseFilterType", patch.noiseFilterType, noiseFilterTypes.map(([id]) => id), (noiseFilterType) => ({ ...patch, noiseFilterType }));
  swap("voiceMode", patch.voiceMode, voiceModes, (voiceMode) => ({ ...patch, voiceMode }));
  return out;
}

// Every part that is on, switched off.
function partsOff(patch) {
  const switches = ["filterEnabled", "filter2Enabled", "noiseEnabled", "driveEnabled", "chorusEnabled", "delayEnabled", "bitcrushEnabled", "ringModEnabled", "reverbEnabled", "ottEnabled"];
  const out = switches.filter((key) => patch[key]).map((key) => ({ setting: key, group: key, apply: () => ({ ...patch, [key]: false }) }));
  if (patch.modal?.enabled) out.push({ setting: "modal.enabled", group: "modal.enabled", apply: () => ({ ...patch, modal: { ...patch.modal, enabled: false } }) });
  if (patch.modulation.modulators.length) out.push({ setting: "modulation", group: "modulation", apply: () => ({ ...patch, modulation: { ...patch.modulation, modulators: [], routes: patch.modulation.routes.filter((r) => !patch.modulation.modulators.some((m) => m.id === r.source)) } }) });
  return out;
}

// --- Fine mode: the range Randomize draws each setting in --------------------

const isLog = (group) => octaveSettings.has(group) || (group.startsWith("osc.") && octaveOsc.has(group.slice(4)));
const rangeOf = (group) => (group.startsWith("osc.") ? ranges.osc[group.slice(4)] : ranges[group]);
const fineRanges = {};
if (fine) {
  const drawn = {};
  for (let n = 0; n < 4000; n++) {
    const patch = randomizeSound(randomCategories(types[n % types.length], 50000 + n), 50000 + n);
    const on = heard(patch);
    for (const group of audible) {
      if (group.startsWith("osc.")) {
        const field = group.slice(4);
        patch.oscillators.forEach((osc) => osc.enabled && (field !== "unisonSpread" || osc.unison > 1) && (drawn[group] ??= []).push(osc[field]));
      } else if (on[group]) (drawn[group] ??= []).push(patch[group]);
    }
  }
  for (const [group, values] of Object.entries(drawn)) {
    values.sort((a, b) => a - b);
    const at = (p) => values[Math.floor(p * (values.length - 1))];
    const range = rangeOf(group);
    const [lo, hi] = [positionOf(at(0.02), range, isLog(group)), positionOf(at(0.98), range, isLog(group))];
    if (hi > lo) fineRanges[group] = { lo, hi, values: [at(0.02), at(0.98)] };
  }
  console.log(Object.entries(fineRanges).map(([g, r]) => `${g.padEnd(18)} ${r.values.join(" to ")}  (slider ${r.lo.toFixed(2)}-${r.hi.toFixed(2)})`).join("\n"));
}
// Where grid point a sits along the control: all of it, or in fine mode the
// stretch Randomize draws in.
const along = (group, a) => (fine ? fineRanges[group].lo + a * (fineRanges[group].hi - fineRanges[group].lo) : a);

// --- The jobs ---------------------------------------------------------------

const sounds = [];
const rows = [];
const jobs = [];
const add = (row, patch) => {
  rows.push(row);
  jobs.push({ id: row.id, type: patch.synthType, patch: writePatch(patch) });
};

types.forEach((type, t) => {
  for (let n = 0; n < perType; n++) {
    const seed = (fine ? 9001 : 7001) + t * 100 + n;
    const categories = randomCategories(type, seed);
    const patch = randomizeSound(categories, seed);
    const id = `${type}${n}`;
    sounds.push({ id, seed, categories });
    add({ id: `${id}.base.0`, sound: id, kind: "base" }, patch);
    add({ id: `${id}.base.1`, sound: id, kind: "base" }, patch);
    for (const { setting, group, apply } of sliders(patch)) {
      if (fine && !fineRanges[group]) continue;
      grid.forEach((a, k) => add({ id: `${id}.s.${setting}.${k}`, sound: id, kind: "slider", setting, group, k, a }, apply(a)));
    }
    if (fine) continue;
    for (const { setting, group, option, from, apply } of choices(patch)) add({ id: `${id}.c.${setting}.${option}`, sound: id, kind: "choice", setting, group, option, from }, apply());
    for (const { setting, group, apply } of partsOff(patch)) add({ id: `${id}.o.${setting}`, sound: id, kind: "off", setting, group }, apply());
  }
});

const dir = new URL(`./${run}/`, import.meta.url);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(new URL("sounds.json", dir), JSON.stringify({ grid, sounds, rows, ...(fine && { fineRanges }) }));
fs.writeFileSync(new URL("jobs.json", dir), JSON.stringify(jobs));
const kinds = rows.reduce((acc, row) => ({ ...acc, [row.kind]: (acc[row.kind] ?? 0) + 1 }), {});
console.log(`${sounds.length} sounds, ${jobs.length} render jobs (${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(", ")}) -> data/sweep/${run}/`);
