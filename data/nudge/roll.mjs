// Nudge drift: how far does Nudge carry a sound over many presses?
//
// Rolls Randomize and Chaos sounds, nudges each one 500 times in several
// independent chains with the app's own call (nudgePatch, nothing locked,
// each nudge applied as the app applies it), at each nudge amount asked for,
// and keeps a snapshot at each landmark. Also rolls reference sounds (a
// sibling with the same Type and categories, one with the same Type and new
// categories, another Chaos roll) as a yardstick for "how far is far".
//
// Writes data/nudge/<run>/:
//   snapshots.json  every snapshot's settings, each as a position along its
//                   control (0 to 1), plus its structure (choices, switches)
//   jobs.json       every snapshot and reference as a render job for
//                   data/checkup/round2/render.html
//
// Usage (from the repo root):
//   node data/nudge/roll.mjs <run> <randomize> <chaos> <chains> [amounts]
//   node data/nudge/roll.mjs small 8 2 5 0.3,0.6
// The chains of one sound use the same seeds at every amount, so amounts are
// compared on matched draws.
import fs from "node:fs";
import { characterOptions, initialPatchState, motionOptions, qualityOptions } from "../../src/lib/patchDefaults.js";
import { writePatch } from "../../src/lib/patchFile.js";
import { ranges } from "../../src/lib/ranges.js";
import { getModTarget } from "../../src/lib/modulation.js";
import { nudgePatch } from "../../src/lib/randomizer/nudgePatch.js";
import { rollChaos } from "../../src/lib/randomizer/rollChaos.js";
import { rollPatch } from "../../src/lib/randomizer/rollPatch.js";
import { seededRandom } from "../../src/lib/randomizer/rollKit.js";

const [run = "small", nRandomize = "8", nChaos = "2", nChains = "5", amountsArg = "0.3,0.6"] = process.argv.slice(2);
const amounts = amountsArg.split(",").map(Number);
const landmarks = [0, 1, 2, 3, 5, 10, 30, 50, 100, 200, 500];
const lastStep = landmarks.at(-1);
// Types in order of use; a run with fewer sounds than Types takes the first.
const types = ["lead", "pad", "bass", "pluck", "kick", "snare", "hat", "drone", "clap", "perc", "cymbal", "tom", "rim", "riser", "downlifter", "zap", "impact"];

// --- The sounds -----------------------------------------------------------

const pickOf = (choose, options) => options[Math.floor(choose() * options.length)].id;
function randomCategories(type, seed) {
  const choose = seededRandom(seed * 7 + 1);
  return { type, character: pickOf(choose, characterOptions), motion: pickOf(choose, motionOptions), quality: pickOf(choose, qualityOptions) };
}
// A Randomize roll as the app makes it from a fresh page (the categories
// written into the patch as the app keeps them).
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
const chaosSound = (seed) => ({ ...initialPatchState, ...rollChaos(initialPatchState, { random: seededRandom(seed) }) });

const sounds = [];
for (let i = 0; i < Number(nRandomize); i++) {
  const seed = 5001 + i;
  const type = types[i % types.length];
  const categories = randomCategories(type, seed);
  sounds.push({
    id: `r${String(i).padStart(2, "0")}`,
    kind: "randomize",
    seed,
    categories,
    patch: randomizeSound(categories, seed),
    refs: {
      sameCategories: randomizeSound(categories, seed + 50000),
      sameType: randomizeSound(randomCategories(type, seed + 60000), seed + 60000),
    },
  });
}
for (let i = 0; i < Number(nChaos); i++) {
  const seed = 9001 + i;
  const patch = chaosSound(seed);
  sounds.push({ id: `c${String(i).padStart(2, "0")}`, kind: "chaos", seed, categories: null, patch, refs: { chaos: chaosSound(seed + 50000) } });
}

// --- Settings as positions along their controls -----------------------------

// Settings Nudge moves on a log scale (octaves) are placed on a log scale
// here too, even where their slider is linear, so a halving counts the same
// at any size; a range starting at 0 is floored at 1/1000 of its top (a value
// at 0 sits at 0). The rest are placed linearly across their range.
const octaveSettings = new Set(["attack", "decay", "release", "glideTime", "filterCutoff", "filter2Cutoff", "noiseLevel", "noiseColor", "noiseDecay", "toneCutoff", "reverbDecay"]);
const octaveOsc = new Set(["gain", "fmIndex"]);
function position(value, { min, max }, log) {
  if (log) {
    const lo = min > 0 ? min : max / 1000;
    return Math.log(Math.max(value, lo) / lo) / Math.log(max / lo);
  }
  return (value - min) / (max - min);
}

// Which settings count as heard: their section and switch are on (and, for
// some, only in the mode that uses them).
function heard(patch) {
  const fx = patch.effectsEnabled;
  const shaping = patch.shapingEnabled;
  const filter = shaping && patch.filterSectionEnabled && patch.filterEnabled;
  return {
    attack: patch.voiceEnabled, decay: patch.voiceEnabled, sustain: patch.voiceEnabled, release: patch.voiceEnabled,
    glideTime: patch.voiceEnabled && patch.voiceMode !== "poly",
    filterCutoff: filter && patch.filterType !== "formant", filterResonance: filter, filterKeytrack: filter && patch.filterType !== "formant",
    filterVowel: filter && patch.filterType === "formant", filterDrive: filter,
    filter2Cutoff: filter && patch.filter2Enabled, filter2Resonance: filter && patch.filter2Enabled,
    noiseLevel: patch.sourcesEnabled && patch.noiseEnabled, noiseColor: patch.sourcesEnabled && patch.noiseEnabled,
    noiseResonance: patch.sourcesEnabled && patch.noiseEnabled, noiseDecay: patch.sourcesEnabled && patch.noiseEnabled,
    drive: shaping && patch.driveEnabled, toneCutoff: shaping && patch.driveEnabled, toneResonance: shaping && patch.driveEnabled,
    bitcrushAmount: fx && patch.bitcrushEnabled, ringModMix: fx && patch.ringModEnabled,
    chorusMix: fx && patch.chorusEnabled, chorusDepthMs: fx && patch.chorusEnabled,
    delayFeedback: fx && patch.delayEnabled, delayMix: fx && patch.delayEnabled,
    reverbDecay: fx && patch.reverbEnabled, reverbMix: fx && patch.reverbEnabled, ottDepth: fx && patch.ottEnabled,
  };
}

const topSettings = ["attack", "decay", "sustain", "release", "glideTime", "filterCutoff", "filterResonance", "filterKeytrack", "filterVowel", "filter2Cutoff", "filter2Resonance", "filterDrive", "noiseLevel", "noiseColor", "noiseResonance", "noiseDecay", "drive", "toneCutoff", "toneResonance", "bitcrushAmount", "ringModMix", "chorusMix", "chorusDepthMs", "delayFeedback", "delayMix", "reverbDecay", "reverbMix", "ottDepth"];
const oscSettings = [
  ["detune", () => true], ["gain", () => true], ["pan", () => true], ["skew", () => true],
  ["unisonSpread", (osc) => osc.unison > 1], ["fmIndex", (osc) => osc.mod === "fm"],
  ["syncRatio", (osc) => osc.mod === "sync"], ["tablePosition", (osc) => osc.type === "table"],
];

// Every setting Nudge can move in this patch: name -> [position, value, heard, group].
function settingsOf(patch) {
  const out = {};
  const on = heard(patch);
  for (const field of topSettings) out[field] = [position(patch[field], ranges[field], octaveSettings.has(field)), patch[field], on[field] ? 1 : 0, field];
  const oscHeard = patch.sourcesEnabled && patch.oscillatorsEnabled;
  patch.oscillators.forEach((osc, i) => {
    if (!osc.enabled) return;
    for (const [field, applies] of oscSettings) {
      if (!applies(osc)) continue;
      out[`osc${i}.${field}`] = [position(osc[field], ranges.osc[field], octaveOsc.has(field)), osc[field], oscHeard ? 1 : 0, `osc.${field}`];
    }
  });
  if (patch.modal?.enabled) {
    const objectHeard = patch.sourcesEnabled ? 1 : 0;
    out["object.hardness"] = [position(patch.modal.hardness, ranges.object.hardness, false), patch.modal.hardness, objectHeard, "object.hardness"];
    out["object.decay"] = [position(patch.modal.decay, ranges.object.decay, true), patch.modal.decay, objectHeard, "object.decay"];
    out["object.level"] = [position(patch.modal.level, ranges.object.level, true), patch.modal.level, objectHeard, "object.level"];
  }
  const modHeard = patch.modulationEnabled ? 1 : 0;
  for (const modulator of patch.modulation.modulators) {
    if (modulator.kind === "lfo" && !modulator.sync) out[`${modulator.id}.rate`] = [position(modulator.rate, ranges.lfo.rate, true), modulator.rate, modHeard, "lfo.rate"];
  }
  patch.modulation.routes.forEach((route, i) => {
    const range = getModTarget(route.target)?.range ?? 100;
    // A depth's size on a log scale (its sign never changes in a nudge).
    out[`route${i}:${route.source}>${route.target}`] = [position(Math.abs(route.amount), { min: 0, max: range }, true), route.amount, modHeard, "route.depth"];
  });
  return out;
}

// What a sound is, beyond its numbers: every choice and switch.
function structureOf(patch) {
  const s = {};
  for (const [key, value] of Object.entries(patch)) {
    if (typeof value === "string" || typeof value === "boolean") s[key] = value;
    else if (key === "bitcrushBits" || key === "ringModRatio") s[key] = value;
  }
  patch.oscillators.forEach((osc, i) => {
    for (const key of ["enabled", "type", "mod", "unison", "octave", "semi", "table"]) s[`osc${i}.${key}`] = osc[key];
  });
  s["modal.enabled"] = patch.modal?.enabled;
  s.modulators = patch.modulation.modulators.map((m) => `${m.id}:${m.kind}:${m.sync ? m.division : "free"}`).join(",");
  s.routes = patch.modulation.routes.map((r) => `${r.source}>${r.target}:${Math.sign(r.amount)}`).join(",");
  delete s.patchName;
  return s;
}

// --- The chains ----------------------------------------------------------

const snapshots = [];
const jobs = [];
const record = (row, patch) => {
  snapshots.push({ ...row, settings: settingsOf(patch), structure: structureOf(patch) });
  jobs.push({ id: row.id, type: patch.synthType, patch: writePatch(patch) });
};

for (const sound of sounds) {
  const base = { sound: sound.id, kind: sound.kind, type: sound.patch.synthType, categories: sound.categories };
  record({ ...base, id: `${sound.id}.start`, amount: null, chain: null, step: 0 }, sound.patch);
  for (const [name, patch] of Object.entries(sound.refs)) record({ ...base, id: `${sound.id}.ref.${name}`, ref: name, amount: null, chain: null, step: null }, patch);
  for (let chain = 0; chain < Number(nChains); chain++) {
    for (const amount of amounts) {
      // One random stream per chain, the same at every amount.
      const random = seededRandom(sound.seed * 1000 + chain + 17);
      let patch = sound.patch;
      for (let step = 1; step <= lastStep; step++) {
        patch = { ...patch, ...nudgePatch(patch, { amount, random }) };
        if (landmarks.includes(step)) record({ ...base, id: `${sound.id}.a${amount}.c${chain}.n${step}`, amount, chain, step }, patch);
      }
    }
  }
}

const dir = new URL(`./${run}/`, import.meta.url);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(new URL("snapshots.json", dir), JSON.stringify({ landmarks, amounts, sounds: sounds.map(({ id, kind, seed, categories, patch }) => ({ id, kind, seed, categories, type: patch.synthType })), snapshots }));
fs.writeFileSync(new URL("jobs.json", dir), JSON.stringify(jobs));
console.log(`${sounds.length} sounds, ${snapshots.length} snapshots, ${jobs.length} render jobs -> data/nudge/${run}/`);
