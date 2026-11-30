// Scales and the chords built on them, for the keyboard and the key picker.

export const scales = {
  major: { label: "Major", steps: [0, 2, 4, 5, 7, 9, 11], parent: "major" },
  minor: { label: "Minor", steps: [0, 2, 3, 5, 7, 8, 10], parent: "minor" },
  majorPentatonic: { label: "Major pent", steps: [0, 2, 4, 7, 9], parent: "major" },
  minorPentatonic: { label: "Minor pent", steps: [0, 3, 5, 7, 10], parent: "minor" },
};

// The 8 keyboard keys for a scale, as semitones above the root.
export function keyboardPattern(scaleId) {
  const { steps } = scales[scaleId] || scales.major;
  return Array.from({ length: 8 }, (_, i) => steps[i % steps.length] + 12 * Math.floor(i / steps.length));
}

const parentSteps = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

// The seven chords built on each note of a key's major or minor scale
// (stacking every other scale note), with Roman numerals: upper case major,
// lower case minor, ° diminished. Pentatonic scales use their parent scale.
const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const numerals = ["I", "II", "III", "IV", "V", "VI", "VII"];

function diatonicChords(rootIndex, scaleId) {
  const steps = parentSteps[scales[scaleId]?.parent ?? scaleId] ?? parentSteps.major;
  return steps.map((step, degree) => {
    const third = (steps[(degree + 2) % 7] - step + 12) % 12;
    const fifth = (steps[(degree + 4) % 7] - step + 12) % 12;
    const quality = third === 4 ? "major" : fifth === 6 ? "diminished" : "minor";
    const name = noteNames[(rootIndex + step) % 12] + (quality === "minor" ? "m" : quality === "diminished" ? "°" : "");
    const numeral = quality === "major" ? numerals[degree] : numerals[degree].toLowerCase() + (quality === "diminished" ? "°" : "");
    return { numeral, name };
  });
}

export function chordsLine(rootIndex, scaleId) {
  return diatonicChords(rootIndex, scaleId)
    .map(({ numeral, name }) => `${numeral} ${name}`)
    .join(" · ");
}
