// What a sound plays when it's rendered to be heard or judged with no one at
// the keys (audio/batch.js): a short phrase that shows off its Type, as the
// sound check-up played it, or a single quick audition note.
//
// A phrase is a list of events: { at, keys, length, velocity }, times in
// seconds, keys as steps of the C major scale from C4 (0 is C4, 7 is C5),
// several keys at once for a chord.

import { fxTypes } from "./patchDefaults.js";
import { getScaleKeyboard } from "./notes.js";

const keyboard = getScaleKeyboard("C", 4, "major");

// One key after another, `step` seconds apart.
const run = (keys, step, length, velocities) =>
  keys.map((key, index) => ({ at: index * step, keys: [key], length, velocity: velocities[index % velocities.length] }));

// The check-up's phrase for each Type: a chord for a pad, a short tune for
// a lead or pluck, a bass line, hits for drums, one tap for an FX (which
// plays its own length).
export function typePhrase(type) {
  if (type === "pad") return [{ at: 0, keys: [0, 2, 4], length: 2.4, velocity: 0.9 }];
  if (type === "lead") return [...run([0, 2, 4], 0.4, 0.34, [1, 0.7, 0.9]), { at: 1.2, keys: [7], length: 1, velocity: 1 }];
  if (type === "pluck") return run([0, 2, 4, 7, 4, 2], 0.22, 0.12, [1, 0.6, 0.85]);
  if (type === "bass") return run([0, 0, 4, 2], 0.32, 0.22, [1, 0.6, 1, 0.75]);
  if (type === "cymbal") return run([0, 0], 1.3, 0.1, [1, 0.6]);
  if (fxTypes.includes(type)) return [{ at: 0, keys: [0], length: 0.05, velocity: 1 }];
  return run([0, 0, 0], 0.42, 0.08, [1, 0.55, 1]);
}

// A single note, for quick comparisons: held `length` seconds (drums and
// FX play their own length whatever it is).
export function auditionPhrase(length = 0.8) {
  return [{ at: 0, keys: [0], length, velocity: 0.9 }];
}

// A phrase as notes: one per key, with its frequency and how many keys
// sound with it (a chord's notes share the level).
export function phraseNotes(phrase) {
  return phrase.flatMap((event) =>
    event.keys.map((key) => ({
      at: event.at,
      length: event.length,
      frequency: keyboard[((key % 7) + 7) % 7].frequency * 2 ** Math.floor(key / 7),
      velocity: event.velocity,
      chord: event.keys.length,
    }))
  );
}
