// A sound as a point in a box: every setting gets a hidden position, and a
// patch becomes one fixed-length list of them (docs/nudge/nudge-walk.tex).
// The walk steps through this list; a flow from Chaos rolls to a prompt
// learns in it. Every setting works the same way:
//
// - A number's position is in [0, 1], through one map g: linear, log
//   (frequencies, times, levels, rates), or log with a floor at 1/1000 of
//   the top for log settings that start at 0 (0 reads back as 0).
// - A choice (a wave, a filter type, a division, a route's target...) is a
//   position in [0, 1] too, cut into equal slices, one per option in a fixed
//   order; it reads out as the option whose slice it's in, and sits at its
//   slice's middle. Orders run from gentle to harsh, or short to long, where
//   there is one; a measured order can replace them.
// - Each part has a presence position in [-d, 1]: the part is on exactly
//   when it's above 0. Parts: oscillator slots, noise, the object, the
//   filters, each effect, 8 LFO and 6 envelope slots, 16 route slots, and
//   every point of every drawn shape. Where a part has a setting whose 0
//   changes nothing (a level, a mix, a route's depth), that setting is its
//   presence, so it comes in and goes out silently; the rest have a plain
//   switch. An off part sits at -d, its off stretch, from how often
//   Randomize uses it for the Type (partUse.json): rarer parts sit deeper.
// - Lists become slots. LFO n is slot n, envelope n slot n, route k slot k.
//   A route's amount is a depth (its share of the target's range, the
//   presence) and a sign; changing its target keeps the share. A drawn
//   shape (a Draw wave, an LFO's drawn wave, a curve envelope) is its line
//   type, its end points' heights, and 30 slots for the points between,
//   each with a switch, x, y and bend; points are read out sorted by x.
//
// Left as the patch had them: the section switches (they never change), the
// Type, Character, Motion and Quality (labels, not sound) and the name. The
// sampler isn't part of a patch.

import { modalMaterials, modalShapes } from "../modal.js";
import { builtinSources, createEnvelope, createLfo, getModTarget, lfoWaves, maxEnvelopes, maxLfos, maxRoutes, sanitizeModulation } from "../modulation.js";
import { fmRatios, noteLengths, ringRatios, voiceModes } from "../patchDefaults.js";
import { ranges } from "../ranges.js";
import { createDefaultWave, delayDivisions, evaluateShape, MAX_SHAPE_POINTS, sanitizeShape, shaperDivisions } from "../shapes.js";
import { builtInTables } from "../wavetables.js";
import partUse from "./partUse.json" with { type: "json" };

// The off stretch from a part's use ρ: T = T0(1 − ρ)/ρ presses to appear,
// d = c·ε0·√(T/2) (c 0.5, ε0 0.03, T0 30), at most 1. Unused parts: 1.
export const offStretch = (rho) => (rho > 0 ? Math.min(1, 0.5 * 0.03 * Math.sqrt((30 * (1 - rho)) / rho / 2)) : 1);

// --- Choices, each's options in order ---
const byBeats = (ids) => [...ids].sort((a, b) => shaperDivisions[a].beats - shaperDivisions[b].beats);
const choice = (options) => ({ options });
const divisions = choice(byBeats(Object.keys(shaperDivisions)));
const yesNo = choice([false, true]);
const lfoIds = Array.from({ length: maxLfos }, (_, i) => `lfo${i + 1}`);
const envIds = Array.from({ length: maxEnvelopes }, (_, i) => `env${i + 1}`);
// Sources: the built-ins, the old filter envelope (still read), then slots.
const sources = [...builtinSources.map((source) => source.id), "filterEnv", ...lfoIds, ...envIds];
// Targets: the fixed ones, each oscillator's, then each modulator's.
const fixedTargets = ["pitch", "amp", "pan", "position", "filter", "filterHz", "res1", "filter2", "filter2Hz", "res2", "noise", "noiseColor", "object", "drive", "tone", "crush", "ring"];
const targets = [...fixedTargets, ...Array.from({ length: 8 }, (_, i) => ["level", "pitch", "pan", "fm", "position"].map((aspect) => `osc${i + 1}.${aspect}`)).flat(), ...lfoIds.flatMap((id) => [`${id}.rate`, `${id}.depth`]), ...envIds.map((id) => `${id}.depth`)];

const choices = {
  filterType: choice(["lowpass", "formant", "bandpass", "comb", "highpass"]),
  filter2Type: choice(["lowpass", "bandpass", "notch", "highpass"]),
  filter2Routing: choice(["serial", "parallel"]),
  voiceMode: choice(voiceModes),
  noteLength: choice(noteLengths),
  noiseFilterType: choice(["lowpass", "bandpass", "highpass"]),
  noiseSnap: choice(["off", "snare", "clap"]),
  // Gentle to harsh, the look-alikes (Randomize's pickDistinct) side by side.
  distortionType: choice(["softClip", "asymmetric", "fuzz", "hardClip", "foldback"]),
  ringModRatio: choice(ringRatios),
  chorusDivision: divisions,
  delayDivision: choice(byBeats(delayDivisions)),
};
const oscChoices = {
  // Plain waves dull to bright, then tables and drawn waves.
  type: choice(["sine", "triangle", "square", "saw", "table", "draw"]),
  mod: choice(["none", "fm", "sync"]),
  modRatio: choice(fmRatios),
  table: choice(builtInTables.map((table) => table.id)),
};
const objectChoices = { shape: choice(modalShapes.map((item) => item.id)), material: choice(modalMaterials.map((item) => item.id)) };
const unit = { min: 0, max: 1, decimals: 4 };
const signed = { min: -1, max: 1, decimals: 4 };

// --- Coordinates: [name, range, get, set, log?] on a draft (see `draftOf`) ---
const logs = new Set(["attack", "decay", "release", "glideTime", "filterCutoff", "filter2Cutoff", "noiseLevel", "noiseColor", "noiseDecay", "toneCutoff", "reverbDecay", "osc.gain", "object.decay", "object.level"]);
const at = (path) => {
  const keys = path.split(".");
  const last = keys.pop();
  const owner = (p) => keys.reduce((o, key) => o[key], p);
  return [(p) => owner(p)[last], (p, v) => (owner(p)[last] = v)];
};
const coord = (name, range, path, log = false) => ({ name, range, log, ...Object.fromEntries(at(path).map((f, i) => [i ? "set" : "get", f])) });

// --- The map g and back ---
const floorOf = ({ min, max }) => (min > 0 ? min : max / 1000);
function toUnit(v, range, log) {
  if (range.options) return (Math.max(0, range.options.indexOf(v)) + 0.5) / range.options.length;
  const x = Math.min(range.max, Math.max(range.min, Number(v) || 0));
  if (!log) return (x - range.min) / (range.max - range.min);
  const f = floorOf(range);
  return Math.max(0, Math.log(Math.max(x, f) / f) / Math.log(range.max / f));
}
function fromUnit(u, range, log) {
  const a = Math.min(1, Math.max(0, u));
  if (range.options) return range.options[Math.min(range.options.length - 1, Math.floor(a * range.options.length))];
  const v = !log ? range.min + a * (range.max - range.min) : range.min === 0 && a === 0 ? 0 : floorOf(range) * (range.max / floorOf(range)) ** a;
  return range.integer ? Math.round(v) : Number(v.toFixed(range.decimals ?? 3));
}

const rangeOf = (target) => getModTarget(target)?.range ?? 1;
const offAt = (patch, part) => -offStretch(partUse.types[patch.synthType]?.[part[0]] ?? 0);

// Drawn shapes, two ways. "points": the line type, the end heights and 30
// point slots (a switch, x, y, bend), exact for any shape. "heights": the
// line type and the shape's height at 32 evenly spaced places, read back
// as 32 points; compact, close for what a shape does to the sound.
const heightCount = 32;
const emptyPoint = () => ({ on: false, x: 0.5, y: 0.5, bend: 0 });
const shapeLayouts = {
  points: {
    coords: (name, path) => [
      coord(`${name}.curve`, choice(["line", "step"]), `${path}.curve`),
      coord(`${name}.startY`, unit, `${path}.startY`),
      coord(`${name}.startBend`, signed, `${path}.startBend`),
      coord(`${name}.endY`, unit, `${path}.endY`),
      ...Array.from({ length: MAX_SHAPE_POINTS - 2 }, (_, k) => [
        { name: `${name}.p${k + 1}`, switchOnly: true, part: [`${name}.p${k + 1}`, (p) => at(`${path}.points.${k}.on`)[0](p), (p, on) => at(`${path}.points.${k}.on`)[1](p, on)] },
        coord(`${name}.p${k + 1}.x`, unit, `${path}.points.${k}.x`),
        coord(`${name}.p${k + 1}.y`, unit, `${path}.points.${k}.y`),
        coord(`${name}.p${k + 1}.bend`, signed, `${path}.points.${k}.bend`),
      ]).flat(),
    ],
    slots(shape) {
      const { curve, points } = sanitizeShape(shape, createDefaultWave());
      const middle = points.slice(1, -1).map(({ x, y, bend = 0 }) => ({ on: true, x, y, bend }));
      return { curve, startY: points[0].y, startBend: points[0].bend ?? 0, endY: points.at(-1).y, points: Array.from({ length: MAX_SHAPE_POINTS - 2 }, (_, k) => middle[k] ?? emptyPoint()) };
    },
    shape(slots) {
      const middle = slots.points.filter((point) => point.on).map(({ x, y, bend }) => ({ x, y, bend })).sort((a, b) => a.x - b.x);
      return sanitizeShape({ curve: slots.curve, points: [{ x: 0, y: slots.startY, bend: slots.startBend }, ...middle, { x: 1, y: slots.endY }] });
    },
  },
  heights: {
    coords: (name, path) => [
      coord(`${name}.curve`, choice(["line", "step"]), `${path}.curve`),
      ...Array.from({ length: heightCount }, (_, i) => coord(`${name}.h${i + 1}`, unit, `${path}.heights.${i}`)),
    ],
    slots(shape) {
      const clean = sanitizeShape(shape, createDefaultWave());
      return { curve: clean.curve, heights: Array.from({ length: heightCount }, (_, i) => Number(evaluateShape(clean, i / (heightCount - 1)).toFixed(4))) };
    },
    shape: (slots) => sanitizeShape({ curve: slots.curve, points: slots.heights.map((y, i) => ({ x: i / (heightCount - 1), y })) }),
  },
};

// One layout of the coordinates (see shapeLayouts), with its read-in and
// read-out.
function buildLayout(shapeMode) {
  const { coords: shapeCoords, slots: shapeSlots, shape: shapeFrom } = shapeLayouts[shapeMode];
  const top = ["attack", "decay", "sustain", "release", "glideTime", "filterCutoff", "filterResonance", "filterKeytrack", "filterDrive", "filterVowel", "filter2Cutoff", "filter2Resonance", "filter2Keytrack", "noiseLevel", "noiseColor", "noiseResonance", "noiseDecay", "drive", "toneCutoff", "toneResonance", "bitcrushBits", "bitcrushAmount", "ringModMix", "chorusMix", "chorusDepthMs", "delayFeedback", "delayMix", "reverbDecay", "reverbMix", "ottDepth"].map((name) => coord(name, ranges[name], name, logs.has(name)));
  const topChoices = Object.entries(choices).map(([name, range]) => coord(name, range, name));
  const oscs = Array.from({ length: 8 }, (_, i) => [
    ...Object.entries({ ...ranges.osc, ...oscChoices }).map(([key, range]) => coord(`osc${i + 1}.${key}`, range, `oscillators.${i}.${key}`, logs.has(`osc.${key}`))),
    ...shapeCoords(`osc${i + 1}.wave`, `oscillators.${i}.wave`),
  ]).flat();
  const object = Object.entries({ ...ranges.object, ...objectChoices }).map(([key, range]) => coord(`object.${key}`, range, `modal.${key}`, logs.has(`object.${key}`)));
  const lfos = lfoIds.map((id, i) => [
    coord(`${id}.polarity`, choice(["unipolar", "bipolar"]), `lfos.${i}.polarity`),
    coord(`${id}.wave`, choice(lfoWaves.map((wave) => wave.id)), `lfos.${i}.wave`),
    coord(`${id}.division`, divisions, `lfos.${i}.division`),
    coord(`${id}.free`, yesNo, `lfos.${i}.free`),
    coord(`${id}.rate`, ranges.lfo.rate, `lfos.${i}.rate`, true),
    coord(`${id}.retrigger`, yesNo, `lfos.${i}.retrigger`),
    coord(`${id}.fade`, ranges.lfo.fade, `lfos.${i}.fade`, true),
    ...shapeCoords(`${id}.shape`, `lfos.${i}.shape`),
  ]).flat();
  const envs = envIds.map((id, i) => [
    coord(`${id}.polarity`, choice(["unipolar", "bipolar"]), `envs.${i}.polarity`),
    coord(`${id}.style`, choice(["adsr", "curve"]), `envs.${i}.style`),
    ...["attack", "decay", "sustain", "release"].map((key) => coord(`${id}.${key}`, ranges.envelope[key], `envs.${i}.${key}`, key !== "sustain")),
    coord(`${id}.length`, ranges.envelope.length, `envs.${i}.length`, true),
    coord(`${id}.division`, divisions, `envs.${i}.division`),
    ...shapeCoords(`${id}.shape`, `envs.${i}.shape`),
  ]).flat();
  const routes = Array.from({ length: maxRoutes }, (_, k) => [
    coord(`route${k + 1}.source`, choice(sources), `routes.${k}.source`),
    coord(`route${k + 1}.target`, choice(targets), `routes.${k}.target`),
    coord(`route${k + 1}.via`, choice([null, ...sources]), `routes.${k}.via`),
    coord(`route${k + 1}.sign`, choice([1, -1]), `routes.${k}.sign`),
    coord(`route${k + 1}.depth`, { min: 0, max: 1, decimals: 9 }, `routes.${k}.depth`),
  ]).flat();

  // --- Parts: [name, on?, switch, the setting that is its presence (or none)] ---
  const flag = (key) => [(p) => p[key] === true, (p, on) => (p[key] = on)];
  const slot = (list, i) => [(p) => p[list][i].exists && p[list][i].enabled !== false, (p, on) => Object.assign(p[list][i], on ? { exists: true, enabled: true } : { enabled: false })];
  const parts = [
    ...Array.from({ length: 8 }, (_, i) => [`osc${i + 1}`, (p) => p.oscillators[i].added && p.oscillators[i].enabled, (p, on) => Object.assign(p.oscillators[i], on ? { added: true, enabled: true } : { enabled: false }), `osc${i + 1}.gain`]),
    ["noise", ...flag("noiseEnabled"), "noiseLevel"],
    ["object", (p) => p.modal?.enabled === true, (p, on) => (p.modal.enabled = on), "object.level"],
    ["filter", ...flag("filterEnabled"), null],
    ["filter2", ...flag("filter2Enabled"), null],
    ["drive", (p) => p.driveEnabled !== false, (p, on) => (p.driveEnabled = on), "drive"],
    ["crush", ...flag("bitcrushEnabled"), "bitcrushAmount"],
    ["ring", ...flag("ringModEnabled"), "ringModMix"],
    ["chorus", ...flag("chorusEnabled"), "chorusMix"],
    ["delay", ...flag("delayEnabled"), "delayMix"],
    ["reverb", ...flag("reverbEnabled"), "reverbMix"],
    ["ott", ...flag("ottEnabled"), "ottDepth"],
    ...lfoIds.map((id, i) => [id, ...slot("lfos", i), null]),
    ...envIds.map((id, i) => [id, ...slot("envs", i), null]),
    ...Array.from({ length: maxRoutes }, (_, k) => [`route${k + 1}`, ...slot("routes", k), `route${k + 1}.depth`]),
  ];
  const presenceOf = new Map(parts.filter((part) => part[3]).map((part) => [part[3], part]));
  const pointParts = [...oscs, ...lfos, ...envs].filter((c) => c.switchOnly).map((c) => c.part);

  // Every coordinate, in order. Settings are a presence when they're one;
  // parts without a presence setting get a switch before their settings.
  const switchFor = (name) => parts.filter((part) => !part[3] && part[0] === name).map((part) => ({ name, part, switchOnly: true }));
  const coordinates = [
    ...top,
    ...topChoices,
    ...switchFor("filter"),
    ...switchFor("filter2"),
    ...oscs,
    ...object,
    ...lfoIds.flatMap((id) => [...switchFor(id), ...lfos.filter((c) => c.name.startsWith(`${id}.`))]),
    ...envIds.flatMap((id) => [...switchFor(id), ...envs.filter((c) => c.name.startsWith(`${id}.`))]),
    ...routes,
  ].map((c) => (c.switchOnly ? c : { ...c, part: presenceOf.get(c.name) ?? null }));
  const allParts = [...parts, ...pointParts];

  // Drafts: a patch with its lists as fixed slots.
  const defaultWave = JSON.stringify(shapeFrom(shapeSlots(createDefaultWave())));
  function draftOf(patch) {
    const { modulators, routes: list } = patch.modulation;
    const modulator = (id, make) => {
      const found = modulators.find((item) => item.id === id);
      const item = found ?? make(id);
      return { ...item, exists: Boolean(found), shape: shapeSlots(item.shape) };
    };
    return {
      ...patch,
      oscillators: patch.oscillators.map((osc) => ({ ...osc, wave: shapeSlots(osc.wave) })),
      modal: { ...patch.modal },
      lfos: lfoIds.map((id) => modulator(id, createLfo)),
      envs: envIds.map((id) => modulator(id, createEnvelope)),
      routes: Array.from({ length: maxRoutes }, (_, k) => {
        const route = list[k];
        if (!route) return { exists: false, enabled: false, source: "velocity", target: "amp", via: null, sign: 1, depth: 0 };
        return { exists: true, enabled: route.enabled !== false, source: route.source, target: route.target, via: route.via ?? null, sign: route.amount < 0 ? -1 : 1, depth: Math.abs(route.amount) / rangeOf(route.target) };
      }),
    };
  }

  function patchOf(draft, patch) {
    const { lfos: lfoSlots, envs: envSlots, routes: routeSlots, ...rest } = draft;
    const kept = (slots) =>
      slots
        .filter((item) => item.exists)
        .map((item) => {
          const out = { ...item, shape: shapeFrom(item.shape) };
          delete out.exists;
          return out;
        });
    // Modulators in the patch's own order, new ones after.
    const order = patch.modulation.modulators.map((item) => item.id);
    const modulators = [...kept(lfoSlots), ...kept(envSlots)].sort((a, b) => (order.indexOf(a.id) + 1 || 99) - (order.indexOf(b.id) + 1 || 99));
    const routes = routeSlots
      .filter((route) => route.exists)
      .map(({ source, target, via, sign, depth, enabled }) => ({ source, target, amount: Number((sign * depth * rangeOf(target)).toFixed(4)), enabled, ...(via ? { via } : {}) }));
    return {
      ...rest,
      oscillators: draft.oscillators.map((osc, i) => {
        const wave = shapeFrom(osc.wave);
        // A slot that had no drawn wave and still has the default keeps none.
        const unchanged = patch.oscillators[i].wave === undefined && JSON.stringify(wave) === defaultWave;
        const plain = { ...osc, wave };
        if (unchanged) delete plain.wave;
        return plain;
      }),
      modulation: sanitizeModulation({ modulators, routes }),
    };
  }

  /**
   * A patch's positions: one number per coordinate, in `coordinates` order.
   * Off parts sit at minus their off stretch for the patch's Type.
   */
  function toPositions(patch) {
    const draft = draftOf(patch);
    return Float64Array.from(coordinates, ({ get, range, log, part, switchOnly }) => {
      if (part && !part[1](draft)) return offAt(patch, part);
      if (switchOnly) return 1;
      const u = toUnit(get(draft), range, log);
      // An on part at its identity stays (just) on.
      return part ? Math.max(u, 1e-12) : u;
    });
  }

  /**
   * The patch at some positions: each setting read out (rounded as its
   * control shows it), each part on exactly when its presence is above 0.
   * An off part's presence setting keeps its last value; what isn't covered
   * keeps the patch's.
   */
  function fromPositions(patch, positions) {
    const draft = draftOf(patch);
    coordinates.forEach(({ set, range, log, part, switchOnly }, k) => {
      const u = positions[k];
      if (part) part[2](draft, u > 0);
      if (switchOnly || (part && u <= 0)) return;
      set(draft, fromUnit(u, range, log));
    });
    return patchOf(draft, patch);
  }

  /** Which parts are on, by name (for partUse and readouts). */
  function partsOn(patch) {
    const draft = draftOf(patch);
    return Object.fromEntries(allParts.map(([name, isOn]) => [name, Boolean(isOn(draft))]));
  }

  /** Every coordinate's value in its own units, in `coordinates` order. */
  function settingsOf(patch) {
    const draft = draftOf(patch);
    return coordinates.map((c) => (c.switchOnly ? Boolean(c.part[1](draft)) : c.get(draft)));
  }

  return { coordinates, parts, allParts, toPositions, fromPositions, partsOn, settingsOf };
}

// The exact layout (the walk's): every drawn point its own slot.
export const { coordinates, parts, allParts, toPositions, fromPositions, partsOn, settingsOf } = buildLayout("points");
// The compact layout (the flow's): each drawn shape as 32 heights.
export const compact = buildLayout("heights");
