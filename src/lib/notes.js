// Note names, MIDI numbers and frequencies, and the playable keyboard for a
// key, octave and scale.

import { keyboardPattern } from "./melody.js";
import { chromaticNotes } from "./patchDefaults.js";

export function noteNameToMidi(fullName) {
  const match = fullName.match(/^([A-G]#?)(-?\d+)$/);
  if (!match) return 60;

  return (Number(match[2]) + 1) * 12 + chromaticNotes.indexOf(match[1]);
}

export function midiToNoteName(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${chromaticNotes[midi % 12]}${octave}`;
}

export function midiToFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function getScaleKeyboard(rootNote, octave, scaleId) {
  const rootMidi = noteNameToMidi(`${rootNote}${octave}`);

  return keyboardPattern(scaleId).map((offset) => ({
    name: midiToNoteName(rootMidi + offset),
    frequency: midiToFrequency(rootMidi + offset),
  }));
}
