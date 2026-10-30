// Band styles: fixed 4-bar loops (16 steps a bar) for drums, bass and lead.
// Drums are step strings ("x" hit, "o" open hat, "." rest), the same every
// bar unless a 4-bar string is given. Bass and lead notes are written
// against each bar's chord: `tone` counts scale steps up from the chord's
// root (0 root, 2 third, 4 fifth, 7 octave), so every style plays in any
// key and scale.

export const stepsPerBar = 16;
export const bars = 4;
export const totalSteps = stepsPerBar * bars;

const scaleSteps = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

export const bandScales = [
  ["major", "Major"],
  ["minor", "Minor"],
];

export const bandStyles = [
  {
    id: "house",
    label: "House",
    note: "four-on-the-floor kick, offbeat bass and open hats",
    progression: [0, 5, 3, 4],
    drums: {
      kick: "x...x...x...x...",
      clap: "....x.......x...",
      hat: "x.o.x.o.x.o.x.o.",
    },
    bass: [[2, 2, 0], [6, 2, 0], [10, 2, 0], [14, 2, 7]],
    lead: [
      [[0, 3, 4], [4, 2, 2], [8, 3, 4], [12, 4, 7]],
      [[0, 3, 4], [4, 2, 2], [8, 3, 4], [12, 2, 2], [14, 2, 0]],
      [[0, 3, 4], [4, 2, 2], [8, 3, 4], [12, 4, 7]],
      [[0, 4, 4], [4, 4, 2], [8, 8, 0]],
    ],
  },
  {
    id: "synthpop",
    label: "Synthpop",
    note: "driving eighth-note bass under a singable lead",
    progression: [0, 4, 5, 3],
    drums: {
      kick: "x.......x.x.....",
      snare: "....x.......x...",
      hat: "x.x.x.x.x.x.x.x.",
    },
    bass: [[0, 2, 0], [2, 2, 0], [4, 2, 7], [6, 2, 0], [8, 2, 0], [10, 2, 0], [12, 2, 7], [14, 2, 4]],
    lead: [
      [[0, 4, 4], [4, 4, 2], [8, 2, 0], [10, 2, 2], [12, 4, 4]],
      [[0, 6, 2], [6, 2, 0], [8, 8, 4]],
      [[0, 4, 4], [4, 4, 2], [8, 2, 0], [10, 2, 2], [12, 4, 7]],
      [[0, 6, 4], [6, 2, 2], [8, 8, 0]],
    ],
  },
  {
    id: "hiphop",
    label: "Hip-hop",
    note: "laid-back kick and snare with long bass notes",
    progression: [0, 3, 5, 4],
    drums: {
      kick: "x.....x...x.....",
      snare: "....x.......x...",
      hat: "x.x.x.x.x.x.x.xx",
    },
    bass: [[0, 6, 0], [10, 4, 0], [14, 2, 4]],
    lead: [
      [[0, 6, 4], [8, 2, 2], [10, 6, 0]],
      [[2, 4, 2], [8, 8, 4]],
      [[0, 6, 4], [8, 2, 2], [10, 6, 7]],
      [[0, 4, 4], [4, 4, 2], [8, 8, 0]],
    ],
  },
  {
    id: "techno",
    label: "Techno",
    note: "relentless kick, rolling sixteenth bass and short stabs",
    progression: [0, 0, 5, 6],
    drums: {
      kick: "x...x...x...x...",
      clap: "....x.......x...",
      hat: "..o...o...o...o.",
    },
    bass: [[1, 1, 0], [2, 1, 0], [3, 1, 0], [5, 1, 0], [6, 1, 0], [7, 1, 0], [9, 1, 0], [10, 1, 0], [11, 1, 0], [13, 1, 0], [14, 1, 7], [15, 1, 0]],
    lead: [
      [[0, 1, 0], [3, 1, 0], [6, 1, 2], [10, 1, 0], [12, 2, 4]],
      [[0, 1, 0], [3, 1, 0], [6, 1, 2], [10, 1, 4], [12, 2, 2]],
      [[0, 1, 0], [3, 1, 0], [6, 1, 2], [10, 1, 0], [12, 2, 4]],
      [[0, 1, 4], [3, 1, 2], [6, 1, 0], [8, 4, 0]],
    ],
  },
];

// The MIDI note `tone` scale steps above scale degree `degree`, from a root.
function scaleNote(rootMidi, scale, degree) {
  const steps = scaleSteps[scale] ?? scaleSteps.major;
  return rootMidi + 12 * Math.floor(degree / steps.length) + steps[((degree % steps.length) + steps.length) % steps.length];
}

// Every event of one loop: { part, step, length, midi } for bass and lead,
// { part: "drums", step, drum, open } for drums.
export function buildLoop(style, { keyRoot, scale }) {
  const events = [];
  const rootFor = (octave) => keyRoot + 12 * (octave + 1);

  Object.entries(style.drums).forEach(([drum, pattern]) => {
    for (let bar = 0; bar < bars; bar++) {
      const steps = pattern.length > stepsPerBar ? pattern.slice(bar * stepsPerBar, (bar + 1) * stepsPerBar) : pattern;
      [...steps].forEach((mark, step) => {
        if (mark === "x" || mark === "o") events.push({ part: "drums", step: bar * stepsPerBar + step, drum, open: mark === "o" });
      });
    }
  });

  style.progression.forEach((chordDegree, bar) => {
    style.bass.forEach(([step, length, tone]) => {
      events.push({ part: "bass", step: bar * stepsPerBar + step, length, midi: scaleNote(rootFor(2), scale, chordDegree + tone) });
    });
    style.lead[bar].forEach(([step, length, tone]) => {
      events.push({ part: "lead", step: bar * stepsPerBar + step, length, midi: scaleNote(rootFor(4), scale, chordDegree + tone) });
    });
  });

  return events.sort((a, b) => a.step - b.step);
}
