// Sound format upgrades. Before version 3, a few settings had no control of
// their own: the patch Type (kick, hat...) and Space ("wide", "scattered")
// changed the sound behind the scenes, and the filter had a hard-wired
// envelope. Version 3 makes each of those an ordinary, visible setting:
//
//   drum pitch drop    -> an envelope routed to Pitch
//   filter envelope    -> an envelope routed to Filter 1 (Hz)
//   noise tone by type -> noiseFilterType / noiseColor / noiseResonance
//   snare/clap click   -> noiseSnap
//   Space panning      -> each oscillator's `pan`
//   ring rate in Hz    -> ringModRatio (multiples of the note)
//
// Version 4 replaced Morph with wavetables: an oscillator that morphed
// between two waves becomes a Table oscillator playing a two-frame table of
// those waves, with Position where Morph was (and Morph routes move it).
//
// upgradeSound converts an older sound so it plays the same: an old patch,
// or a band part (src/band/sounds.js still builds sounds the old way), so the
// engine upgrades whatever it is given.
import { buildPreset } from "./shapes.js";
import { createEnvelope, migrateLegacyModulation, nextModulatorId } from "./modulation.js";

export const soundVersion = 4;

// Types that were mostly noise (they also always had noise on).
export const noiseHeavyTypes = ["hat", "cymbal", "clap"];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Starting pitch and settled pitch (as frequency ratios) and the drop time.
const drumPitchDrops = {
  kick: { start: 3.2, end: 0.82, time: 0.09 },
  tom: { start: 1.85, end: 0.92, time: 0.16 },
  perc: { start: 1.45, end: 0.95, time: 0.07 },
  rim: { start: 1.25, end: 1, time: 0.025 },
};

// A drum's pitch drop as an envelope routed to Pitch: a straight line in
// semitones from the start pitch to the settled one, then held (the same
// curve as the old exponential frequency ramp).
export function addPitchDrop(modulation, type) {
  const drop = drumPitchDrops[type];
  if (!drop) return modulation;
  const startSt = 12 * Math.log2(drop.start);
  const endSt = 12 * Math.log2(drop.end);
  // Bipolar: the curve's top (1) is +startSt; its end sits at endSt.
  const endY = (endSt / startSt + 1) / 2;
  const id = nextModulatorId(modulation.modulators, "env");
  const envelope = createEnvelope(id, {
    polarity: "bipolar",
    style: "curve",
    shape: { curve: "line", points: [{ x: 0, y: 1 }, { x: 1, y: endY }] },
    length: drop.time,
  });
  return {
    modulators: [...modulation.modulators, envelope],
    routes: [...modulation.routes, { source: id, target: "pitch", amount: startSt }],
  };
}

// A filter envelope: an ADSR envelope routed to Filter 1 in Hz.
export function addFilterEnvelope(modulation, { attack, decay, sustain, release, amount }) {
  const id = nextModulatorId(modulation.modulators, "env");
  const envelope = createEnvelope(id, { polarity: "unipolar", style: "adsr", attack, decay, sustain, release, shape: buildPreset("zap") });
  return {
    id,
    modulation: {
      modulators: [...modulation.modulators, envelope],
      routes: [...modulation.routes, { source: id, target: "filterHz", amount }],
    },
  };
}

// The noise tone each type used to get.
export function getTypeNoiseColor(type, cutoff) {
  if (type === "kick" || type === "tom" || type === "bass") {
    return { noiseFilterType: "lowpass", noiseColor: Math.round(clamp(cutoff * 0.85, 180, 2600)), noiseResonance: 0.7 };
  }
  if (type === "hat" || type === "cymbal") return { noiseFilterType: "highpass", noiseColor: 6200, noiseResonance: 0.9 };
  if (type === "clap") return { noiseFilterType: "bandpass", noiseColor: 5200, noiseResonance: 1.8 };
  return { noiseFilterType: "bandpass", noiseColor: Math.round(clamp(cutoff * 0.75, 650, 5200)), noiseResonance: 0.8 };
}

export function getTypeNoiseSnap(type) {
  return type === "snare" || type === "clap" ? type : "off";
}

// How Space used to place oscillators, by position among the enabled ones.
const spacePans = {
  scattered: [-0.76, 0.72, -0.42, 0.38, -0.9, 0.88, -0.18, 0.16],
  wide: [-0.32, 0.32, -0.18, 0.18, -0.46, 0.46, -0.08, 0.08],
};
export function getSpacePan(space, index, total) {
  const pattern = spacePans[space];
  return pattern && total > 1 ? pattern[index % pattern.length] : 0;
}

export function panOscillators(oscillators, space) {
  const enabled = oscillators.filter((osc) => osc.enabled);
  return oscillators.map((osc) => ({ ...osc, pan: osc.enabled ? getSpacePan(space, enabled.indexOf(osc), enabled.length) : 0 }));
}

// Ring mod rates above 20 Hz already followed the note, snapped to half
// multiples of it at middle C; below that they were a fixed tremolo, which
// an LFO on Volume now covers, so those become the lowest ratio.
export function ringRateToRatio(rate) {
  return rate < 20 ? 0.5 : Math.max(0.5, Math.round((rate / 261.63) * 2) / 2);
}

const legacyKeys = [
  "filterEnvelopeAmount",
  "filterAttack",
  "filterDecay",
  "filterSustain",
  "filterRelease",
  "ringModRate",
  "shapers",
  "lfoTarget",
  "lfoRate",
  "lfoDepth",
  "modMatrix",
  "lfo2Rate",
  "lfo2Wave",
];

const upgradeCache = new WeakMap();

export function upgradeSound(sound) {
  if (!sound || sound.version >= soundVersion) return sound;
  if (upgradeCache.has(sound)) return upgradeCache.get(sound);
  const upgraded = upgradeToV4(sound.version >= 3 ? sound : upgradeToV3(sound));
  upgradeCache.set(sound, upgraded);
  return upgraded;
}

function upgradeToV4(sound) {
  const routes = sound.modulation.routes.map((route) => (route.target === "morph" ? { ...route, target: "position" } : route));
  // In version 3 any Morph route gave every oscillator a morph partner.
  const morphRouted = routes.some((route) => route.target === "position" && Math.abs(route.amount) > 1e-4);
  const oscillators = (sound.oscillators ?? []).map((osc) => {
    const { morph = 0, morphType = "square", morphWave, ...rest } = osc;
    if (!(morph > 0.001 || morphRouted) || osc.type === "table") return rest;
    return {
      ...rest,
      type: "table",
      table: "pair",
      tablePair: { a: { type: osc.type, wave: osc.wave }, b: { type: morphType, wave: morphWave } },
      tablePosition: Math.min(1, Math.max(0, morph)),
    };
  });
  return { ...sound, oscillators, modulation: { ...sound.modulation, routes }, version: soundVersion };
}

function upgradeToV3(sound) {

  const type = sound.synthType;
  const cutoff = sound.filterCutoff ?? 3400;
  let modulation = sound.modulation ?? migrateLegacyModulation(sound);

  // The filter envelope never moved formant or comb filters.
  const amount = Number(sound.filterEnvelopeAmount) || 0;
  const routedFrom = modulation.routes.some((route) => route.source === "filterEnv");
  const movesCutoff = sound.filterType !== "formant" && sound.filterType !== "comb" && Math.abs(amount) > 1e-3;
  if (movesCutoff || routedFrom) {
    const added = addFilterEnvelope(modulation, {
      attack: sound.filterAttack ?? 0.005,
      decay: sound.filterDecay ?? 0.25,
      sustain: sound.filterSustain ?? 0.4,
      release: sound.filterRelease ?? 0.3,
      // The old envelope peaked at the cutoff plus the amount, kept in range.
      amount: movesCutoff ? clamp(cutoff + amount, 20, 18000) - clamp(cutoff, 20, 18000) : 0,
    });
    modulation = {
      modulators: added.modulation.modulators,
      routes: added.modulation.routes
        .filter((route) => !(route.source === added.id && route.amount === 0))
        .map((route) => (route.source === "filterEnv" ? { ...route, source: added.id } : route)),
    };
  }
  modulation = addPitchDrop(modulation, type);

  const rest = { ...sound };
  legacyKeys.forEach((key) => delete rest[key]);

  return {
    ...rest,
    oscillators: panOscillators(sound.oscillators ?? [], sound.synthSpace),
    modulation,
    ...getTypeNoiseColor(type, cutoff),
    noiseSnap: getTypeNoiseSnap(type),
    ringModRatio: ringRateToRatio(Number(sound.ringModRate ?? 48)),
    version: 3,
  };
}
