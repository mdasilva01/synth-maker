// Mod matrix definitions shared by the engine and the UI. A slot routes one
// source to one target with an amount from -1 to 1.
//
// Bipolar sources swing -1..1 (LFOs, key tracking, per-note random); unipolar
// sources run 0..1 (envelope, velocity, controllers). Additive targets move by
// amount x range; Volume scales the note down instead (see buildModMatrix).

export const modSources = [
  { id: "lfo", label: "LFO 1", bipolar: true, note: "the main LFO at its rate, even when its own target is off" },
  { id: "lfo2", label: "LFO 2", bipolar: true, note: "a second LFO used only by the matrix" },
  { id: "env2", label: "Filter env", bipolar: false, note: "the filter envelope's shape, 0 to 1" },
  { id: "velocity", label: "Velocity", bipolar: false, note: "how hard the note was played (on-screen keys play at full velocity)" },
  { id: "modwheel", label: "Mod wheel", bipolar: false, note: "MIDI CC1" },
  { id: "aftertouch", label: "Aftertouch", bipolar: false, note: "MIDI channel pressure" },
  { id: "keytrack", label: "Key track", bipolar: true, note: "note position: -1 four octaves below middle C, +1 four above" },
  { id: "random", label: "Random", bipolar: true, note: "a new random value for every note" },
];

export const modTargets = [
  { id: "pitch", label: "Pitch", range: 1200, unit: "c", note: "±1 octave at full amount" },
  { id: "filter", label: "Filter 1", range: 4800, unit: "c", note: "±4 octaves of cutoff at full amount" },
  { id: "filter2", label: "Filter 2", range: 4800, unit: "c", note: "±4 octaves of cutoff at full amount" },
  { id: "amp", label: "Volume", range: 1, unit: "", note: "turns the note down where the source is low (or high, for negative amounts)" },
  { id: "pan", label: "Pan", range: 1, unit: "", note: "full left to full right" },
  { id: "morph", label: "Morph", range: 1, unit: "", note: "pushes every oscillator's morph toward its second wave" },
];

export const lfo2Waves = ["sine", "triangle", "sawtooth", "square"];
export const maxModSlots = 8;

export function createDefaultModMatrix() {
  return [{ source: "velocity", target: "amp", amount: 0.6 }];
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Patches saved before the matrix existed get the default routing.
export function sanitizeModMatrix(value) {
  if (!Array.isArray(value)) return createDefaultModMatrix();
  return value
    .filter((slot) => slot && modSources.some((s) => s.id === slot.source) && modTargets.some((t) => t.id === slot.target))
    .slice(0, maxModSlots)
    .map((slot) => ({ source: slot.source, target: slot.target, amount: clamp(Number(slot.amount) || 0, -1, 1) }));
}

export function getModSource(id) {
  return modSources.find((source) => source.id === id);
}

export function getModTarget(id) {
  return modTargets.find((target) => target.id === id);
}
