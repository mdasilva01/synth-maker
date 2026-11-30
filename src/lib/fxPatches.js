// FX recipes for Randomize: the transitions and hits of an arrangement
// (risers, downlifters, impacts, zaps, drones), built like the drum recipes
// (lib/drumPatches) out of the synth's own parts, and shaded the same way
// by Character, Motion and Space. Each sets a note Length (a minimum), so
// one tap gives the whole sweep; `sweep` is one envelope, synced to that length,
// routed to several targets at once.

import { layer, pitchDrop } from "./drumPatches.js";

const rand = (min, max) => min + Math.random() * (max - min);
const round = (value, digits = 3) => Number(value.toFixed(digits));
const roll = (min, max, digits = 3) => round(rand(min, max), digits);
const logRoll = (min, max, digits = 0) => round(min * (max / min) ** Math.random(), digits);
const pick = (items) => items[Math.floor(Math.random() * items.length)];

// Sweep curves, 0 to 1 over the note.
// Rise: slow at first, steepest at the end, like a riser building.
const rise = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.4, y: 0.12 }, { x: 0.7, y: 0.38 }, { x: 0.9, y: 0.72 }, { x: 1, y: 1 }] };
// Drop: fast at first, settling, like a sound falling away.
const drop = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.1, y: 0.4 }, { x: 0.3, y: 0.7 }, { x: 0.6, y: 0.9 }, { x: 1, y: 1 }] };
// Swell: an even fade in, for drones.
const swell = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }] };

export const fxKinds = ["riser", "downlifter", "impact", "zap", "drone"];

// The recipe for an FX sound, or null for other types. `mode` is the
// Quality (clean, balanced, industrial) and nudges grit.
export function fxRecipe(type, mode = "balanced") {
  if (type !== "fx") return null;
  const grit = mode === "industrial" ? 1 : mode === "clean" ? 0 : 0.5;
  const kind = pick(fxKinds);
  return { kind, ...build(kind, grit) };
}

function build(kind, grit) {
  if (kind === "riser") {
    const length = pick(["1/1", "2/1", "4/1"]);
    return {
      // Detuned saws and a band of noise, opening, rising and swelling up
      // over the whole length.
      noteLength: length,
      oscillators: [
        layer({ type: "saw", octave: 0, gain: roll(0.18, 0.26, 2), unison: Math.round(rand(3, 6)), unisonSpread: Math.round(rand(20, 45)) }),
        layer({ type: "square", octave: 1, gain: roll(0.06, 0.12, 2) }),
      ],
      envelope: { attack: 0.005, decay: 4, sustain: 1, release: roll(0.2, 0.6, 2) },
      pitch: null,
      sweep: {
        shape: rise,
        division: length,
        routes: [
          { target: "filter", amount: roll(3.5, 4.5, 2) },
          { target: "noiseColor", amount: roll(3, 4, 2) },
          { target: "pitch", amount: Math.round(rand(7, 24)) },
          { target: "amp", amount: 100 },
        ],
      },
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(220, 480), resonance: roll(2, 5, 1) },
      noise: { enabled: true, level: roll(0.18, 0.3), filterType: "bandpass", color: logRoll(400, 800), resonance: roll(1.5, 3, 1), snap: "off", decay: 0 },
      drive: { enabled: true, amount: roll(0.08, 0.2 + grit * 0.2, 2), type: "softClip" },
      tone: 20000,
      reverb: roll(0.2, 0.35, 2),
      reverbDecayFloor: 1.2,
    };
  }

  if (kind === "downlifter") {
    const length = pick(["1/2", "1/1", "2/1"]);
    return {
      // Bright noise and a saw falling in pitch and closing down, fading
      // out (the amp envelope's long decay) as it goes.
      noteLength: length,
      oscillators: [layer({ type: "saw", octave: 1, gain: roll(0.12, 0.2, 2), unison: Math.round(rand(2, 4)), unisonSpread: Math.round(rand(15, 35)) })],
      envelope: { attack: 0.002, decay: roll(1.5, 3.5, 2), sustain: 0, release: roll(0.3, 0.8, 2) },
      pitch: null,
      sweep: {
        shape: drop,
        division: length,
        routes: [
          { target: "filter", amount: -roll(3, 4, 2) },
          { target: "noiseColor", amount: -roll(2.5, 3.5, 2) },
          { target: "pitch", amount: -Math.round(rand(12, 24)) },
        ],
      },
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(6000, 10000), resonance: roll(1, 3, 1) },
      noise: { enabled: true, level: roll(0.2, 0.3), filterType: "bandpass", color: logRoll(4000, 7000), resonance: roll(1.2, 2, 1), snap: "off", decay: 0 },
      drive: { enabled: true, amount: roll(0.05, 0.15 + grit * 0.2, 2), type: "softClip" },
      tone: 20000,
      reverb: roll(0.25, 0.4, 2),
      reverbDecayFloor: 1.5,
    };
  }

  if (kind === "impact") {
    return {
      // A pitched-down boom: a sine dropping two octaves into the note, a
      // burst of noise, drive, and a long room; now and then a struck metal
      // plate rings in it like a gong.
      noteLength: "1/1",
      oscillators: [layer({ type: "sine", octave: -2, gain: 0.6 }), layer({ type: "triangle", octave: -1, gain: roll(0.08, 0.16, 2) })],
      envelope: { attack: 0.001, decay: roll(1.5, 3.5, 2), sustain: 0, release: 1 },
      pitch: pitchDrop(roll(18, 24, 0), roll(0.25, 0.6)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(3000, 8000), resonance: 0.7 },
      noise: { enabled: true, level: roll(0.15, 0.25), filterType: "lowpass", color: logRoll(1500, 4000), resonance: 0.7, snap: "off", decay: roll(0.15, 0.4) },
      object:
        Math.random() < 0.3
          ? { shape: "plate", material: "metal", strikeU: 0.37, strikeV: 0.31, hardness: roll(0.5, 0.8, 2), decay: roll(0.6, 1.2, 2), level: roll(0.15, 0.3, 2), stretch: 0 }
          : null,
      drive: { enabled: true, amount: roll(0.2, 0.35 + grit * 0.2, 2), type: pick(["softClip", "asymmetric"]) },
      tone: logRoll(8000, 14000),
      reverb: roll(0.35, 0.5, 2),
      reverbDecayFloor: 2.5,
    };
  }

  if (kind === "zap") {
    // Down (a laser) or up (a blip shooting into the note).
    const direction = Math.random() < 0.7 ? 1 : -1;
    return {
      noteLength: "1/8",
      oscillators: [layer({ type: pick(["square", "saw"]), octave: 1, gain: roll(0.25, 0.35, 2) })],
      envelope: { attack: 0.001, decay: roll(0.12, 0.4), sustain: 0, release: 0.1 },
      pitch: pitchDrop(direction * roll(18, 24, 0), roll(0.05, 0.25)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(2000, 6000), resonance: roll(4, 8, 1) },
      noise: { enabled: false, level: 0, filterType: "bandpass", color: 2500, resonance: 0.8, snap: "off", decay: 0 },
      drive: { enabled: true, amount: roll(0.1, 0.25 + grit * 0.2, 2), type: "softClip" },
      tone: 20000,
      reverb: roll(0.08, 0.2, 2),
    };
  }

  // Drone: a wide low bed (saws an octave down and a fifth up, a little
  // noise) fading in and slowly opening over its bars; Motion moves it.
  const length = pick(["4/1", "8/1"]);
  return {
    noteLength: length,
    oscillators: [
      layer({ type: "saw", octave: -1, gain: roll(0.2, 0.28, 2), unison: Math.round(rand(4, 7)), unisonSpread: Math.round(rand(25, 50)) }),
      layer({ type: pick(["saw", "triangle"]), octave: 0, semi: 7, gain: roll(0.08, 0.15, 2), unison: Math.round(rand(2, 4)), unisonSpread: Math.round(rand(15, 35)) }),
    ],
    envelope: { attack: 0.5, decay: 4, sustain: 1, release: roll(1.5, 2, 2) },
    pitch: null,
    sweep: {
      shape: swell,
      division: length,
      routes: [
        { target: "amp", amount: 100 },
        { target: "filter", amount: roll(1.5, 2.5, 2) },
      ],
    },
    filter: { enabled: true, type: "lowpass", cutoff: logRoll(400, 1200), resonance: roll(1, 3, 1) },
    noise: { enabled: true, level: roll(0.02, 0.06), filterType: "lowpass", color: logRoll(800, 2000), resonance: 0.7, snap: "off", decay: 0 },
    drive: { enabled: grit > 0, amount: roll(0, 0.1 + grit * 0.15, 2), type: "softClip" },
    tone: logRoll(6000, 12000),
    reverb: roll(0.3, 0.45, 2),
    reverbDecayFloor: 2.5,
  };
}
