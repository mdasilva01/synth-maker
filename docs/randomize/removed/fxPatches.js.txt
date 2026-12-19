// FX recipes for Randomize: the transitions and hits of an arrangement
// (risers, downlifters, impacts, zaps, drones), built like the drum recipes
// (lib/drumPatches) out of the synth's own parts, and shaded the same way
// by Character and Motion. Each sets a note Length (a minimum), so
// one tap gives the whole sweep; `sweep` is one envelope, synced to that length,
// routed to several targets at once.

import { pick } from "./helpers.js";
import { fxTypes } from "./patchDefaults.js";
import { layer, noNoise, pitchDrop } from "./drumPatches.js";
import { logRoll, roll, uniform } from "./randomizer/rollKit.js";

// Sweep curves, 0 to 1 over the note.
// Rise: slow at first, steepest at the end, like a riser building.
const rise = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.4, y: 0.12 }, { x: 0.7, y: 0.38 }, { x: 0.9, y: 0.72 }, { x: 1, y: 1 }] };
// Drop: fast at first, settling, like a sound falling away.
const drop = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.1, y: 0.4 }, { x: 0.3, y: 0.7 }, { x: 0.6, y: 0.9 }, { x: 1, y: 1 }] };
// Swell: an even fade in, for drones.
const swell = { curve: "line", points: [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }] };

// The recipe for an FX Type (riser, downlifter, impact, zap, drone), or
// null for other types. `mode` is the Quality (clean, balanced, industrial)
// and nudges grit.
export function fxRecipe(type, mode = "balanced") {
  if (!fxTypes.includes(type)) return null;
  const grit = mode === "industrial" ? 1 : mode === "clean" ? 0 : 0.5;
  return build(type, grit);
}

// Each kind has variants; the seed picks one, then rolls within it.
function build(kind, grit) {
  const driveOf = (min, max, type = "softClip") => ({ enabled: true, amount: roll(min, max + grit * 0.2, 2), type });

  if (kind === "riser") {
    const length = pick(["1/1", "2/1", "4/1"]);
    const variant = pick(["supersaw", "supersaw", "noise", "sine", "gritty"]);
    const sweep = (routes) => ({ shape: rise, division: length, routes: [...routes, { target: "amp", amount: 100 }] });
    const base = {
      noteLength: length,
      envelope: { attack: 0.005, decay: 4, sustain: 1, release: roll(0.2, 0.6, 2) },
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
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(300, 600), resonance: roll(0.7, 2, 1) },
        noise: { enabled: true, level: roll(0.26, 0.3), filterType: "bandpass", color: logRoll(300, 600), resonance: roll(2, 4, 1), snap: "off", decay: 0 },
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
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(1200, 3000), resonance: roll(0.7, 2, 1) },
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
        oscillators: [layer({ type: "square", octave: 0, gain: roll(0.16, 0.24, 2), unison: Math.round(uniform(2, 4)), unisonSpread: Math.round(uniform(15, 35)) }), layer({ type: "saw", octave: -1, gain: roll(0.08, 0.14, 2) })],
        sweep: sweep([{ target: "filter", amount: roll(3.5, 4.5, 2) }, { target: "pitch", amount: Math.round(uniform(12, 24)) }, { target: "noiseColor", amount: roll(2, 3, 2) }]),
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(220, 480), resonance: roll(3, 6, 1) },
        noise: { enabled: true, level: roll(0.08, 0.16), filterType: "highpass", color: logRoll(1000, 2500), resonance: 0.8, snap: "off", decay: 0 },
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
        layer({ type: "saw", octave: 0, gain: roll(0.18, 0.26, 2), unison: Math.round(uniform(3, 6)), unisonSpread: Math.round(uniform(20, 45)) }),
        layer({ type: "square", octave: 1, gain: roll(0.06, 0.12, 2) }),
      ],
      sweep: sweep([
        { target: "filter", amount: roll(3.5, 4.5, 2) },
        { target: "noiseColor", amount: roll(3, 4, 2) },
        { target: "pitch", amount: Math.round(uniform(7, 24)) },
      ]),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(220, 480), resonance: roll(2, 5, 1) },
      noise: { enabled: true, level: roll(0.18, 0.3), filterType: "bandpass", color: logRoll(400, 800), resonance: roll(1.5, 3, 1), snap: "off", decay: 0 },
      drive: driveOf(0.08, 0.2),
    };
  }

  if (kind === "downlifter") {
    const length = pick(["1/2", "1/1", "2/1"]);
    const variant = pick(["saw", "saw", "noise", "sub", "tape"]);
    const base = {
      noteLength: length,
      envelope: { attack: 0.002, decay: roll(1.5, 3.5, 2), sustain: 0, release: roll(0.3, 0.8, 2) },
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
        sweep: { shape: drop, division: length, routes: [{ target: "filter", amount: -roll(3.5, 4.5, 2) }, { target: "noiseColor", amount: -roll(3, 4, 2) }, { target: "pitch", amount: -12 }] },
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(8000, 12000), resonance: roll(1, 2.5, 1) },
        noise: { enabled: true, level: roll(0.26, 0.3), filterType: "bandpass", color: logRoll(5000, 8000), resonance: roll(1, 2, 1), snap: "off", decay: 0 },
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
        sweep: { shape: drop, division: length, routes: [{ target: "pitch", amount: -24 }] },
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(600, 1500), resonance: 0.7 },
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
        sweep: { shape: drop, division: length, routes: [{ target: "pitch", amount: -24 }, { target: "filter", amount: -roll(2.5, 3.5, 2) }] },
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(4000, 8000), resonance: roll(0.7, 1.5, 1) },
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
      oscillators: [layer({ type: "saw", octave: 1, gain: roll(0.12, 0.2, 2), unison: Math.round(uniform(2, 4)), unisonSpread: Math.round(uniform(15, 35)) })],
      sweep: {
        shape: drop,
        division: length,
        routes: [
          { target: "filter", amount: -roll(3, 4, 2) },
          { target: "noiseColor", amount: -roll(2.5, 3.5, 2) },
          { target: "pitch", amount: -Math.round(uniform(12, 24)) },
        ],
      },
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(6000, 10000), resonance: roll(1, 3, 1) },
      noise: { enabled: true, level: roll(0.2, 0.3), filterType: "bandpass", color: logRoll(4000, 7000), resonance: roll(1.2, 2, 1), snap: "off", decay: 0 },
      drive: driveOf(0.05, 0.15),
    };
  }

  if (kind === "impact") {
    const variant = pick(["boom", "boom", "gong", "crash", "sub"]);
    const base = { noteLength: "1/1", tone: logRoll(8000, 14000), reverbDecayFloor: 2.5 };
    if (variant === "gong") {
      return {
        ...base,
        variant: "gong",
        oscillators: [layer({ type: "sine", octave: -2, gain: roll(0.3, 0.42, 2) })],
        envelope: { attack: 0.001, decay: roll(2.5, 4, 2), sustain: 0, release: 1.5 },
        pitch: pitchDrop(roll(3, 7, 0), roll(0.2, 0.5)),
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(4000, 9000), resonance: 0.7 },
        noise: { enabled: true, level: roll(0.05, 0.1), filterType: "lowpass", color: logRoll(1500, 3000), resonance: 0.7, snap: "off", decay: roll(0.1, 0.25) },
        object: { shape: "plate", material: "metal", strikeU: 0.37, strikeV: 0.31, hardness: roll(0.5, 0.75, 2), decay: roll(1.2, 2.2, 2), level: roll(0.5, 0.75, 2), stretch: 0 },
        drive: driveOf(0.05, 0.15),
        reverb: roll(0.4, 0.55, 2),
      };
    }
    if (variant === "crash") {
      // A noise burst and clanging squares: a hit with a cymbal in it.
      return {
        ...base,
        variant: "crash hit",
        oscillators: [layer({ type: "sine", octave: -2, gain: roll(0.35, 0.5, 2) }), layer({ type: "square", octave: 1, gain: roll(0.08, 0.14, 2), mod: "fm", fmIndex: roll(2, 4, 1), modRatio: 1.5 })],
        envelope: { attack: 0.001, decay: roll(1.5, 3, 2), sustain: 0, release: 1 },
        pitch: pitchDrop(roll(12, 20, 0), roll(0.15, 0.35)),
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(8000, 14000), resonance: 0.7 },
        noise: { enabled: true, level: roll(0.16, 0.22), filterType: "highpass", color: logRoll(2500, 5000), resonance: 0.7, snap: "off", decay: roll(0.6, 1.4) },
        ring: { mix: roll(0.05, 0.15, 2), ratio: 1.41 },
        drive: driveOf(0.08, 0.2),
        reverb: roll(0.25, 0.4, 2),
      };
    }
    if (variant === "sub") {
      return {
        ...base,
        variant: "sub hit",
        oscillators: [layer({ type: "sine", octave: -2, gain: 0.66 })],
        envelope: { attack: 0.001, decay: roll(2, 4, 2), sustain: 0, release: 1 },
        pitch: pitchDrop(roll(8, 14, 0), roll(0.5, 1)),
        filter: { enabled: true, type: "lowpass", cutoff: logRoll(500, 1200), resonance: 0.7 },
        noise: noNoise,
        drive: driveOf(0.15, 0.3),
        tone: logRoll(2000, 5000),
        reverb: roll(0.2, 0.35, 2),
      };
    }
    // Boom: a pitched-down sine dropping two octaves into the note, a
    // burst of noise, drive, and a long room; now and then a struck metal
    // plate rings in it like a gong.
    return {
      ...base,
      variant: "boom",
      oscillators: [layer({ type: "sine", octave: -2, gain: 0.6 }), layer({ type: "triangle", octave: -1, gain: roll(0.08, 0.16, 2) })],
      envelope: { attack: 0.001, decay: roll(1.5, 3.5, 2), sustain: 0, release: 1 },
      pitch: pitchDrop(roll(18, 24, 0), roll(0.25, 0.6)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(3000, 8000), resonance: 0.7 },
      noise: { enabled: true, level: roll(0.15, 0.25), filterType: "lowpass", color: logRoll(1500, 4000), resonance: 0.7, snap: "off", decay: roll(0.15, 0.4) },
      object:
        Math.random() < 0.3
          ? { shape: "plate", material: "metal", strikeU: 0.37, strikeV: 0.31, hardness: roll(0.5, 0.8, 2), decay: roll(0.6, 1.2, 2), level: roll(0.15, 0.3, 2), stretch: 0 }
          : null,
      drive: driveOf(0.2, 0.35, pick(["softClip", "asymmetric"])),
      reverb: roll(0.35, 0.5, 2),
    };
  }

  if (kind === "zap") {
    const variant = pick(["laser", "laser", "blip", "chirp", "noise"]);
    const base = { noteLength: "1/8", tone: 20000, reverb: roll(0.08, 0.2, 2) };
    if (variant === "chirp") {
      // FM sine chirping up fast: a bird-like blip.
      return {
        ...base,
        variant: "FM chirp",
        oscillators: [layer({ type: "sine", octave: 1, gain: roll(0.28, 0.36, 2), mod: "fm", fmIndex: roll(2, 5, 1), modRatio: pick([2, 3, 1.5]) })],
        envelope: { attack: 0.001, decay: roll(0.06, 0.18), sustain: 0, release: 0.05 },
        pitch: pitchDrop(-roll(12, 24, 0), roll(0.03, 0.08)),
        filter: { enabled: false, type: "lowpass", cutoff: 20000, resonance: 0.7 },
        noise: noNoise,
        drive: driveOf(0.02, 0.1),
      };
    }
    if (variant === "noise") {
      // A burst of resonant noise sweeping down.
      return {
        ...base,
        variant: "noise zap",
        oscillators: [],
        envelope: { attack: 0.001, decay: roll(0.1, 0.3), sustain: 0, release: 0.08 },
        pitch: null,
        sweep: { shape: drop, division: "1/8", routes: [{ target: "filter", amount: -roll(3, 4.5, 2) }, { target: "noiseColor", amount: -roll(3, 4, 2) }] },
        filter: { enabled: true, type: "bandpass", cutoff: logRoll(4000, 8000), resonance: roll(4, 8, 1) },
        noise: { enabled: true, level: roll(0.24, 0.3), filterType: "bandpass", color: logRoll(4000, 8000), resonance: roll(3, 6, 1), snap: "off", decay: 0 },
        drive: driveOf(0.1, 0.25),
      };
    }
    // Laser (down) or blip (up into the note).
    const up = variant === "blip";
    return {
      ...base,
      variant: up ? "blip" : "laser",
      oscillators: [layer({ type: pick(["square", "saw"]), octave: 1, gain: roll(0.25, 0.35, 2) })],
      envelope: { attack: 0.001, decay: up ? roll(0.06, 0.15) : roll(0.12, 0.4), sustain: 0, release: 0.1 },
      pitch: pitchDrop((up ? -1 : 1) * roll(18, 24, 0), up ? roll(0.03, 0.08) : roll(0.05, 0.25)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(2000, 6000), resonance: roll(4, 8, 1) },
      noise: noNoise,
      drive: driveOf(0.1, 0.25),
    };
  }

  // Drone: a long bed fading in and slowly opening over its bars; Motion
  // moves it.
  const length = pick(["4/1", "8/1"]);
  const variant = pick(["saw", "saw", "glass", "wind", "dark", "shimmer"]);
  const swellSweep = (filterAmount) => ({ shape: swell, division: length, routes: [{ target: "amp", amount: 100 }, { target: "filter", amount: filterAmount }] });
  const base = {
    noteLength: length,
    envelope: { attack: 0.5, decay: 4, sustain: 1, release: roll(1.5, 2, 2) },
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
        layer({ type: "sine", octave: 0, gain: roll(0.18, 0.24, 2), unison: Math.round(uniform(2, 4)), unisonSpread: Math.round(uniform(8, 20)) }),
        layer({ type: "triangle", octave: 1, semi: 7, gain: roll(0.06, 0.12, 2) }),
        layer({ type: "sine", octave: 2, gain: roll(0.03, 0.06, 2) }),
      ],
      sweep: swellSweep(roll(1, 2, 2)),
      object: { shape: "bell", material: "glass", strikeU: 0, strikeV: 0.92, hardness: roll(0.4, 0.7, 2), decay: roll(1.5, 3, 2), level: roll(0.15, 0.3, 2), stretch: 0 },
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(2000, 5000), resonance: roll(0.7, 2, 1) },
      noise: noNoise,
      drive: { enabled: false, amount: 0, type: "softClip" },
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
      sweep: { shape: swell, division: length, routes: [{ target: "amp", amount: 100 }, { target: "noiseColor", amount: roll(1.5, 2.5, 2) }] },
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(1500, 3000), resonance: roll(0.7, 1.5, 1) },
      noise: { enabled: true, level: roll(0.2, 0.28), filterType: "bandpass", color: logRoll(500, 1500), resonance: roll(4, 8, 1), snap: "off", decay: 0 },
      drive: { enabled: false, amount: 0, type: "softClip" },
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
        layer({ type: "square", octave: -2, gain: roll(0.2, 0.28, 2), unison: Math.round(uniform(2, 4)), unisonSpread: Math.round(uniform(10, 25)) }),
        layer({ type: "sine", octave: -1, gain: roll(0.15, 0.22, 2) }),
      ],
      sweep: swellSweep(roll(0.8, 1.6, 2)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(180, 450), resonance: roll(1, 3, 1) },
      noise: { enabled: true, level: roll(0.02, 0.05), filterType: "lowpass", color: logRoll(300, 800), resonance: 0.7, snap: "off", decay: 0 },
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
        layer({ type: "saw", octave: 1, gain: roll(0.1, 0.16, 2), unison: Math.round(uniform(5, 8)), unisonSpread: Math.round(uniform(30, 55)) }),
        layer({ type: "triangle", octave: 2, gain: roll(0.05, 0.1, 2), unison: Math.round(uniform(2, 4)), unisonSpread: Math.round(uniform(20, 40)) }),
      ],
      sweep: swellSweep(roll(1.5, 2.5, 2)),
      filter: { enabled: true, type: "lowpass", cutoff: logRoll(2500, 6000), resonance: roll(0.7, 1.5, 1) },
      noise: noNoise,
      drive: { enabled: false, amount: 0, type: "softClip" },
      tone: logRoll(10000, 16000),
      reverb: roll(0.45, 0.6, 2),
    };
  }
  // Saw bed: saws an octave down and a fifth up, a little noise.
  return {
    ...base,
    variant: "saw bed",
    oscillators: [
      layer({ type: "saw", octave: -1, gain: roll(0.2, 0.28, 2), unison: Math.round(uniform(4, 7)), unisonSpread: Math.round(uniform(25, 50)) }),
      layer({ type: pick(["saw", "triangle"]), octave: 0, semi: 7, gain: roll(0.08, 0.15, 2), unison: Math.round(uniform(2, 4)), unisonSpread: Math.round(uniform(15, 35)) }),
    ],
    sweep: swellSweep(roll(1.5, 2.5, 2)),
    filter: { enabled: true, type: "lowpass", cutoff: logRoll(400, 1200), resonance: roll(1, 3, 1) },
    noise: { enabled: true, level: roll(0.02, 0.06), filterType: "lowpass", color: logRoll(800, 2000), resonance: 0.7, snap: "off", decay: 0 },
    drive: { enabled: grit > 0, amount: roll(0, 0.1 + grit * 0.15, 2), type: "softClip" },
    tone: logRoll(6000, 12000),
    reverb: roll(0.3, 0.45, 2),
  };
}
