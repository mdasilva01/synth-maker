// Drum recipes for Randomize: each percussive type built the way classic
// drum machines build it, out of the synth's own parts, so the result is an
// ordinary patch you can keep editing. Every number is rolled in a range
// around the recipe, so no two rolls are the same drum.
//
// Pitches assume you play around C4: the kick sits two octaves down
// (about 50-65 Hz), snare and tom bodies one octave down.

import { pick } from "./helpers.js";
import { modalMaterials, modalShapes } from "./modal.js";
import { createEnvelope, freeLfoRange, motionLfo } from "./modulation.js";
import { logRoll, roll, round } from "./randomizer/rollKit.js";

// A curve falling from 1 to 0, fast at first like a struck skin (roughly
// exponential).
const fall = { curve: "line", points: [{ x: 0, y: 1 }, { x: 0.08, y: 0.55 }, { x: 0.22, y: 0.25 }, { x: 0.5, y: 0.07 }, { x: 1, y: 0 }] };

// A pitch drop: that curve routed to Pitch by `semitones`.
export function pitchDrop(semitones, seconds) {
  return { semitones: round(semitones, 1), seconds: round(seconds, 3), shape: fall };
}

// A drum's modulation: its pitch drop; its body fade (the same curve turning
// the first oscillator down over `bodyFade` seconds, so the body dies before
// the rattle does); an FX sweep; and, from Randomize, the Motion's LFO.
export function drumModulation(recipe) {
  const modulators = [];
  const routes = [];
  if (recipe.pitch) {
    modulators.push(createEnvelope("env1", { polarity: "unipolar", style: "curve", shape: recipe.pitch.shape, length: recipe.pitch.seconds }));
    routes.push({ source: "env1", target: "pitch", amount: recipe.pitch.semitones });
  }
  if (recipe.bodyFade) {
    modulators.push(createEnvelope("env2", { polarity: "unipolar", style: "curve", shape: fall, length: recipe.bodyFade }));
    routes.push({ source: "env2", target: "osc1.level", amount: 100 });
  }
  // An FX sweep (lib/fxPatches): one envelope over the note's length,
  // routed to several targets at once.
  if (recipe.sweep) {
    modulators.push(createEnvelope("env3", { polarity: "unipolar", style: "curve", shape: recipe.sweep.shape, sync: true, division: recipe.sweep.division }));
    recipe.sweep.routes.forEach(({ target, amount }) => routes.push({ source: "env3", target, amount }));
  }
  if (recipe.lfo) {
    const { target, rate, depth, free, shape, division } = recipe.lfo;
    const { modulator, route } = motionLfo({ target, rate, depth, shape, division });
    modulators.push(free ? { ...modulator, rate: Math.min(Math.max(rate, freeLfoRange[0]), freeLfoRange[1]), free: true, retrigger: true } : modulator);
    routes.push(route);
  }
  return { modulators, routes };
}

// An oscillator layer: a plain sine unless the recipe says otherwise.
export const layer = (changes) => ({ type: "sine", octave: 0, semi: 0, detune: 0, gain: 0.5, pan: 0, unison: 1, mod: "none", fmIndex: 2, syncRatio: 2, modRatio: 1, ...changes });
// For recipes without noise.
export const noNoise = { enabled: false, level: 0, filterType: "bandpass", color: 2500, resonance: 0.8, snap: "off", decay: 0 };

// The patch for one percussive type, or null for other types. `mode` is
// the Quality (clean, balanced, industrial) and nudges grit.
export function drumRecipe(type, mode = "balanced") {
  const recipe = buildRecipe(type, mode);
  return recipe && { reverbDecay: roll(0.4, 1.2, 2), ...recipe };
}

function buildRecipe(type, mode) {
  const grit = mode === "industrial" ? 1 : mode === "clean" ? 0 : 0.5;

  if (type === "kick") {
    // Variants: the seed picks what kind of kick, then rolls within it.
    const variant = pick(["punchy", "punchy", "808", "clicky", "distorted", "sub"]);
    const click = (level, decay) => ({ enabled: true, level, filterType: "highpass", color: logRoll(2500, 7000), resonance: 0.7, snap: "off", decay });
    if (variant === "808") {
      const decay = roll(0.8, 1.8);
      return {
        variant: "808 boom",
        oscillators: [layer({ type: "sine", octave: -2, detune: roll(-40, 10, 0), gain: 0.66 })],
        envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.5) },
        pitch: pitchDrop(roll(10, 16, 0), roll(0.06, 0.14)),
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(1200, 3500), resonance: 0.7 },
        noise: click(roll(0.02, 0.06), roll(0.003, 0.008)),
        drive: { enabled: true, amount: roll(0.1, 0.3 + grit * 0.3, 2), type: "softClip" },
        tone: logRoll(3000, 8000),
        reverb: 0,
      };
    }
    if (variant === "clicky") {
      const decay = roll(0.15, 0.3);
      return {
        variant: "clicky",
        oscillators: [layer({ type: "sine", octave: -2, detune: roll(-20, 30, 0), gain: 0.58 }), layer({ type: "triangle", octave: 0, gain: roll(0.05, 0.1, 2) })],
        envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.5) },
        pitch: pitchDrop(roll(20, 24, 0), roll(0.02, 0.05)),
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(6000, 12000), resonance: 0.7 },
        noise: click(roll(0.14, 0.24), roll(0.006, 0.015)),
        drive: { enabled: true, amount: roll(0.1, 0.25 + grit * 0.3, 2), type: pick(["softClip", "hardClip"]) },
        tone: logRoll(9000, 16000),
        reverb: 0,
      };
    }
    if (variant === "distorted") {
      const decay = roll(0.3, 0.7);
      return {
        variant: "distorted",
        oscillators: [layer({ type: "sine", octave: -2, detune: roll(-30, 10, 0), gain: 0.6 }), layer({ type: "triangle", octave: -1, gain: roll(0.1, 0.2, 2) })],
        envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.5) },
        pitch: pitchDrop(roll(14, 22, 0), roll(0.04, 0.1)),
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(2500, 7000), resonance: roll(0.7, 2, 1) },
        noise: click(roll(0.06, 0.14), roll(0.004, 0.01)),
        drive: { enabled: true, amount: roll(0.5, 0.75 + grit * 0.2, 2), type: pick(["hardClip", "fuzz", "asymmetric"]) },
        tone: logRoll(4000, 10000),
        reverb: 0,
      };
    }
    if (variant === "sub") {
      const decay = roll(0.5, 1.2);
      return {
        variant: "sub",
        oscillators: [layer({ type: "sine", octave: -2, detune: roll(-60, 0, 0), gain: 0.68 })],
        envelope: { attack: 0.002, decay, sustain: 0, release: round(decay * 0.5) },
        pitch: pitchDrop(roll(4, 9, 0), roll(0.04, 0.1)),
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(600, 1500), resonance: 0.7 },
        noise: noNoise,
        drive: { enabled: true, amount: roll(0.04, 0.15 + grit * 0.2, 2), type: "softClip" },
        tone: logRoll(1500, 4000),
        reverb: 0,
      };
    }
    // Punchy: the classic short kick, now and then with a long 808 tail.
    const decay = Math.random() < 0.25 ? roll(0.8, 1.6) : roll(0.22, 0.65);
    return {
      variant: "punchy",
      oscillators: [layer({ type: "sine", octave: -2, detune: roll(-40, 10, 0), gain: 0.62 }), ...(Math.random() < 0.35 ? [layer({ type: "triangle", octave: -1, gain: roll(0.06, 0.15, 2) })] : [])],
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.5) },
      // Up to 24 semitones, the most a pitch route can move.
      pitch: pitchDrop(roll(14, 24, 0), roll(0.05, 0.14)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(2500, 9000), resonance: 0.7 },
      // The beater click: a few milliseconds of bright noise.
      noise: click(roll(0.04, 0.14), roll(0.004, 0.012)),
      drive: { enabled: true, amount: roll(0.05, 0.2 + grit * 0.3, 2), type: pick(["softClip", "softClip", "asymmetric"]) },
      tone: logRoll(3000, 12000),
      reverb: 0,
    };
  }

  if (type === "snare") {
    const rattle = roll(0.12, 0.28);
    return {
      // Snares are frozen as they were before variants (their sound is
      // kept): no variants, and the newer Character and Quality
      // shaping leaves them alone (see shapeDrum).
      frozen: true,
      variant: "classic",
      // The body: a sine thump an octave down that dies well before the
      // rattle, with a struck skin drum head for its out-of-tune overtones
      // (a head's modes sit at about 1, 1.59, 2.14 and 2.3 times the
      // lowest, which no pair of oscillators can tune).
      oscillators: [layer({ type: "sine", octave: -1, detune: roll(-20, 20, 0), gain: roll(0.4, 0.55, 2) })],
      bodyFade: roll(0.06, 0.14),
      object: { shape: "membrane", material: "skin", strikeU: 0.45, strikeV: 0, hardness: roll(0.7, 0.9, 2), decay: roll(0.3, 0.6, 2), level: roll(0.2, 0.35, 2), stretch: 0 },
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
    const variant = pick(["classic", "tight", "room", "snappy"]);
    const tail = variant === "tight" ? roll(0.08, 0.15) : variant === "room" ? roll(0.3, 0.5) : roll(0.16, 0.34);
    const color = variant === "tight" ? logRoll(1800, 3000) : variant === "snappy" ? logRoll(1500, 2600) : logRoll(1000, 1900);
    return {
      variant: { classic: "classic", tight: "tight", room: "big room", snappy: "snappy" }[variant],
      oscillators: variant === "snappy" ? [layer({ type: "triangle", octave: 0, gain: roll(0.08, 0.16, 2) })] : [],
      ...(variant === "snappy" ? { bodyFade: roll(0.02, 0.05) } : {}),
      envelope: { attack: 0.001, decay: tail, sustain: 0, release: round(tail * 0.6) },
      pitch: null,
      filter: { enabled: true, type: "highpass", cutoff: variant === "snappy" ? logRoll(700, 1200) : logRoll(300, 700), resonance: 0.7 },
      noise: { enabled: true, level: roll(0.22, 0.3), filterType: "bandpass", color, resonance: roll(1.1, 2.4, 2), snap: "clap", decay: round(tail * 0.8) },
      drive: { enabled: grit > 0 || variant === "snappy", amount: roll(variant === "snappy" ? 0.1 : 0, 0.1 + grit * 0.15, 2), type: "softClip" },
      tone: logRoll(8000, 15000),
      // Kept low: a clap's hiss is mostly its room.
      reverb: variant === "room" ? roll(0.1, 0.2, 2) : variant === "tight" ? roll(0, 0.05, 2) : roll(0.04, 0.14, 2),
    };
  }

  if (type === "cymbal") {
    const variant = pick(["crash", "crash", "ride", "china", "splash"]);
    const decay = variant === "ride" ? roll(1.5, 2.8) : variant === "splash" ? roll(0.45, 0.9) : roll(0.9, 2.2);
    const plate = { shape: "plate", strike: [0.37, 0.31] };
    const object =
      variant === "ride"
        ? { shape: "bell", material: "metal", strikeU: 0, strikeV: 0.92, hardness: roll(0.75, 0.95, 2), decay: round(decay / 2.4, 2), level: roll(0.35, 0.55, 2), stretch: 0 }
        : { shape: plate.shape, material: "metal", strikeU: plate.strike[0], strikeV: plate.strike[1], hardness: roll(0.6, 0.85, 2), decay: round(decay / 2.4, 2), level: roll(0.3, 0.5, 2), stretch: 0 };
    return {
      // A cymbal is many metal partials at once plus a wash of noise. A
      // struck metal plate (a bell for a ride's ping) gives the dense
      // cluster; ring-modulated squares add clang; the noise is the wash.
      variant,
      oscillators: [layer({ type: "square", octave: 1, gain: 0.18, mod: "fm", fmIndex: roll(1.5, 4, 1), modRatio: pick([1.5, 3]) }), layer({ type: "square", octave: 2, detune: roll(20, 45, 0), gain: 0.12 })],
      // Always metal, whatever the Character (a wood cymbal isn't one).
      objectMaterialFixed: true,
      object,
      envelope: { attack: 0.002, decay, sustain: 0, release: round(decay * 0.6) },
      pitch: null,
      filter: {
        enabled: true,
        type: "bandpass",
        cutoff: variant === "ride" ? logRoll(6000, 9000) : variant === "china" ? logRoll(3000, 4500) : logRoll(4000, 6500),
        resonance: roll(0.45, 0.65, 2),
        max: 10000,
      },
      filter2: { type: "highpass", cutoff: logRoll(900, 1800), resonance: 0.7 },
      noise: { enabled: true, level: variant === "ride" ? roll(0.04, 0.08) : roll(0.08, 0.14), filterType: "bandpass", color: logRoll(5000, 8000), resonance: 0.5, snap: "off", decay: round(decay * 0.8) },
      ring: { mix: variant === "china" ? roll(0.5, 0.8, 2) : roll(0.25, 0.5, 2), ratio: 1.41 },
      drive: { enabled: variant === "china", amount: variant === "china" ? roll(0.15, 0.35, 2) : 0, type: "asymmetric" },
      tone: logRoll(11000, 15000),
      reverb: roll(0.12, 0.3, 2),
    };
  }

  if (type === "hat") {
    const variant = pick(["closed", "closed", "open", "noisy", "tick"]);
    // Closed hats and ticks at 30-50 ms came out short and quiet.
    const decay = variant === "open" ? roll(0.25, 0.6) : variant === "tick" ? roll(0.035, 0.06) : roll(0.05, 0.11);
    const noisy = variant === "noisy";
    return {
      // Square waves ring-modulated at an inharmonic ratio: the clangorous,
      // metallic partials of an 808 hat, not plain hiss (the noisy variant
      // turns that round: mostly hiss, a little clang).
      variant,
      oscillators: [
        layer({ type: "square", octave: 2, gain: noisy ? 0.12 : 0.3, mod: "fm", fmIndex: roll(2, 6, 1), modRatio: pick([1.5, 3]) }),
        layer({ type: "square", octave: 2, detune: roll(20, 45, 0), gain: noisy ? 0.08 : 0.22 }),
      ],
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.6) },
      pitch: null,
      // The 808's path: a wide bandpass keeps the band where the clang lives
      // (and trims the fizz above it), then a gentle highpass clears the
      // squares' own pitches below.
      filter: { enabled: true, type: "bandpass", cutoff: variant === "tick" ? logRoll(9000, 10000) : logRoll(7000, 10000), resonance: roll(0.7, 1.2, 1), max: 10000 },
      filter2: { type: "highpass", cutoff: logRoll(4500, 6000), resonance: 0.7 },
      noise: { enabled: true, level: noisy ? roll(0.14, 0.24) : roll(0.03, 0.08), filterType: noisy ? "highpass" : "bandpass", color: logRoll(7000, 10000), resonance: 0.7, snap: "off", decay: noisy ? round(decay * 0.9) : 0 },
      ring: { mix: noisy ? roll(0.2, 0.4, 2) : roll(0.5, 0.85, 2), ratio: 1.41 },
      drive: { enabled: false, amount: 0, type: "softClip" },
      tone: logRoll(11000, 14000),
      reverb: variant === "open" ? roll(0.04, 0.12, 2) : roll(0, 0.06, 2),
    };
  }

  if (type === "tom") {
    const variant = pick(["rack", "rack", "floor", "electronic", "skin"]);
    const decay = variant === "floor" ? roll(0.45, 0.9) : variant === "electronic" ? roll(0.2, 0.45) : roll(0.25, 0.6);
    const octave = variant === "floor" ? -2 : variant === "electronic" ? 0 : -1;
    return {
      variant: { rack: "rack", floor: "floor", electronic: "electronic", skin: "real skin" }[variant],
      oscillators: [
        layer({ type: "sine", octave, detune: roll(-50, 50, 0), gain: 0.55 }),
        ...(variant === "electronic" ? [layer({ type: "square", octave, gain: roll(0.04, 0.08, 2) })] : [layer({ type: "triangle", octave: octave + 1, gain: roll(0.05, 0.12, 2) })]),
      ],
      ...(variant === "skin"
        ? { object: { shape: "membrane", material: "skin", strikeU: 0.45, strikeV: 0, hardness: roll(0.55, 0.85, 2), decay: roll(0.4, 0.8, 2), level: roll(0.3, 0.5, 2), stretch: 0 } }
        : {}),
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.5) },
      pitch: variant === "electronic" ? pitchDrop(roll(12, 20, 0), roll(0.1, 0.25)) : pitchDrop(roll(5, 12, 0), roll(0.08, 0.2)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(1500, 5000), resonance: 0.7 },
      noise: { enabled: true, level: roll(0.03, 0.08), filterType: "bandpass", color: logRoll(1500, 4000), resonance: 0.8, snap: "off", decay: roll(0.01, 0.03) },
      drive: { enabled: true, amount: roll(0.02, 0.1 + grit * 0.2, 2), type: "softClip" },
      tone: logRoll(5000, 12000),
      reverb: roll(0.05, 0.2, 2),
    };
  }

  if (type === "rim") {
    const variant = pick(["rimshot", "rimshot", "stick", "woodblock"]);
    if (variant === "woodblock") {
      const decay = roll(0.08, 0.2);
      return {
        variant: "woodblock",
        oscillators: [layer({ type: "sine", octave: 1, gain: roll(0.08, 0.15, 2) })],
        object: { shape: "bar", material: "wood", strikeU: 0.4, strikeV: 0.5, hardness: roll(0.75, 0.95, 2), decay: roll(0.15, 0.4, 2), level: roll(0.55, 0.8, 2), stretch: 0 },
        envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.6) },
        pitch: pitchDrop(roll(1, 3, 0), 0.02),
        filter: { enabled: true, type: "bandpass", cutoff: logRoll(1000, 2500), resonance: roll(0.8, 1.6, 1) },
        noise: noNoise,
        drive: { enabled: grit > 0, amount: roll(0, 0.1 + grit * 0.15, 2), type: "softClip" },
        tone: 20000,
        reverb: roll(0, 0.12, 2),
      };
    }
    const stick = variant === "stick";
    // Longer than they were (12-30 ms for a stick): rims were the Type you
    // most often tagged Short.
    const decay = stick ? roll(0.03, 0.055) : roll(0.04, 0.08);
    return {
      variant,
      oscillators: [layer({ type: "triangle", octave: stick ? 2 : 1, detune: roll(-40, 40, 0), gain: 0.45 }), layer({ type: "sine", octave: 2, detune: roll(-50, 50, 0), gain: 0.2 })],
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.6) },
      pitch: pitchDrop(roll(2, 5, 0), 0.02),
      filter: { enabled: true, type: "bandpass", cutoff: stick ? logRoll(2500, 4000) : logRoll(900, 2200), resonance: roll(1, 3, 1) },
      noise: { enabled: true, level: stick ? roll(0.1, 0.18) : roll(0.06, 0.14), filterType: "bandpass", color: logRoll(2500, 5000), resonance: 1.2, snap: "off", decay: roll(0.003, 0.008) },
      drive: { enabled: true, amount: roll(0.05, 0.2 + grit * 0.2, 2), type: "softClip" },
      tone: 20000,
      reverb: roll(0, 0.12, 2),
    };
  }

  if (type === "perc") {
    // (A shaker was here: on its own it was only hiss.)
    const variant = pick(["object", "object", "cowbell", "conga", "bongo"]);
    if (variant === "cowbell") {
      const decay = roll(0.2, 0.5);
      // Two squares a fifth apart through a bandpass: the 808 cowbell.
      return {
        variant: "cowbell",
        oscillators: [layer({ type: "square", octave: 0, gain: roll(0.22, 0.3, 2) }), layer({ type: "square", octave: 0, semi: 7, detune: roll(-15, 15, 0), gain: roll(0.16, 0.24, 2) })],
        envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.6) },
        pitch: null,
        filter: { enabled: true, type: "bandpass", cutoff: logRoll(900, 1600), resonance: roll(1, 2.2, 1) },
        noise: noNoise,
        drive: { enabled: true, amount: roll(0.05, 0.15 + grit * 0.2, 2), type: "softClip" },
        tone: logRoll(6000, 12000),
        reverb: roll(0.05, 0.15, 2),
      };
    }
    if (variant === "conga" || variant === "bongo") {
      // A bongo is a smaller, higher, shorter conga.
      const bongo = variant === "bongo";
      const decay = bongo ? roll(0.1, 0.25) : roll(0.15, 0.4);
      return {
        variant,
        oscillators: [layer({ type: "sine", octave: bongo ? 1 : 0, gain: roll(0.2, 0.32, 2) })],
        object: { shape: "membrane", material: "skin", strikeU: roll(0.2, 0.6, 2), strikeV: 0, hardness: roll(0.6, 0.9, 2), decay: roll(0.3, 0.7, 2), level: roll(0.45, 0.7, 2), stretch: 0 },
        envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.6) },
        pitch: pitchDrop(roll(3, 8, 0), roll(0.03, 0.08)),
        filter: { enabled: false, type: "lowpass", cutoff: 20000, resonance: 0.7 },
        noise: { enabled: true, level: roll(0.02, 0.05), filterType: "bandpass", color: logRoll(2000, 4000), resonance: 0.8, snap: "off", decay: roll(0.005, 0.015) },
        drive: { enabled: grit > 0, amount: roll(0, 0.1 + grit * 0.15, 2), type: "softClip" },
        tone: logRoll(5000, 12000),
        reverb: roll(0.05, 0.2, 2),
      };
    }
    if (variant === "shaker") {
      const decay = roll(0.07, 0.16);
      return {
        variant: "shaker",
        oscillators: [],
        envelope: { attack: roll(0.008, 0.025, 3), decay, sustain: 0, release: round(decay * 0.5) },
        pitch: null,
        filter: { enabled: true, type: "highpass", cutoff: logRoll(3500, 7000), resonance: 0.7 },
        noise: { enabled: true, level: roll(0.16, 0.26), filterType: "bandpass", color: logRoll(6000, 10000), resonance: roll(0.6, 1.2, 1), snap: "off", decay: round(decay * 0.9) },
        drive: { enabled: false, amount: 0, type: "softClip" },
        tone: logRoll(10000, 16000),
        reverb: roll(0.02, 0.12, 2),
      };
    }
    const decay = roll(0.12, 0.45);
    const shape = pick(modalShapes);
    return {
      // A struck object carries the tone; a short sine underneath for body.
      variant: "struck object",
      oscillators: [layer({ type: "sine", octave: 0, gain: roll(0.12, 0.25, 2) })],
      envelope: { attack: 0.001, decay, sustain: 0, release: round(decay * 0.6) },
      pitch: pitchDrop(roll(2, 7, 0), roll(0.02, 0.06)),
      filter: { enabled: false, type: "lowpass", cutoff: 20000, resonance: 0.7 },
      noise: noNoise,
      object: {
        shape: shape.id,
        material: pick(modalMaterials).id,
        strikeU: shape.strike[0],
        strikeV: shape.strike[1],
        hardness: roll(0.6, 0.95, 2),
        decay: roll(0.3, 0.9, 2),
        level: roll(0.5, 0.8, 2),
      },
      drive: { enabled: grit > 0, amount: roll(0, 0.15 + grit * 0.2, 2), type: "softClip" },
      tone: logRoll(6000, 20000),
      reverb: roll(0.05, 0.2, 2),
    };
  }

  return null;
}
