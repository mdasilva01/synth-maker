// Drum recipes for Randomize: each percussive type built the way classic
// drum machines build it, out of the synth's own parts, so the result is an
// ordinary patch you can keep editing. Every number is rolled in a range
// around the recipe, so no two rolls are the same drum.
//
// Pitches assume you play around C4: the kick sits two octaves down
// (about 50-65 Hz), snare and tom bodies one octave down.

import { createDefaultModal } from "./modal.js";
import { createEnvelope } from "./modulation.js";
import { soundVersion } from "./upgrade.js";

const rand = (min, max) => min + Math.random() * (max - min);
const round = (value, digits = 3) => Number(value.toFixed(digits));
const roll = (min, max, digits = 3) => round(rand(min, max), digits);
const logRoll = (min, max, digits = 0) => round(min * (max / min) ** Math.random(), digits);
const pick = (items) => items[Math.floor(Math.random() * items.length)];

// A pitch drop as a curve falling from 1 to 0, fast at first like a struck
// skin (roughly exponential), routed to Pitch by `semitones`.
export function pitchDrop(semitones, seconds) {
  return {
    semitones: round(semitones, 1),
    seconds: round(seconds, 3),
    shape: { curve: "line", points: [{ x: 0, y: 1 }, { x: 0.08, y: 0.55 }, { x: 0.22, y: 0.25 }, { x: 0.5, y: 0.07 }, { x: 1, y: 0 }] },
  };
}

const layer = (changes) => ({ type: "sine", octave: 0, detune: 0, gain: 0.5, pan: 0, unison: 1, mod: "none", modAmount: 2, modRatio: 1, ...changes });
const noNoise = { enabled: false, level: 0, filterType: "bandpass", color: 2500, resonance: 0.8, snap: "off", decay: 0 };

// The patch for one percussive type, or null for other types. `mode` is
// the Quality (clean, balanced, industrial) and nudges grit.
export function drumRecipe(type, mode = "balanced") {
  const recipe = buildRecipe(type, mode);
  return recipe && { reverbDecay: roll(0.4, 1.2, 2), ...recipe };
}

function buildRecipe(type, mode) {
  const grit = mode === "industrial" ? 1 : mode === "clean" ? 0 : 0.5;

  if (type === "kick") {
    const decay = roll(0.22, 0.65);
    return {
      oscillators: [layer({ type: "sine", octave: -2, detune: roll(-40, 10, 0), gain: 0.62 }), ...(Math.random() < 0.35 ? [layer({ type: "triangle", octave: -1, gain: roll(0.06, 0.15, 2) })] : [])],
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.5) },
      pitch: pitchDrop(roll(24, 40, 0), roll(0.05, 0.14)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(2500, 9000), resonance: 0.7 },
      // The beater click: a few milliseconds of bright noise.
      noise: { enabled: true, level: roll(0.04, 0.14), filterType: "highpass", color: logRoll(2500, 7000), resonance: 0.7, snap: "off", decay: roll(0.004, 0.012) },
      drive: { enabled: true, amount: roll(0.05, 0.2 + grit * 0.3, 2), type: pick(["softClip", "softClip", "asymmetric"]) },
      tone: logRoll(3000, 12000),
      reverb: 0,
    };
  }

  if (type === "snare") {
    const rattle = roll(0.12, 0.28);
    return {
      // Two body modes, the second about an octave and a bit up, as a drum
      // head rings.
      oscillators: [layer({ type: "triangle", octave: -1, detune: roll(10, 50, 0), gain: roll(0.32, 0.45, 2) }), layer({ type: "sine", octave: 0, detune: roll(-30, 30, 0), gain: roll(0.12, 0.22, 2) })],
      envelope: { attack: 0.001, decay: round(rattle * 1.15), sustain: 0, release: round(rattle * 0.5) },
      pitch: pitchDrop(roll(7, 14, 0), roll(0.02, 0.05)),
      filter: { enabled: true, type: "highpass", cutoff: logRoll(90, 220), resonance: 0.7 },
      noise: { enabled: true, level: roll(0.16, 0.28), filterType: pick(["highpass", "bandpass"]), color: logRoll(1800, 5500), resonance: roll(0.6, 1.2, 2), snap: "snare", decay: rattle },
      drive: { enabled: true, amount: roll(0.02, 0.12 + grit * 0.2, 2), type: "softClip" },
      tone: logRoll(7000, 15000),
      reverb: roll(0.04, 0.16, 2),
    };
  }

  if (type === "clap") {
    const tail = roll(0.16, 0.34);
    return {
      oscillators: [],
      envelope: { attack: 0.001, decay: tail, sustain: 0, release: round(tail * 0.6) },
      pitch: null,
      filter: { enabled: true, type: "highpass", cutoff: logRoll(300, 700), resonance: 0.7 },
      noise: { enabled: true, level: roll(0.22, 0.3), filterType: "bandpass", color: logRoll(1000, 1900), resonance: roll(1.1, 2.4, 2), snap: "clap", decay: round(tail * 0.8) },
      drive: { enabled: grit > 0, amount: roll(0, 0.1 + grit * 0.15, 2), type: "softClip" },
      tone: logRoll(8000, 15000),
      reverb: roll(0.1, 0.25, 2),
    };
  }

  if (type === "hat" || type === "cymbal") {
    const open = type === "cymbal";
    const decay = open ? roll(0.7, 2.2) : roll(0.03, 0.09);
    return {
      // Square waves ring-modulated at an inharmonic ratio: the clangorous,
      // metallic partials of an 808 hat, not plain hiss.
      oscillators: [layer({ type: "square", octave: 2, gain: 0.3, mod: "fm", modAmount: roll(2, 6, 1), modRatio: pick([1.5, 3]) }), layer({ type: "square", octave: 2, detune: roll(20, 45, 0), gain: 0.22 })],
      envelope: { attack: open ? 0.002 : 0.001, decay, sustain: 0, release: round(decay * 0.6) },
      pitch: null,
      filter: { enabled: true, type: "highpass", cutoff: logRoll(open ? 4500 : 6500, open ? 8000 : 10000), resonance: roll(0.7, 1.4, 1) },
      noise: { enabled: true, level: roll(0.05, 0.12), filterType: "highpass", color: logRoll(7000, 11000), resonance: 0.8, snap: "off", decay: 0 },
      ring: { mix: roll(0.5, 0.85, 2), ratio: 1.41 },
      drive: { enabled: false, amount: 0, type: "softClip" },
      tone: 16000,
      reverb: open ? roll(0.12, 0.3, 2) : roll(0, 0.06, 2),
    };
  }

  if (type === "tom") {
    const decay = roll(0.25, 0.6);
    return {
      oscillators: [layer({ type: "sine", octave: -1, detune: roll(-50, 50, 0), gain: 0.55 }), layer({ type: "triangle", octave: 0, gain: roll(0.05, 0.12, 2) })],
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.5) },
      pitch: pitchDrop(roll(5, 12, 0), roll(0.08, 0.2)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(1500, 5000), resonance: 0.7 },
      noise: { enabled: true, level: roll(0.03, 0.08), filterType: "bandpass", color: logRoll(1500, 4000), resonance: 0.8, snap: "off", decay: roll(0.01, 0.03) },
      drive: { enabled: true, amount: roll(0.02, 0.1 + grit * 0.2, 2), type: "softClip" },
      tone: logRoll(5000, 12000),
      reverb: roll(0.05, 0.2, 2),
    };
  }

  if (type === "rim") {
    const decay = roll(0.025, 0.06);
    return {
      oscillators: [layer({ type: "triangle", octave: 1, detune: roll(-40, 40, 0), gain: 0.45 }), layer({ type: "sine", octave: 2, detune: roll(-50, 50, 0), gain: 0.2 })],
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.6) },
      pitch: pitchDrop(roll(2, 5, 0), 0.02),
      filter: { enabled: true, type: "bandpass", cutoff: logRoll(900, 2200), resonance: roll(1, 3, 1) },
      noise: { enabled: true, level: roll(0.06, 0.14), filterType: "bandpass", color: logRoll(2500, 5000), resonance: 1.2, snap: "off", decay: roll(0.003, 0.008) },
      drive: { enabled: true, amount: roll(0.05, 0.2 + grit * 0.2, 2), type: "softClip" },
      tone: 16000,
      reverb: roll(0, 0.12, 2),
    };
  }

  if (type === "perc") {
    const decay = roll(0.12, 0.45);
    return {
      // A struck object carries the tone; a short sine underneath for body.
      oscillators: [layer({ type: "sine", octave: 0, gain: roll(0.12, 0.25, 2) })],
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.6) },
      pitch: pitchDrop(roll(2, 7, 0), roll(0.02, 0.06)),
      filter: { enabled: false, type: "lowpass", cutoff: 12000, resonance: 0.7 },
      noise: noNoise,
      object: { hardness: roll(0.6, 0.95, 2), decay: roll(0.3, 0.9, 2), level: roll(0.5, 0.8, 2) },
      drive: { enabled: grit > 0, amount: roll(0, 0.15 + grit * 0.2, 2), type: "softClip" },
      tone: logRoll(6000, 16000),
      reverb: roll(0.05, 0.2, 2),
    };
  }

  return null;
}

// A whole sound (current format) from a recipe, for places that play drums
// without the synth's patch state, like Band. Fields the recipe doesn't name
// take neutral values.
export function recipeToSound(recipe, { tempo = 120 } = {}) {
  const oscillators = Array.from({ length: 8 }, (_, index) => {
    const base = { id: index + 1, enabled: false, added: false, type: "sine", octave: 0, detune: 0, gain: 0.3, pan: 0, phase: 0, unison: 1, unisonSpread: 20, skew: 0, mod: "none", modAmount: 2, modRatio: 1, table: "harmonics", tablePosition: 0 };
    return recipe.oscillators[index] ? { ...base, ...recipe.oscillators[index], enabled: true, added: true } : base;
  });
  const modulation = recipe.pitch
    ? { modulators: [createEnvelope("env1", { polarity: "unipolar", style: "curve", shape: recipe.pitch.shape, length: recipe.pitch.seconds })], routes: [{ source: "env1", target: "pitch", amount: recipe.pitch.semitones }] }
    : { modulators: [], routes: [] };
  return {
    version: soundVersion,
    oscillators,
    ...recipe.envelope,
    filterEnabled: recipe.filter.enabled,
    filterType: recipe.filter.type,
    filterCutoff: recipe.filter.cutoff,
    filterResonance: recipe.filter.resonance,
    filterDrive: 0,
    filterVowel: 0,
    filter2Enabled: false,
    filter2Type: "highpass",
    filter2Cutoff: 100,
    filter2Resonance: 0.7,
    filter2Routing: "serial",
    voiceMode: "poly",
    glideTime: 0,
    modal: { ...createDefaultModal(), ...(recipe.object ? { ...recipe.object, enabled: true } : { enabled: false }) },
    modulation,
    noiseEnabled: recipe.noise.enabled,
    noiseLevel: recipe.noise.level,
    noiseFilterType: recipe.noise.filterType,
    noiseColor: recipe.noise.color,
    noiseResonance: recipe.noise.resonance,
    noiseSnap: recipe.noise.snap,
    noiseDecay: recipe.noise.decay,
    driveEnabled: recipe.drive.enabled,
    drive: recipe.drive.amount,
    distortionType: recipe.drive.type,
    toneCutoff: recipe.tone,
    toneResonance: 0.7,
    bitcrushEnabled: false,
    bitcrushBits: 16,
    bitcrushAmount: 0,
    ringModEnabled: Boolean(recipe.ring),
    ringModRatio: recipe.ring?.ratio ?? 1,
    ringModMix: recipe.ring?.mix ?? 0,
    chorusEnabled: false,
    chorusMix: 0,
    chorusRate: 1,
    chorusDepthMs: 4,
    chorusSync: false,
    chorusDivision: "1/4",
    delayEnabled: false,
    delayMix: 0,
    delayTime: 0.25,
    delayFeedback: 0,
    delaySync: false,
    delayDivision: "1/8",
    reverbEnabled: recipe.reverb > 0,
    reverbMix: recipe.reverb,
    reverbDecay: recipe.reverbDecay,
    ottEnabled: false,
    ottDepth: 0.5,
    tempo,
    tempoEpoch: 0,
  };
}
