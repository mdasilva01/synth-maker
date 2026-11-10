// Modulation: a list of modulators (LFOs and envelopes) plus routes that
// connect any source to any target. Routing lives only in `routes`; a
// modulator never picks its own target.
//
// Modulator shapes:
//   { id: "lfo1", kind: "lfo", polarity, wave, shape, sync, rate, division }
//     (wave is a standard shape computed exactly, or "custom" for the drawn `shape`)
//   { id: "env1", kind: "env", polarity, style: "adsr", attack, decay, sustain, release }
//   { id: "env2", kind: "env", polarity, style: "curve", shape, sync, length, division }
// Polarity "bipolar" swings -1..1 around the curve's middle line; "unipolar"
// runs 0..1 from its bottom.
//
// Route: { source, target, amount }, with `amount` in the target's own units
// (semitones, octaves, %, dB). Sources are modulator ids or built-ins.
import { buildPreset, nearestDivision, sampleShape, sanitizeShape, shaperDivisions } from "./shapes.js";

export const maxLfos = 8;
export const maxEnvelopes = 6;
export const maxRoutes = 16;

export const builtinSources = [
  { id: "velocity", label: "Velocity", bipolar: false, note: "how hard the note was played: on-screen keys are softer near the top, number keys always play at full strength" },
  { id: "keytrack", label: "Key track", bipolar: true, note: "note position: -1 four octaves below middle C, +1 four above" },
  { id: "random", label: "Random", bipolar: true, note: "a new random value for every note" },
];

// `range` is the slider's reach in the target's units.
export const modTargets = [
  { id: "pitch", label: "Pitch", unit: "st", range: 24, step: 0.05, decimals: 2 },
  { id: "filter", label: "Filter 1", unit: "oct", range: 5, step: 0.01, decimals: 2 },
  // Linear in Hz: swings past zero close the filter completely, for choppy gates.
  { id: "filterHz", label: "Filter 1 (Hz)", unit: "Hz", range: 8000, step: 1, decimals: 0 },
  { id: "filter2", label: "Filter 2", unit: "oct", range: 5, step: 0.01, decimals: 2 },
  { id: "amp", label: "Volume", unit: "%", range: 100, step: 1, decimals: 0 },
  { id: "drive", label: "Drive", unit: "dB", range: 18, step: 0.5, decimals: 1 },
  { id: "pan", label: "Pan", unit: "%", range: 100, step: 1, decimals: 0 },
  // Scans a Table oscillator's wavetable (Morph in older patches).
  { id: "position", label: "Table position", unit: "%", range: 100, step: 1, decimals: 0 },
];

// What a new route starts at, in the target's units.
export const defaultRouteAmounts = { pitch: 2, filter: 1, filterHz: 1000, filter2: 1, amp: 50, drive: 6, pan: 50, position: 50 };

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

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function number(value, fallback, min, max) {
  const parsed = Number(value);
  return clamp(Number.isFinite(parsed) ? parsed : fallback, min, max);
}

export function getModTarget(id) {
  return modTargets.find((target) => target.id === id);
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
  return { id, kind: "lfo", enabled: true, polarity: "bipolar", wave: "sine", shape: buildPreset("sine"), rate: 2, ...changes, ...timing };
}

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

// Always from the division: every modulator follows the BPM. (`rate` and
// `length` are only read once, to convert an older free-running setting.)
export function getLfoRate(modulator, tempo) {
  return 1 / divisionSeconds(modulator.division, tempo);
}

export function getCurveLength(modulator, tempo) {
  return divisionSeconds(modulator.division, tempo);
}

function sanitizeModulator(raw) {
  if (!raw || typeof raw !== "object" || !/^(lfo|env)\d+$/.test(raw.id || "")) return null;
  const polarity = raw.polarity === "unipolar" ? "unipolar" : "bipolar";
  // Always synced. A free-running one (from an older patch, or rolled in
  // Hz/seconds) becomes the division nearest its speed at 120 BPM.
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
      rate: number(raw.rate, 2, 0.02, 80),
    });
  }

  if (raw.kind === "env" && raw.id.startsWith("env")) {
    return createEnvelope(raw.id, {
      polarity: raw.polarity === "bipolar" ? "bipolar" : "unipolar",
      ...timing,
      style: raw.style === "curve" ? "curve" : "adsr",
      attack: number(raw.attack, 0.01, 0.001, 4),
      decay: number(raw.decay, 0.3, 0.001, 4),
      sustain: number(raw.sustain, 0.4, 0, 1),
      release: number(raw.release, 0.3, 0.01, 6),
      shape: sanitizeShape(raw.shape, buildPreset("zap")),
      length: number(raw.length, 0.3, 0.02, 8),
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

  const routes = (Array.isArray(value?.routes) ? value.routes : [])
    .map((route) => (route?.target === "morph" ? { ...route, target: "position" } : route))
    .filter((route) => route && getModTarget(route.target) && getSourceInfo(route.source, modulators))
    .slice(0, maxRoutes)
    .map((route) => {
      const target = getModTarget(route.target);
      return { source: route.source, target: target.id, amount: number(route.amount, 0, -target.range, target.range), enabled: route.enabled !== false };
    });

  return { modulators, routes };
}

// The routes that sound: switched on, from a modulator that is switched on.
export function getActiveRoutes({ modulators, routes }) {
  return routes.filter((route) => {
    if (route.enabled === false) return false;
    const modulator = modulators.find((item) => item.id === route.source);
    return !modulator || modulator.enabled !== false;
  });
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
