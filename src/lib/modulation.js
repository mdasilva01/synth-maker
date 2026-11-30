// Modulation: a list of modulators (LFOs and envelopes) plus routes that
// connect any source to any target. Routing lives only in `routes`; a
// modulator never picks its own target.
//
// Modulator shapes:
//   { id: "lfo1", kind: "lfo", polarity, wave, shape, sync, rate, division, free, retrigger, fade }
//     (wave is a standard shape computed exactly, or "custom" for the drawn `shape`;
//     timed by `division` at the BPM, or with `free` by `rate` in Hz whatever
//     the tempo; `retrigger` starts its wave afresh with each note instead of
//     running on the song clock; `fade` swells it in over that many seconds)
//   { id: "env1", kind: "env", polarity, style: "adsr", attack, decay, sustain, release }
//   { id: "env2", kind: "env", polarity, style: "curve", shape, sync, length, division }
// Polarity "bipolar" swings -1..1 around the curve's middle line; "unipolar"
// runs 0..1 from its bottom.
//
// Route: { source, target, amount, via? }, with `amount` in the target's own
// units (semitones, octaves, %, dB). Sources are modulator ids or built-ins.
// `via` names another source that scales the route: at its lowest the route
// does nothing, at its highest the full amount (velocity deepening vibrato,
// an envelope fading an LFO in).
//
// Targets are the fixed ones in `modTargets`, plus some per part of the
// patch: "osc3.pitch" (one oscillator's level, pitch, pan, FM or table
// position) and "lfo2.rate" / "env1.depth" (a modulator's speed or depth).
// A modulator can't, through any chain of routes, move itself (the audio
// would fall silent), so sanitizeModulation drops routes that would.
import { buildPreset, nearestDivision, sampleShape, sanitizeShape, shaperDivisions } from "./shapes.js";
import { inRange, ranges } from "./ranges.js";
import { clamp } from "./helpers.js";

export const maxLfos = 8;
export const maxEnvelopes = 6;
export const maxRoutes = 16;

export const builtinSources = [
  { id: "velocity", label: "Velocity", bipolar: false, note: "how hard the note was played: on-screen keys are softer near the top, number keys always play at full strength" },
  { id: "keytrack", label: "Key track", bipolar: true, note: "note position: -1 four octaves below middle C, +1 four above" },
  { id: "random", label: "Random", bipolar: true, note: "a new random value for every note" },
];

// `range` is the slider's reach in the target's units. `kind` says how a
// route moves it: "param" adds amount x source; "level" turns it down where
// the source is low (like Volume: full amount silences it at that end);
// "mix" does the same to an effect's wet/dry mix. `group` sorts the menus.
const percent = { unit: "%", range: 100, step: 1, decimals: 0 };
const octaves = { unit: "oct", range: 5, step: 0.01, decimals: 2 };
export const modTargets = [
  { id: "pitch", label: "Pitch", group: "Voice", kind: "param", unit: "st", range: 24, step: 0.05, decimals: 2 },
  { id: "amp", label: "Volume", group: "Voice", kind: "level", ...percent },
  { id: "pan", label: "Pan", group: "Voice", kind: "param", ...percent },
  // Scans every Table oscillator's wavetable (Morph in older patches).
  { id: "position", label: "Table position (all)", group: "Voice", kind: "param", ...percent },
  { id: "filter", label: "Filter 1", group: "Filters", kind: "param", ...octaves },
  // Linear in Hz: swings past zero close the filter completely, for choppy gates.
  { id: "filterHz", label: "Filter 1 (Hz)", group: "Filters", kind: "param", unit: "Hz", range: 8000, step: 1, decimals: 0 },
  { id: "res1", label: "Filter 1 resonance", group: "Filters", kind: "param", unit: "%", range: 100, step: 1, decimals: 0 },
  { id: "filter2", label: "Filter 2", group: "Filters", kind: "param", ...octaves },
  { id: "filter2Hz", label: "Filter 2 (Hz)", group: "Filters", kind: "param", unit: "Hz", range: 8000, step: 1, decimals: 0 },
  { id: "res2", label: "Filter 2 resonance", group: "Filters", kind: "param", unit: "%", range: 100, step: 1, decimals: 0 },
  { id: "noise", label: "Noise level", group: "Sources", kind: "level", ...percent },
  { id: "noiseColor", label: "Noise colour", group: "Sources", kind: "param", ...octaves },
  { id: "object", label: "Object level", group: "Sources", kind: "level", ...percent },
  { id: "drive", label: "Drive", group: "Effects", kind: "drive", unit: "dB", range: 18, step: 0.5, decimals: 1 },
  { id: "tone", label: "Tone", group: "Effects", kind: "param", ...octaves },
  { id: "crush", label: "Bitcrush mix", group: "Effects", kind: "mix", ...percent },
  { id: "ring", label: "Ring mod mix", group: "Effects", kind: "mix", ...percent },
];

// Per oscillator ("osc3.pitch"), by aspect.
const oscAspects = {
  level: { label: "level", kind: "level", ...percent },
  pitch: { label: "pitch", kind: "param", unit: "st", range: 24, step: 0.05, decimals: 2 },
  pan: { label: "pan", kind: "param", ...percent },
  // FM depth, in the same index units as the oscillator's FM Amount.
  fm: { label: "FM amount", kind: "param", unit: "idx", range: 16, step: 0.05, decimals: 2 },
  position: { label: "table position", kind: "param", ...percent },
};
// Per modulator ("lfo2.rate", "env1.depth").
const modulatorAspects = {
  rate: { label: "speed", kind: "param", ...percent },
  depth: { label: "depth", kind: "level", ...percent },
};

// A target by id, fixed or per part. Labels name parts by id ("Osc 3");
// modTargetLabel gives the panel's own numbering.
export function getModTarget(id) {
  const fixed = modTargets.find((target) => target.id === id);
  if (fixed) return fixed;
  const osc = /^osc(\d+)\.(level|pitch|pan|fm|position)$/.exec(id || "");
  if (osc) return { id, group: `Osc ${osc[1]}`, osc: Number(osc[1]), aspect: osc[2], ...oscAspects[osc[2]], label: `Osc ${osc[1]} ${oscAspects[osc[2]].label}` };
  const mod = /^((?:lfo|env)\d+)\.(rate|depth)$/.exec(id || "");
  if (mod && !(mod[1].startsWith("env") && mod[2] === "rate")) {
    return { id, group: "Modulators", modulator: mod[1], aspect: mod[2], ...modulatorAspects[mod[2]], label: `${getModulatorLabel(mod[1])} ${modulatorAspects[mod[2]].label}` };
  }
  return null;
}

// Every target that applies to this patch, for the menus, grouped:
// [{ group, targets: [{ id, label }] }]. Oscillators are numbered as the
// Oscillators panel numbers them (by place, among those added).
export function listModTargets({ oscillators = [], modulators = [] } = {}) {
  const groups = new Map();
  const add = (group, target) => {
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(target);
  };
  modTargets.forEach((target) => add(target.group, { id: target.id, label: target.label }));
  oscillators
    .filter((osc) => osc.added)
    .forEach((osc, index) => {
      Object.entries(oscAspects).forEach(([aspect, info]) => {
        if (aspect === "fm" && osc.mod !== "fm") return;
        if (aspect === "position" && osc.type !== "table") return;
        add(`Osc ${index + 1}`, { id: `osc${osc.id}.${aspect}`, label: `Osc ${index + 1} ${info.label}` });
      });
    });
  modulators.forEach((modulator) => {
    Object.entries(modulatorAspects).forEach(([aspect, info]) => {
      if (aspect === "rate" && modulator.kind !== "lfo") return;
      add("Modulators", { id: `${modulator.id}.${aspect}`, label: `${getModulatorLabel(modulator.id)} ${info.label}` });
    });
  });
  return [...groups].map(([group, targets]) => ({ group, targets }));
}

// A target's label as the panels show it (oscillators by their place).
export function modTargetLabel(id, oscillators = []) {
  const target = getModTarget(id);
  if (!target) return id;
  if (target.osc == null) return target.label;
  const index = oscillators.filter((osc) => osc.added).findIndex((osc) => osc.id === target.osc);
  return `Osc ${index >= 0 ? index + 1 : target.osc} ${oscAspects[target.aspect].label}`;
}

// What a new route starts at, in the target's units.
const defaultAmounts = { pitch: 2, filter: 1, filterHz: 1000, filter2: 1, filter2Hz: 1000, res1: 4, res2: 4, amp: 50, drive: 6, pan: 50, position: 50, noise: 50, noiseColor: 1, object: 50, sample: 50, tone: 1, crush: 50, ring: 50 };
const defaultAspectAmounts = { level: 50, pitch: 2, pan: 50, fm: 2, position: 50, rate: 50, depth: 100 };
export function defaultRouteAmount(targetId) {
  const target = getModTarget(targetId);
  if (!target) return 0;
  return defaultAmounts[targetId] ?? defaultAspectAmounts[target.aspect] ?? target.range / 2;
}
// (Kept for older callers: the fixed targets' starting amounts.)
export const defaultRouteAmounts = defaultAmounts;

export const lfoWaves = [
  { id: "sine", label: "Sine" },
  { id: "triangle", label: "Tri" },
  { id: "rampDown", label: "Saw ↓" },
  { id: "rampUp", label: "Saw ↑" },
  { id: "square", label: "Square" },
  { id: "custom", label: "Draw" },
];

// An LFO's value (0..1) at cycle position x: standard waves exactly, custom
// ones from the drawn shape.
function lfoWaveValue(wave, x) {
  if (wave === "triangle") return x < 0.25 ? 0.5 + 2 * x : x < 0.75 ? 1.5 - 2 * x : 2 * x - 1.5;
  if (wave === "rampDown") return 1 - x;
  if (wave === "rampUp") return x;
  if (wave === "square") return x < 0.5 ? 1 : 0;
  return 0.5 + 0.5 * Math.sin(2 * Math.PI * x);
}

export function sampleLfo(modulator, count) {
  if (modulator.wave === "custom") return sampleShape(modulator.shape, count);
  return Float32Array.from({ length: count }, (_, i) => lfoWaveValue(modulator.wave, i / count));
}
export const curveShapePresets = ["zap", "rampDown", "rampUp", "gate", "random"];

function number(value, fallback, min, max) {
  const parsed = Number(value);
  return clamp(Number.isFinite(parsed) ? parsed : fallback, min, max);
}

export function getModulatorLabel(id) {
  const match = /^(lfo|env)(\d+)$/.exec(id);
  if (!match) return id;
  return `${match[1] === "lfo" ? "LFO" : "Env"} ${match[2]}`;
}

// The old Filter section envelope. Routes from it are only read from older
// patches, which upgradeSound (lib/upgrade.js) turns into an envelope.
const legacyFilterEnvSource = { id: "filterEnv", label: "Filter env", bipolar: false };

export function getSourceInfo(id, modulators) {
  const builtin = builtinSources.find((source) => source.id === id);
  if (builtin) return builtin;
  if (id === legacyFilterEnvSource.id) return legacyFilterEnvSource;
  const modulator = modulators.find((item) => item.id === id);
  if (!modulator) return null;
  return { id, label: getModulatorLabel(id), bipolar: modulator.polarity === "bipolar" };
}

export function nextModulatorId(modulators, kind) {
  const used = new Set(modulators.map((modulator) => modulator.id));
  for (let n = 1; ; n++) if (!used.has(`${kind}${n}`)) return `${kind}${n}`;
}

// Modulators always follow the BPM. Asked for a free rate (Hz) or length
// (seconds) without a division, or with sync off, they take the note
// length nearest to it at 120 BPM, so a short drum drop stays short.
function timingFrom(changes, freeSeconds, fallback) {
  const free = changes.sync === false || changes.division === undefined;
  return { sync: true, division: free && freeSeconds ? nearestDivision(freeSeconds) : changes.division ?? fallback };
}

export function createLfo(id, changes = {}) {
  const timing = timingFrom(changes, changes.rate ? 1 / changes.rate : null, "1/4");
  return { id, kind: "lfo", enabled: true, polarity: "bipolar", wave: "sine", shape: buildPreset("sine"), rate: 2, free: false, retrigger: false, fade: 0, ...changes, ...timing };
}

// The range a free LFO's rate can take, in Hz.
export const freeLfoRange = [0.05, 20];

export function createEnvelope(id, changes = {}) {
  return {
    id,
    kind: "env",
    enabled: true,
    polarity: "unipolar",
    style: "adsr",
    attack: 0.01,
    decay: 0.3,
    sustain: 0.4,
    release: 0.3,
    shape: buildPreset("zap"),
    length: 0.3,
    ...changes,
    ...timingFrom(changes, changes.length ?? null, "1/8"),
  };
}

// Seconds per cycle (LFO) or length (drawn envelope) for synced timing.
export function divisionSeconds(division, tempo) {
  return (shaperDivisions[division] || shaperDivisions["1/8"]).beats * (60 / (tempo || 120));
}

// A free LFO runs at its own rate in Hz; every other one (and every
// drawn envelope) follows the BPM through its division.
export function getLfoRate(modulator, tempo) {
  if (modulator.free) return clamp(Number(modulator.rate) || 2, freeLfoRange[0], freeLfoRange[1]);
  return 1 / divisionSeconds(modulator.division, tempo);
}

export function getCurveLength(modulator, tempo) {
  return divisionSeconds(modulator.division, tempo);
}

function sanitizeModulator(raw) {
  if (!raw || typeof raw !== "object" || !/^(lfo|env)\d+$/.test(raw.id || "")) return null;
  const polarity = raw.polarity === "unipolar" ? "unipolar" : "bipolar";
  // The division: kept when synced; an older free-running setting (Hz or
  // seconds, before `free` existed) becomes the note length nearest its
  // speed at 120 BPM. (A `free` LFO keeps its own rate as well.)
  const freeSeconds = raw.kind === "lfo" ? 1 / number(raw.rate, 2, 0.02, 80) : number(raw.length, 0.5, 0.02, 8);
  const timing = {
    enabled: raw.enabled !== false,
    sync: true,
    division: raw.sync && shaperDivisions[raw.division] ? raw.division : nearestDivision(freeSeconds),
  };

  if (raw.kind === "lfo" && raw.id.startsWith("lfo")) {
    return createLfo(raw.id, {
      polarity,
      ...timing,
      wave: lfoWaves.some((wave) => wave.id === raw.wave) ? raw.wave : "sine",
      shape: sanitizeShape(raw.shape, buildPreset("sine")),
      // Older patches have no `free` and stay on the BPM.
      free: raw.free === true,
      rate: raw.free === true ? number(raw.rate, 2, freeLfoRange[0], freeLfoRange[1]) : inRange(ranges.lfo.rate, raw.rate, 2),
      retrigger: raw.retrigger === true,
      fade: inRange(ranges.lfo.fade, raw.fade, 0),
    });
  }

  if (raw.kind === "env" && raw.id.startsWith("env")) {
    return createEnvelope(raw.id, {
      polarity: raw.polarity === "bipolar" ? "bipolar" : "unipolar",
      ...timing,
      style: raw.style === "curve" ? "curve" : "adsr",
      attack: inRange(ranges.envelope.attack, raw.attack, 0.01),
      decay: inRange(ranges.envelope.decay, raw.decay, 0.3),
      sustain: inRange(ranges.envelope.sustain, raw.sustain, 0.4),
      release: inRange(ranges.envelope.release, raw.release, 0.3),
      shape: sanitizeShape(raw.shape, buildPreset("zap")),
      length: inRange(ranges.envelope.length, raw.length, 0.3),
    });
  }

  return null;
}

export function sanitizeModulation(value) {
  const modulators = [];
  const lfos = { count: 0 };
  const envs = { count: 0 };
  (Array.isArray(value?.modulators) ? value.modulators : []).forEach((raw) => {
    const modulator = sanitizeModulator(raw);
    if (!modulator || modulators.some((item) => item.id === modulator.id)) return;
    const counter = modulator.kind === "lfo" ? lfos : envs;
    if (counter.count >= (modulator.kind === "lfo" ? maxLfos : maxEnvelopes)) return;
    counter.count++;
    modulators.push(modulator);
  });

  const modulatorIds = new Set(modulators.map((modulator) => modulator.id));
  // Which modulators move which (through a speed or depth target, or a
  // via on such a route); a route that would close a loop is dropped.
  const movers = new Map();
  const reaches = (from, to, seen = new Set()) => {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return [...(movers.get(from) ?? [])].some((next) => reaches(next, to, seen));
  };
  const routes = [];
  (Array.isArray(value?.routes) ? value.routes : [])
    .map((route) => (route?.target === "morph" ? { ...route, target: "position" } : route))
    .forEach((route) => {
      if (!route || routes.length >= maxRoutes) return;
      const target = getModTarget(route.target);
      if (!target || !getSourceInfo(route.source, modulators)) return;
      if (target.modulator && !modulatorIds.has(target.modulator)) return;
      const via = route.via && route.via !== route.source && getSourceInfo(route.via, modulators) ? route.via : null;
      if (target.modulator) {
        const from = [route.source, via].filter((id) => id && modulatorIds.has(id));
        if (from.some((id) => reaches(target.modulator, id))) return;
        from.forEach((id) => {
          if (!movers.has(id)) movers.set(id, new Set());
          movers.get(id).add(target.modulator);
        });
      }
      routes.push({
        source: route.source,
        target: target.id,
        amount: number(route.amount, 0, -target.range, target.range),
        enabled: route.enabled !== false,
        ...(via ? { via } : {}),
      });
    });

  return { modulators, routes };
}

// The routes that sound: switched on, from a modulator that is switched on.
export function getActiveRoutes({ modulators, routes }) {
  const isOn = (id) => modulators.find((item) => item.id === id)?.enabled !== false;
  const isBuiltin = (id) => builtinSources.some((source) => source.id === id);
  return routes
    .filter((route) => route.enabled !== false && isOn(route.source))
    // A via that's switched off (or gone) scales nothing: the route acts
    // as if it had none.
    .map((route) => (route.via && !isBuiltin(route.via) && !(modulators.some((item) => item.id === route.via) && isOn(route.via)) ? { ...route, via: undefined } : route));
}

// --- Older patches ----------------------------------------------------------
// Before modulators existed, patches had one LFO (pitch or filter), three
// fixed shapers, and a mod matrix with LFO 2. They convert to the same sound:
// shaper depths already use the route units, and the curve mappings match.

const legacyLfo2Shapes = { sine: "sine", triangle: "triangle", sawtooth: "rampUp", square: "square" };
const legacyMatrixScale = { pitch: 12, filter: 4, filter2: 4, amp: 100, pan: 100, morph: 100 };
const legacyMatrixSources = { lfo: "lfo1", lfo2: "lfo2", env2: "filterEnv" };
const bipolarShaperTargets = ["pitch", "filter", "pan"];

export function createDefaultRoutes() {
  return [{ source: "velocity", target: "amp", amount: 60 }];
}

export function migrateLegacyModulation(legacy) {
  const modulators = [];
  const routes = [];
  const matrix = Array.isArray(legacy.modMatrix) ? legacy.modMatrix : null;
  const matrixUses = (source) => (matrix || []).some((slot) => slot?.source === source && Math.abs(Number(slot.amount) || 0) > 0.001);
  const lfoTarget = legacy.lfoTarget ?? "off";
  const lfoDepth = Number(legacy.lfoDepth) || 0;

  if ((lfoTarget !== "off" && lfoDepth > 0) || matrixUses("lfo")) {
    modulators.push(createLfo("lfo1", { rate: number(legacy.lfoRate, 1, 0.02, 80) }));
    if (lfoTarget === "pitch" && lfoDepth > 0) routes.push({ source: "lfo1", target: "pitch", amount: lfoDepth / 100 });
    if (lfoTarget === "filter" && lfoDepth > 0) routes.push({ source: "lfo1", target: "filterHz", amount: lfoDepth });
  }

  if (matrixUses("lfo2")) {
    const wave = legacyLfo2Shapes[legacy.lfo2Wave] || "triangle";
    modulators.push(createLfo("lfo2", { rate: number(legacy.lfo2Rate, 2, 0.02, 80), wave, shape: buildPreset(wave) }));
  }

  (Array.isArray(legacy.shapers) ? legacy.shapers : []).forEach((shaper) => {
    if (!shaper?.enabled || !(Number(shaper.depth) > 0)) return;
    const polarity = bipolarShaperTargets.includes(shaper.target) ? "bipolar" : "unipolar";
    const timing = { sync: Boolean(shaper.sync), division: shaper.division };
    const modulator =
      shaper.mode === "once"
        ? createEnvelope(nextModulatorId(modulators, "env"), { polarity, style: "curve", shape: shaper.shape, length: shaper.length, ...timing })
        : createLfo(nextModulatorId(modulators, "lfo"), { polarity, wave: "custom", shape: shaper.shape, rate: shaper.rate, ...timing });
    modulators.push(modulator);
    routes.push({ source: modulator.id, target: shaper.target, amount: Number(shaper.depth) });
    // Filter shapers moved both filters.
    if (shaper.target === "filter") routes.push({ source: modulator.id, target: "filter2", amount: Number(shaper.depth) });
  });

  if (matrix) {
    matrix.forEach((slot) => {
      const source = legacyMatrixSources[slot?.source] ?? slot?.source;
      const scale = legacyMatrixScale[slot?.target];
      if (!scale || !(Math.abs(Number(slot.amount) || 0) > 0.001)) return;
      routes.push({ source, target: slot.target, amount: Number((Number(slot.amount) * scale).toFixed(3)) });
    });
  } else {
    routes.push(...createDefaultRoutes());
  }

  return sanitizeModulation({ modulators, routes });
}

// A patch's modulation, from the current format or converted from an older one.
export function readModulation(patchLike) {
  if (patchLike?.modulation?.version === 2) return sanitizeModulation(patchLike.modulation);
  return migrateLegacyModulation(patchLike || {});
}
