// The parts recipes are built from (lib/fxPatches): oscillator layers, a
// pitch drop, and a recipe's modulation. The drum recipes that used to live
// here were removed in December 2026; docs/randomize/removed-drums.md says
// how to put them back.

import { createEnvelope, freeLfoRange, modulationFromRoll, motionLfo } from "./modulation.js";
import { round } from "./randomizer/rollKit.js";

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
  // Shapers rolled for the FX (rare): renamed so they don't clash with the
  // envelopes and LFO above.
  if (recipe.shapers?.length) {
    const extra = modulationFromRoll({ shapers: recipe.shapers });
    const used = new Set(modulators.map((modulator) => modulator.id));
    const rename = {};
    extra.modulators.forEach((modulator) => {
      const kind = modulator.id.replace(/\d+$/, "");
      let n = 1;
      while (used.has(`${kind}${n}`)) n++;
      used.add(`${kind}${n}`);
      rename[modulator.id] = `${kind}${n}`;
      modulators.push({ ...modulator, id: `${kind}${n}` });
    });
    extra.routes.forEach((route) => routes.push({ ...route, source: rename[route.source] ?? route.source }));
  }
  return { modulators, routes };
}

// An oscillator layer: a plain sine unless the recipe says otherwise.
export const layer = (changes) => ({ type: "sine", octave: 0, semi: 0, detune: 0, gain: 0.5, pan: 0, unison: 1, mod: "none", fmIndex: 2, syncRatio: 2, modRatio: 1, ...changes });
// For recipes without noise.
export const noNoise = { enabled: false, level: 0, filterType: "bandpass", color: 2500, resonance: 0.8, snap: "off", decay: 0 };
