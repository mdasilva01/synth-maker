// FX recipes for Randomize: the transitions and beds of an arrangement
// (risers, downlifters, drones), built out of the synth's own parts and
// shaded by Character and Motion. Each sets a note Length (a minimum), so
// one tap gives the whole sweep; `sweep` is one envelope, synced to that
// length, routed to several targets at once.

import { pick } from "./helpers.js";
import { fxTypes } from "./patchDefaults.js";
import { layer, noNoise } from "./drumPatches.js";
import { logRoll, roll, uniform } from "./randomizer/rollKit.js";

// Sweep curves, 0 to 1 over the note.
// Rise: slow at first, steepest at the end, like a riser building.
const rise = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.4, y: 0.12 }, { x: 0.7, y: 0.38 }, { x: 0.9, y: 0.72 }, { x: 1, y: 1 }] };
// Drop: fast at first, settling, like a sound falling away.
const drop = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.1, y: 0.4 }, { x: 0.3, y: 0.7 }, { x: 0.6, y: 0.9 }, { x: 1, y: 1 }] };
// Swell: an even fade in, for drones.
const swell = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }] };

// Parts every recipe uses: a lowpass, a band of noise, unison voices and
// their spread (whole numbers), and a drive that's off.
const lowpass = (cutoff, resonance) => ({ enabled: true, type: "lowpass", cutoff, resonance });
const noiseOf = (level, filterType, color, resonance) => ({ enabled: true, level, filterType, color, resonance, snap: "off", decay: 0 });
const unison = (min, max, minSpread, maxSpread) => ({ unison: Math.round(uniform(min, max)), unisonSpread: Math.round(uniform(minSpread, maxSpread)) });
const noDrive = { enabled: false, amount: 0, type: "softClip" };

// The recipe for an FX Type (riser, downlifter, drone), or null for other
// types. `mode` is the Quality (clean, balanced, industrial) and nudges
// grit. Each kind has variants; the seed picks one, then rolls within it.
export function fxRecipe(kind, mode = "balanced") {
  if (!fxTypes.includes(kind)) return null;
  const grit = mode === "industrial" ? 1 : mode === "clean" ? 0 : 0.5;
  const driveOf = (min, max, type = "softClip") => ({ enabled: true, amount: roll(min, max + grit * 0.2, 2), type });

  if (kind === "riser") {
    const length = pick(["1/1", "2/1", "4/1"]);
    const variant = pick(["supersaw", "supersaw", "noise", "sine", "gritty"]);
    const sweep = (routes) => ({ shape: rise, division: length, routes: [...routes, { target: "amp", amount: 100 }] });
    const base = {
      noteLength: length,
      envelope: { attack: 0.005, decay: 4, sustain: 1, release: logRoll(0.2, 0.6, 2) },
      pitch: null,
      tone: 20000,
      reverb: roll(0.2, 0.35, 2),
      reverbDecayFloor: 1.2,
    };
    if (variant === "noise") {
      // A band of noise opening and climbing, over a sine and a triangle
      // climbing an octave with it (quieter, it came out as pure noise).
      return {
        ...base,
        variant: "noise wash",
        oscillators: [layer({ type: "sine", octave: 0, gain: roll(0.14, 0.2, 2) }), layer({ type: "triangle", octave: 1, gain: roll(0.04, 0.08, 2) })],
        sweep: sweep([{ target: "filter", amount: roll(3.5, 4.5, 2) }, { target: "noiseColor", amount: roll(3.5, 4.5, 2) }, { target: "pitch", amount: 12 }]),
        // The noise has its own band; the main filter is a lowpass, so the
        // tones under it keep their body.
        filter: lowpass(logRoll(300, 600), logRoll(0.7, 2, 1)),
        noise: noiseOf(roll(0.26, 0.3), "bandpass", logRoll(300, 600), logRoll(2, 4, 1)),
        drive: driveOf(0.02, 0.1),
        reverb: roll(0.3, 0.45, 2),
      };
    }
    if (variant === "sine") {
      // A pure tone sweeping up two octaves, a little FM brightening it.
      return {
        ...base,
        variant: "sine sweep",
        oscillators: [layer({ type: "sine", octave: 0, gain: roll(0.24, 0.32, 2), mod: Math.random() < 0.5 ? "fm" : "none", fmIndex: roll(0.5, 2, 1), modRatio: pick([1, 2]) }), layer({ type: "triangle", octave: 1, gain: roll(0.04, 0.08, 2) })],
        sweep: sweep([{ target: "pitch", amount: 24 }, { target: "filter", amount: roll(2, 3, 2) }]),
        filter: lowpass(logRoll(1200, 3000), logRoll(0.7, 2, 1)),
        noise: noNoise,
        drive: driveOf(0.02, 0.12),
        reverb: roll(0.3, 0.45, 2),
      };
    }
    if (variant === "gritty") {
      // Squares through hard drive, opening and climbing.
      return {
        ...base,
        variant: "gritty",
        oscillators: [layer({ type: "square", octave: 0, gain: roll(0.16, 0.24, 2), ...unison(2, 4, 15, 35) }), layer({ type: "saw", octave: -1, gain: roll(0.08, 0.14, 2) })],
        sweep: sweep([{ target: "filter", amount: roll(3.5, 4.5, 2) }, { target: "pitch", amount: Math.round(uniform(12, 24)) }, { target: "noiseColor", amount: roll(2, 3, 2) }]),
        filter: lowpass(logRoll(220, 480), logRoll(3, 6, 1)),
        noise: noiseOf(roll(0.08, 0.16), "highpass", logRoll(1000, 2500), 0.8),
        drive: driveOf(0.4, 0.65, pick(["hardClip", "fuzz"])),
        reverb: roll(0.15, 0.3, 2),
      };
    }
    // Supersaw: detuned saws and a band of noise, opening, rising and
    // swelling up over the whole length.
    return {
      ...base,
      variant: "supersaw",
      oscillators: [
        layer({ type: "saw", octave: 0, gain: roll(0.18, 0.26, 2), ...unison(3, 6, 20, 45) }),
        layer({ type: "square", octave: 1, gain: roll(0.06, 0.12, 2) }),
      ],
      sweep: sweep([
        { target: "filter", amount: roll(3.5, 4.5, 2) },
        { target: "noiseColor", amount: roll(3, 4, 2) },
        { target: "pitch", amount: Math.round(uniform(7, 24)) },
      ]),
      filter: lowpass(logRoll(220, 480), logRoll(2, 5, 1)),
      noise: noiseOf(roll(0.18, 0.3), "bandpass", logRoll(400, 800), logRoll(1.5, 3, 1)),
      drive: driveOf(0.08, 0.2),
    };
  }

  if (kind === "downlifter") {
    const length = pick(["1/2", "1/1", "2/1"]);
    const variant = pick(["saw", "saw", "noise", "sub", "tape"]);
    const fall = (routes) => ({ shape: drop, division: length, routes });
    const base = {
      noteLength: length,
      envelope: { attack: 0.002, decay: logRoll(1.5, 3.5, 2), sustain: 0, release: logRoll(0.3, 0.8, 2) },
      pitch: null,
      tone: 20000,
      reverb: roll(0.25, 0.4, 2),
      reverbDecayFloor: 1.5,
    };
    if (variant === "noise") {
      // A wash of noise closing down over a sine falling an octave (with no
      // tone under it, it came out as pure noise).
      return {
        ...base,
        variant: "noise wash",
        oscillators: [layer({ type: "sine", octave: 0, gain: roll(0.16, 0.24, 2) }), layer({ type: "triangle", octave: 1, gain: roll(0.04, 0.08, 2) })],
        sweep: fall([{ target: "filter", amount: -roll(3.5, 4.5, 2) }, { target: "noiseColor", amount: -roll(3, 4, 2) }, { target: "pitch", amount: -12 }]),
        filter: lowpass(logRoll(8000, 12000), logRoll(1, 2.5, 1)),
        noise: noiseOf(roll(0.26, 0.3), "bandpass", logRoll(5000, 8000), logRoll(1, 2, 1)),
        drive: driveOf(0.02, 0.08),
        reverb: roll(0.35, 0.5, 2),
      };
    }
    if (variant === "sub") {
      // A low sine falling away: the bottom dropping out.
      return {
        ...base,
        variant: "sub drop",
        oscillators: [layer({ type: "sine", octave: -1, gain: roll(0.5, 0.62, 2) }), layer({ type: "triangle", octave: 0, gain: roll(0.04, 0.1, 2) })],
        sweep: fall([{ target: "pitch", amount: -24 }]),
        filter: lowpass(logRoll(600, 1500), 0.7),
        noise: noNoise,
        drive: driveOf(0.1, 0.25),
        reverb: roll(0.1, 0.25, 2),
      };
    }
    if (variant === "tape") {
      // Like a tape stopping: everything slows and darkens together.
      return {
        ...base,
        variant: "tape stop",
        oscillators: [layer({ type: "saw", octave: 0, gain: roll(0.16, 0.24, 2) }), layer({ type: "square", octave: -1, gain: roll(0.1, 0.16, 2) })],
        sweep: fall([{ target: "pitch", amount: -24 }, { target: "filter", amount: -roll(2.5, 3.5, 2) }]),
        filter: lowpass(logRoll(4000, 8000), logRoll(0.7, 1.5, 1)),
        noise: noNoise,
        drive: driveOf(0.1, 0.3),
        reverb: roll(0.05, 0.15, 2),
      };
    }
    // Saw: bright noise and a saw falling in pitch and closing down,
    // fading out (the amp envelope's long decay) as it goes.
    return {
      ...base,
      variant: "saw fall",
      oscillators: [layer({ type: "saw", octave: 1, gain: roll(0.12, 0.2, 2), ...unison(2, 4, 15, 35) })],
      sweep: fall([
        { target: "filter", amount: -roll(3, 4, 2) },
        { target: "noiseColor", amount: -roll(2.5, 3.5, 2) },
        { target: "pitch", amount: -Math.round(uniform(12, 24)) },
      ]),
      filter: lowpass(logRoll(6000, 10000), logRoll(1, 3, 1)),
      noise: noiseOf(roll(0.2, 0.3), "bandpass", logRoll(4000, 7000), logRoll(1.2, 2, 1)),
      drive: driveOf(0.05, 0.15),
    };
  }

  // Drone: a long bed fading in and slowly opening over its bars; Motion
  // moves it.
  const length = pick(["4/1", "8/1"]);
  const variant = pick(["saw", "saw", "glass", "wind", "dark", "shimmer"]);
  const swellSweep = (amount, target = "filter") => ({ shape: swell, division: length, routes: [{ target: "amp", amount: 100 }, { target, amount }] });
  const base = {
    noteLength: length,
    envelope: { attack: 0.5, decay: 4, sustain: 1, release: logRoll(1.5, 2, 2) },
    pitch: null,
    reverbDecayFloor: 2.5,
  };
  if (variant === "glass") {
    // Sines and triangles an octave and a fifth apart, with a glass object
    // ringing in.
    return {
      ...base,
      variant: "glass",
      oscillators: [
        layer({ type: "sine", octave: 0, gain: roll(0.18, 0.24, 2), ...unison(2, 4, 8, 20) }),
        layer({ type: "triangle", octave: 1, semi: 7, gain: roll(0.06, 0.12, 2) }),
        layer({ type: "sine", octave: 2, gain: roll(0.03, 0.06, 2) }),
      ],
      sweep: swellSweep(roll(1, 2, 2)),
      object: { shape: "bell", material: "glass", strikeU: 0, strikeV: 0.92, hardness: roll(0.4, 0.7, 2), decay: logRoll(1.5, 3, 2), level: roll(0.15, 0.3, 2), stretch: 0 },
      filter: lowpass(logRoll(2000, 5000), logRoll(0.7, 2, 1)),
      noise: noNoise,
      drive: noDrive,
      tone: logRoll(9000, 14000),
      reverb: roll(0.4, 0.55, 2),
    };
  }
  if (variant === "wind") {
    // Resonant noise sweeping like wind, a low sine and a soft triangle for
    // a floor. The noise has its own band; the main filter is a gentle
    // lowpass, so the floor keeps its body (a narrow bandpass on everything
    // left it thin).
    return {
      ...base,
      variant: "wind",
      oscillators: [layer({ type: "sine", octave: -1, gain: roll(0.14, 0.2, 2) }), layer({ type: "triangle", octave: 0, gain: roll(0.04, 0.08, 2) })],
      sweep: swellSweep(roll(1.5, 2.5, 2), "noiseColor"),
      filter: lowpass(logRoll(1500, 3000), logRoll(0.7, 1.5, 1)),
      noise: noiseOf(roll(0.2, 0.28), "bandpass", logRoll(500, 1500), logRoll(4, 8, 1)),
      drive: noDrive,
      tone: logRoll(6000, 10000),
      reverb: roll(0.35, 0.5, 2),
    };
  }
  if (variant === "dark") {
    // Squares two octaves down under a closed filter: a low rumble.
    return {
      ...base,
      variant: "dark rumble",
      oscillators: [
        layer({ type: "square", octave: -2, gain: roll(0.2, 0.28, 2), ...unison(2, 4, 10, 25) }),
        layer({ type: "sine", octave: -1, gain: roll(0.15, 0.22, 2) }),
      ],
      sweep: swellSweep(roll(0.8, 1.6, 2)),
      filter: lowpass(logRoll(180, 450), logRoll(1, 3, 1)),
      noise: noiseOf(roll(0.02, 0.05), "lowpass", logRoll(300, 800), 0.7),
      drive: driveOf(0.1, 0.25, "asymmetric"),
      tone: logRoll(2500, 6000),
      reverb: roll(0.25, 0.4, 2),
    };
  }
  if (variant === "shimmer") {
    // Saws an octave and two up, wide and bright, in a big room, over a
    // sine on the note (without it, Shimmer had no body and was the drone
    // most often rated Bad).
    return {
      ...base,
      variant: "shimmer",
      oscillators: [
        layer({ type: "sine", octave: 0, gain: roll(0.14, 0.2, 2) }),
        layer({ type: "saw", octave: 1, gain: roll(0.1, 0.16, 2), ...unison(5, 8, 30, 55) }),
        layer({ type: "triangle", octave: 2, gain: roll(0.05, 0.1, 2), ...unison(2, 4, 20, 40) }),
      ],
      sweep: swellSweep(roll(1.5, 2.5, 2)),
      filter: lowpass(logRoll(2500, 6000), logRoll(0.7, 1.5, 1)),
      noise: noNoise,
      drive: noDrive,
      tone: logRoll(10000, 16000),
      reverb: roll(0.45, 0.6, 2),
    };
  }
  // Saw bed: saws an octave down and a fifth up, a little noise.
  return {
    ...base,
    variant: "saw bed",
    oscillators: [
      layer({ type: "saw", octave: -1, gain: roll(0.2, 0.28, 2), ...unison(4, 7, 25, 50) }),
      layer({ type: pick(["saw", "triangle"]), octave: 0, semi: 7, gain: roll(0.08, 0.15, 2), ...unison(2, 4, 15, 35) }),
    ],
    sweep: swellSweep(roll(1.5, 2.5, 2)),
    filter: lowpass(logRoll(400, 1200), logRoll(1, 3, 1)),
    noise: noiseOf(roll(0.02, 0.06), "lowpass", logRoll(800, 2000), 0.7),
    drive: { enabled: grit > 0, amount: roll(0, 0.1 + grit * 0.15, 2), type: "softClip" },
    tone: logRoll(6000, 12000),
    reverb: roll(0.3, 0.45, 2),
  };
}
