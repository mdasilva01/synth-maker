// Nudge: a small change to the sound playing, keeping what it is. Between
// Randomize (a new sound in the same region) and Chaos (anything): the
// numbers move a little around where they are, each on its natural scale,
// and only a bigger nudge now and then switches a choice (an oscillator's
// wave, the distortion type). Type, variant, layers on or off, routes and
// filter types stay as they are, so a nudged conga is still a conga.
//
// Pure like the rolls: it returns the changes, every number in its range
// (lib/ranges.js), locked groups and settings left alone.

import { sanitizeModulation } from "../modulation.js";
import { distortionTypes } from "../patchDefaults.js";
import { clampChanges } from "../ranges.js";
import { keepLockedSettings } from "./settingLocks.js";
import { withRandom } from "./rollKit.js";

// The settings a nudge moves, with the group whose lock keeps them, and how:
// `octaves` moves on a log scale (a nudge of 1 moves up to that many octaves
// either way; a value at 0 stays 0), `span` adds up to that much either way.
const settings = [
  ["attack", "group-envelope", { octaves: 1.5 }],
  ["decay", "group-envelope", { octaves: 1.2 }],
  ["sustain", "group-envelope", { span: 0.3 }],
  ["release", "group-envelope", { octaves: 1.2 }],
  ["glideTime", "group-voice", { octaves: 1 }],
  ["filterCutoff", "group-filter", { octaves: 1.5 }],
  ["filterResonance", "group-filter", { span: 25 }],
  ["filterKeytrack", "group-filter", { span: 30 }],
  ["filterVowel", "group-filter", { span: 1.2 }],
  ["filter2Cutoff", "group-filter", { octaves: 1.2 }],
  ["filter2Resonance", "group-filter", { span: 20 }],
  ["filterDrive", "group-texture", { span: 0.3 }],
  ["noiseLevel", "group-noise", { octaves: 1.2 }],
  ["noiseColor", "group-noise", { octaves: 1.2 }],
  ["noiseResonance", "group-noise", { span: 20 }],
  ["noiseDecay", "group-noise", { octaves: 1 }],
  ["drive", "group-texture", { span: 0.3 }],
  ["toneCutoff", "group-texture", { octaves: 1.2 }],
  ["toneResonance", "group-texture", { span: 20 }],
  ["bitcrushAmount", "group-crush", { span: 0.3 }],
  ["ringModMix", "group-ring", { span: 0.3 }],
  ["chorusMix", "group-chorus", { span: 0.2 }],
  ["chorusDepthMs", "group-chorus", { span: 6 }],
  ["delayFeedback", "group-delay", { span: 0.25 }],
  ["delayMix", "group-delay", { span: 0.2 }],
  ["reverbDecay", "group-reverb", { octaves: 0.8 }],
  ["reverbMix", "group-reverb", { span: 0.2 }],
  ["ottDepth", "group-ott", { span: 0.3 }],
];
const oscSettings = [
  ["detune", { span: 15 }],
  ["gain", { octaves: 0.8 }],
  ["pan", { span: 0.4 }, (osc) => osc.pan !== 0],
  ["skew", { span: 0.3 }],
  ["unisonSpread", { span: 15 }, (osc) => osc.unison > 1],
  ["fmIndex", { octaves: 0.8 }, (osc) => osc.mod === "fm"],
  ["syncRatio", { span: 0.8 }, (osc) => osc.mod === "sync"],
  ["tablePosition", { span: 0.3 }, (osc) => osc.type === "table"],
];
const objectSettings = [
  ["hardness", { span: 0.25 }],
  ["decay", { octaves: 0.8 }],
  ["level", { octaves: 0.8 }],
];
// Waves a nudge may swap between (drawn waves and tables keep theirs).
const plainWaves = ["sine", "triangle", "saw", "square"];

// One setting, moved: never more than `amount` of its reach, and often less.
function moved(value, how, amount) {
  if (typeof value !== "number") return value;
  const step = (Math.random() * 2 - 1) * amount;
  if (how.octaves) return value === 0 ? 0 : value * 2 ** (step * how.octaves);
  return value + step * how.span;
}

/**
 * The changes for a nudge of the patch.
 *
 * @param patch The patch.
 * @param options.amount How far, 0 to 1: 0.25 is a small step, 1 a big one
 *   (each setting moves up to `amount` of its reach; above 0.5, a choice may
 *   switch too).
 * @param options.isLocked (lockKey) => whether that group or setting is
 *   locked (as Randomize and Chaos take it).
 * @param options.random A random source (e.g. seededRandom(seed)).
 * @param options.share The share of settings that move each time (0.5).
 */
export function nudgePatch(patch, { amount = 0.25, isLocked = () => false, random, share = 0.5 } = {}) {
  return withRandom(random, () => {
    const a = Math.min(1, Math.max(0, amount));
    const changes = {};
    const moves = () => Math.random() < share;
    // A choice switches only on bigger nudges, and rarely then.
    const switches = () => a > 0.5 && Math.random() < (a - 0.5) * 0.4;

    for (const [field, group, how] of settings) {
      if (!moves() || isLocked(group)) continue;
      changes[field] = moved(patch[field], how, a);
    }
    if (switches() && !isLocked("group-texture")) {
      changes.distortionType = distortionTypes[Math.floor(Math.random() * distortionTypes.length)];
    }

    if (!isLocked("group-oscillators")) {
      changes.oscillators = patch.oscillators.map((osc) => {
        if (!osc.enabled || isLocked(`osc-${osc.id}`)) return osc;
        const next = { ...osc };
        for (const [field, how, applies] of oscSettings) {
          if ((applies && !applies(osc)) || !moves()) continue;
          next[field] = moved(osc[field], how, a);
        }
        if (plainWaves.includes(osc.type) && switches()) next.type = plainWaves[Math.floor(Math.random() * plainWaves.length)];
        return next;
      });
    }

    if (patch.modal?.enabled && !isLocked("group-object")) {
      const next = { ...patch.modal };
      for (const [field, how] of objectSettings) if (moves()) next[field] = moved(next[field], how, a);
      changes.modal = next;
    }

    // Modulation: each route's depth, a little (never its sign), and the
    // speed of LFOs that run free (synced ones keep the beat).
    if (!isLocked("group-modulators") && !isLocked("group-routing")) {
      // sanitizeModulation keeps each depth within its target's range.
      changes.modulation = sanitizeModulation({
        modulators: patch.modulation.modulators.map((modulator) =>
          modulator.kind === "lfo" && !modulator.sync && moves()
            ? { ...modulator, rate: Math.min(80, Math.max(0.02, moved(modulator.rate, { octaves: 1 }, a))) }
            : modulator
        ),
        routes: patch.modulation.routes.map((route) => (moves() ? { ...route, amount: Number(moved(route.amount, { octaves: 0.8 }, a).toFixed(2)) } : route)),
      });
    }

    return keepLockedSettings(clampChanges(roundAll(changes, patch)), patch, isLocked);
  });
}

// Numbers rounded as the controls show them, and whole where they must be.
const whole = new Set(["filterResonance", "filterKeytrack", "filter2Resonance", "noiseResonance", "toneResonance", "filterCutoff", "filter2Cutoff", "noiseColor", "toneCutoff", "detune", "unisonSpread"]);
const roundTo = (field, value) => (typeof value !== "number" ? value : whole.has(field) ? Math.round(value) : Number(value.toFixed(3)));
function roundAll(changes, patch) {
  const out = Object.fromEntries(Object.entries(changes).map(([field, value]) => [field, roundTo(field, value)]));
  if (out.oscillators) out.oscillators = out.oscillators.map((osc, i) => (osc === patch.oscillators[i] ? osc : Object.fromEntries(Object.entries(osc).map(([field, value]) => [field, roundTo(field, value)]))));
  if (out.modal) out.modal = Object.fromEntries(Object.entries(out.modal).map(([field, value]) => [field, roundTo(field, value)]));
  return out;
}
