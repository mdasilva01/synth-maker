// Every number a sound can have, in one place: its range and how its control
// shows it. The controls, the patch file reader (lib/patchFile.js), the
// object, sampler and modulator checks, and both rolls (Randomize, Chaos)
// all use these, so anything you can make you can save, and anything saved
// loads as it was (patchFile.test.js checks it).
//
// Each range: min, max, and for its control step (default 0.01), unit,
// decimals (default 2) and log (a log-scale slider, for wide ranges).
// `integer` ranges hold whole numbers.

export const ranges = {
  // Voice
  // The engine starts every note over at least 6 ms (no click).
  attack: { min: 0.006, max: 1, step: 0.001, unit: "s", decimals: 3 },
  decay: { min: 0.001, max: 4, step: 0.001, unit: "s", decimals: 3 },
  sustain: { min: 0, max: 1, step: 0.01, decimals: 2 },
  release: { min: 0.045, max: 2.5, step: 0.01, unit: "s", decimals: 2 },
  glideTime: { min: 0, max: 1, step: 0.005, unit: "s", decimals: 3 },

  // Filters
  // Resonance is 0–100 % on every filter (lib/resonance.js turns it into
  // each type's units); key tracking is how far the cutoff follows the note.
  filterCutoff: { min: 80, max: 20000, unit: "Hz", decimals: 0, log: true },
  filterResonance: { min: 0, max: 100, step: 1, unit: "%", decimals: 0 },
  filterKeytrack: { min: 0, max: 100, step: 1, unit: "%", decimals: 0 },
  filterDrive: { min: 0, max: 1, step: 0.01, decimals: 2 },
  filterVowel: { min: 0, max: 4, step: 0.01, decimals: 2 },
  filter2Cutoff: { min: 20, max: 20000, unit: "Hz", decimals: 0, log: true },
  filter2Resonance: { min: 0, max: 100, step: 1, unit: "%", decimals: 0 },
  filter2Keytrack: { min: 0, max: 100, step: 1, unit: "%", decimals: 0 },

  // Noise
  noiseLevel: { min: 0, max: 0.3, step: 0.001, decimals: 3 },
  noiseColor: { min: 40, max: 16000, unit: "Hz", decimals: 0, log: true },
  noiseResonance: { min: 0, max: 100, step: 1, unit: "%", decimals: 0 },
  noiseDecay: { min: 0, max: 4, step: 0.005, unit: "s", decimals: 3 },

  // Texture and effects
  drive: { min: 0, max: 1, step: 0.01, decimals: 2 },
  // Tone opens fully at its top.
  toneCutoff: { min: 400, max: 20000, unit: "Hz", decimals: 0, log: true },
  toneResonance: { min: 0, max: 100, step: 1, unit: "%", decimals: 0 },
  bitcrushBits: { min: 2, max: 16, step: 1, decimals: 0, integer: true },
  bitcrushAmount: { min: 0, max: 1, step: 0.01, decimals: 2 },
  ringModMix: { min: 0, max: 1, step: 0.01, decimals: 2 },
  chorusMix: { min: 0, max: 1, step: 0.01, decimals: 2 },
  chorusDepthMs: { min: 0, max: 18, step: 0.1, unit: "ms", decimals: 1 },
  delayFeedback: { min: 0, max: 0.85, step: 0.01, decimals: 2 },
  delayMix: { min: 0, max: 0.75, step: 0.01, decimals: 2 },
  reverbDecay: { min: 0.2, max: 6, step: 0.01, unit: "s", decimals: 2 },
  reverbMix: { min: 0, max: 0.75, step: 0.01, decimals: 2 },
  ottDepth: { min: 0, max: 1, step: 0.01, decimals: 2 },

  // Each oscillator
  osc: {
    octave: { min: -2, max: 2, step: 1, decimals: 0, integer: true },
    semi: { min: -24, max: 24, step: 1, unit: "st", decimals: 0, integer: true },
    detune: { min: -50, max: 50, step: 1, unit: "c", decimals: 0 },
    gain: { min: 0, max: 0.8, step: 0.01, decimals: 2 },
    pan: { min: -1, max: 1, step: 0.01, decimals: 2 },
    unison: { min: 1, max: 7, step: 1, decimals: 0, integer: true },
    unisonSpread: { min: 0, max: 100, step: 1, unit: "c", decimals: 0 },
    skew: { min: -0.9, max: 0.9, step: 0.01, decimals: 2 },
    // FM's depth, and sync's ratio of the hidden master to the heard pitch.
    fmIndex: { min: 0, max: 16, step: 0.05, decimals: 2 },
    syncRatio: { min: 1, max: 16, step: 0.01, decimals: 2 },
    tablePosition: { min: 0, max: 1, step: 0.01, decimals: 2 },
  },

  // The struck object
  object: {
    strikeU: { min: 0, max: 1 },
    strikeV: { min: 0, max: 1 },
    hardness: { min: 0, max: 1, step: 0.01, decimals: 2 },
    decay: { min: 0.1, max: 4, unit: "×", decimals: 2, log: true },
    stretch: { min: -0.5, max: 0.5, step: 0.01, decimals: 2 },
    level: { min: 0, max: 1, step: 0.01, decimals: 2 },
  },

  // The sampler
  sample: {
    position: { min: 0, max: 1, step: 0.001, decimals: 2 },
    level: { min: 0, max: 1, step: 0.01, decimals: 2 },
    octave: { min: -3, max: 3, step: 1, decimals: 0, integer: true },
  },

  // Envelope modulators (ADSR style) and modulator timing
  envelope: {
    attack: { min: 0.001, max: 4, unit: "s", decimals: 3, log: true },
    decay: { min: 0.001, max: 4, unit: "s", decimals: 3, log: true },
    sustain: { min: 0, max: 1, step: 0.01, decimals: 2 },
    release: { min: 0.01, max: 6, unit: "s", decimals: 2, log: true },
    length: { min: 0.02, max: 8 },
  },
  lfo: {
    rate: { min: 0.02, max: 80 },
    fade: { min: 0, max: 4 },
  },
};

// A value pulled into its range (rounded if the range holds whole numbers);
// `fallback` stands in for a missing or non-number value.
export function inRange(range, value, fallback) {
  const number = Number(value);
  const usable = Number.isFinite(number) ? number : fallback;
  const clamped = Math.min(range.max, Math.max(range.min, usable));
  return range.integer ? Math.round(clamped) : clamped;
}

// A control's props from its range: <SliderControl {...control(ranges.attack)} />.
export function control(range) {
  const { min, max, step, unit, decimals, log } = range;
  return { min, max, ...(step !== undefined && { step }), ...(unit && { unit }), ...(decimals !== undefined && { decimals }), ...(log && { log }) };
}

// A rolled patch's changes with every number pulled into its range, so a
// roll can never make something a control can't show or a file can't hold.
export function clampChanges(changes) {
  const out = { ...changes };
  for (const [key, range] of Object.entries(ranges)) {
    if (key in out && typeof out[key] === "number" && "min" in range) out[key] = inRange(range, out[key], range.min);
  }
  const within = (object, group) => {
    if (!object) return object;
    const next = { ...object };
    for (const [key, range] of Object.entries(group)) {
      if (typeof next[key] === "number") next[key] = inRange(range, next[key], range.min);
    }
    return next;
  };
  if (Array.isArray(out.oscillators)) out.oscillators = out.oscillators.map((osc) => within(osc, ranges.osc));
  if (out.modal) out.modal = within(out.modal, ranges.object);
  if (out.sample) out.sample = within(out.sample, ranges.sample);
  return out;
}
