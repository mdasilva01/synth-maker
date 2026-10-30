// Phrase generators for auto-play. A phrase is a list of notes
// { start, length, midi } in beats (quarter notes), always 4 bars of 4/4.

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

// Chord roots per bar, as semitones above the key's root, with chord tones
// built from the parent major/minor scale.
const progressions = {
  major: [
    [0, 7, 9, 5], // I V vi IV
    [0, 9, 5, 7], // I vi IV V
    [0, 5, 7, 0], // I IV V I
  ],
  minor: [
    [0, 8, 3, 10], // i VI III VII
    [0, 5, 7, 0], // i iv v i
    [0, 10, 8, 7], // i VII VI v
  ],
};

const parentSteps = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

function chordTones(rootSemitone, parent) {
  const steps = parentSteps[parent];
  const index = steps.indexOf(rootSemitone % 12);
  if (index === -1) return [rootSemitone, rootSemitone + 4, rootSemitone + 7];
  return [0, 2, 4].map((offset) => {
    const step = index + offset;
    return steps[step % 7] + 12 * Math.floor(step / 7);
  });
}

// Bar rhythms in eighth notes (each sums to 8).
// One bar of rhythm in eighth notes (each adds up to 8), by note density.
// Sparse is half and whole notes, Normal mostly quarters, Busy eighths.
const rhythmSets = {
  sparse: {
    bars: [[8], [4, 4], [6, 2], [4, 2, 2], [2, 6]],
    cadences: [[8], [4, 4]],
  },
  normal: {
    bars: [[2, 2, 2, 2], [4, 2, 2], [2, 2, 4], [3, 1, 2, 2], [4, 4], [6, 2], [3, 3, 2], [2, 2, 2, 1, 1]],
    cadences: [[2, 2, 4], [4, 4], [3, 1, 4]],
  },
  busy: {
    bars: [[2, 2, 2, 2], [1, 1, 2, 2, 2], [3, 1, 2, 2], [2, 1, 1, 2, 2], [2, 2, 4], [1, 1, 1, 1, 2, 2], [3, 3, 2], [2, 2, 2, 1, 1]],
    cadences: [[2, 2, 4], [4, 4], [3, 1, 4], [2, 1, 1, 4]],
  },
};
export const noteDensities = [
  ["sparse", "Sparse"],
  ["normal", "Normal"],
  ["busy", "Busy"],
];

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function weightedStep() {
  const roll = Math.random();
  const size = roll < 0.6 ? 1 : roll < 0.7 ? 0 : roll < 0.9 ? 2 : 3 + Math.floor(Math.random() * 2);
  return Math.random() < 0.5 ? -size : size;
}

// A 4-bar melody: chord tones on strong beats, mostly stepwise motion in
// between, the first bar's rhythm echoed in bar 3, and a cadence on the root.
export function generateMelodyPhrase({ rootMidi, scaleId, progression: fixedProgression = null, density = "normal" }) {
  const { bars: rhythms, cadences: cadenceRhythms } = rhythmSets[density] || rhythmSets.normal;
  const scale = scales[scaleId] || scales.major;
  const { steps } = scale;
  // Callers with their own harmony can pass chord roots per bar.
  const progression = fixedProgression || pick(progressions[scale.parent]);
  const degreeToMidi = (degree) => rootMidi + 12 * Math.floor(degree / steps.length) + steps[((degree % steps.length) + steps.length) % steps.length];
  const minDegree = 0;
  const maxDegree = Math.round(steps.length * 1.6);

  // Scale degree closest to `from` whose pitch class is one of the chord tones.
  const nearestChordDegree = (from, tones) => {
    let best = from;
    let bestDistance = Infinity;
    for (let degree = minDegree; degree <= maxDegree; degree++) {
      const pitchClass = (degreeToMidi(degree) - rootMidi) % 12;
      if (tones.some((tone) => tone % 12 === pitchClass) && Math.abs(degree - from) < bestDistance) {
        best = degree;
        bestDistance = Math.abs(degree - from);
      }
    }
    return best;
  };

  const motif = pick(rhythms);
  const barRhythms = [motif, pick(rhythms), motif, pick(cadenceRhythms)];
  const notes = [];
  let degree = Math.round(steps.length * 0.6);

  barRhythms.forEach((rhythm, bar) => {
    const tones = chordTones(progression[bar], scale.parent);
    let position = 0;

    rhythm.forEach((eighths, index) => {
      const isLastNote = bar === 3 && index === rhythm.length - 1;
      const onStrongBeat = position % 4 === 0;

      if (isLastNote) {
        degree = degree > steps.length * 0.8 ? steps.length : 0;
      } else if (onStrongBeat) {
        degree = nearestChordDegree(degree, tones);
      } else {
        degree += weightedStep();
        if (degree < minDegree) degree = minDegree + 1;
        if (degree > maxDegree) degree = maxDegree - 1;
      }

      // Occasional rests on weak notes keep phrases from feeling like scales.
      const rest = !isLastNote && !onStrongBeat && Math.random() < 0.12;
      if (!rest) notes.push({ start: bar * 4 + position / 2, length: eighths / 2, midi: degreeToMidi(degree) });
      position += eighths;
    });
  });

  return notes;
}

// The root note repeated in a steady pulse: half notes (Sparse), quarters
// (Normal) or eighths (Busy).
export function generateRepeatPhrase({ rootMidi, density = "normal" }) {
  const subdivision = { sparse: 0.5, normal: 1, busy: 2 }[density] ?? 1;
  const step = 1 / subdivision;
  return Array.from({ length: 16 * subdivision }, (_, i) => ({ start: i * step, length: step, midi: rootMidi }));
}

// The seven chords built on each note of a key's major or minor scale
// (stacking every other scale note), with Roman numerals: upper case major,
// lower case minor, ° diminished. Pentatonic scales use their parent scale.
const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const numerals = ["I", "II", "III", "IV", "V", "VI", "VII"];

export function diatonicChords(rootIndex, scaleId) {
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

// Groove. Swing (0..1) delays the off-beat eighths and the in-between
// sixteenths; at 1 they land on the triplet, a full shuffle. Humanize (0..1)
// nudges each note up to 15 ms early or late and up to 20% softer or louder,
// as a player would.
export function swingBeats(beat, swing = 0) {
  const position = ((beat % 1) + 1) % 1;
  const near = (target) => Math.abs(position - target) < 1e-6;
  if (near(0.5)) return swing / 6;
  if (near(0.25) || near(0.75)) return swing / 12;
  return 0;
}

export function humanizeNote(humanize = 0) {
  // Two uniforms averaged: small nudges more likely than large ones.
  const spread = () => Math.random() + Math.random() - 1;
  return { offsetMs: humanize * 15 * spread(), velocity: 1 + humanize * 0.2 * spread() };
}
