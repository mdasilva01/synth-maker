// Song generator for the blind house/techno-pop game. Everything is rolled
// fresh each song; the only fixed things are the musical rules that keep a
// random result sounding intentional:
//   - harmony is a weighted random walk over the mode's chords (strong root
//     motion likelier, diminished chords rare), with a random harmonic rhythm
//   - every part is built from motifs arranged in a random form (A A A A',
//     A B A B', ...), so it repeats and varies like a real loop
//   - rhythms are drawn from step weights that blend on-beat and syncopated
//     feels by a random amount
//   - melodies follow a random contour, land on chord tones on strong beats,
//     fill leaps, and resolve at phrase ends
//   - velocities and micro-timing are humanized per part
// Conventional choices (four on the floor, offbeat hats, familiar
// progressions, stepwise hooks) are the likeliest outcome everywhere, but
// every unconventional path stays possible.
// A song is 4 bars of 16 steps. Notes are { step, length, midi, velocity }
// plus optional `nudge` (fraction of a step, for feel and ratchets) and
// `open` (open hats).
import { palettes } from "./sounds.js";

export const STEPS_PER_BAR = 16;
export const BARS = 4;
export const TOTAL_STEPS = STEPS_PER_BAR * BARS;

const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// Seven-note modes: their parent major/minor scale (for familiar
// progressions) and the scale indices of their pentatonic subset.
const modes = {
  major: { label: "Major", parent: "major", steps: [0, 2, 4, 5, 7, 9, 11], pentatonic: [0, 1, 2, 4, 5] },
  minor: { label: "Minor", parent: "minor", steps: [0, 2, 3, 5, 7, 8, 10], pentatonic: [0, 2, 3, 4, 6] },
  dorian: { label: "Dorian", parent: "minor", steps: [0, 2, 3, 5, 7, 9, 10], pentatonic: [0, 2, 3, 4, 6] },
  phrygian: { label: "Phrygian", parent: "minor", steps: [0, 1, 3, 5, 7, 8, 10], pentatonic: [0, 2, 3, 4, 6] },
  mixolydian: { label: "Mixolydian", parent: "major", steps: [0, 2, 4, 5, 7, 9, 10], pentatonic: [0, 1, 2, 4, 5] },
  lydian: { label: "Lydian", parent: "major", steps: [0, 2, 4, 6, 7, 9, 11], pentatonic: [0, 1, 2, 4, 5] },
};

// How strong each 16th of a bar is (downbeat strongest, then beat 3, 2 and 4).
const metric = [1, 0.15, 0.35, 0.15, 0.7, 0.15, 0.4, 0.15, 0.9, 0.15, 0.4, 0.15, 0.7, 0.15, 0.35, 0.2];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function randInt(min, max) {
  return Math.floor(rand(min, max + 1));
}

function chance(p) {
  return Math.random() < p;
}

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function pickWeighted(entries) {
  let roll = Math.random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// The midi note of `pitchClass` closest at or above `low`.
function placeInRegister(pitchClass, low) {
  return low + ((((pitchClass - low) % 12) + 12) % 12);
}

function nearest(options, target) {
  return options.reduce((best, option) => (Math.abs(option - target) < Math.abs(best - target) ? option : best), options[0]);
}

function pitchClassOf(midi, keyIndex) {
  return (((midi - keyIndex) % 12) + 12) % 12;
}

// ---------------------------------------------------------------------------
// Rhythm tools

// `pulses` hits spread as evenly as possible over `steps`, rotated.
function euclid(pulses, steps = 16, rotation = 0) {
  const hits = Array.from({ length: steps }, (_, i) => (i * pulses) % steps < pulses);
  return hits.map((_, i) => hits[(i + rotation + steps) % steps]);
}

// Random steps. `sync` 0 favors strong steps, 1 favors weak ones.
function randomSteps(density, sync, { min = 1, length = STEPS_PER_BAR } = {}) {
  const weight = (step) => lerp(metric[step % 16], 1 - metric[step % 16] * 0.8, sync);
  const steps = [];
  for (let step = 0; step < length; step++) {
    if (chance(clamp(density * weight(step) * 1.7, 0, 0.95))) steps.push(step);
  }
  // Top up from the likeliest steps so a sparse roll never comes out empty.
  const ranked = [...Array(length).keys()]
    .filter((step) => !steps.includes(step))
    .map((step) => ({ step, score: weight(step) + Math.random() * 0.3 }))
    .sort((a, b) => b.score - a.score);
  while (steps.length < min && ranked.length > 0) steps.push(ranked.shift().step);
  return steps.sort((a, b) => a - b);
}

// Forms over 4 bars. "A'" is a variation of A; new letters are new motifs.
const forms = [
  [["A", "A", "A", "A'"], 4],
  [["A", "B", "A", "B'"], 2.5],
  [["A", "A", "A", "A"], 1.2],
  [["A", "A'", "A", "A''"], 1.2],
  [["A", "A", "B", "A'"], 0.8],
  [["A", "A'", "B", "B'"], 0.4],
  [["A", "B", "A", "C"], 0.25],
];

// Builds 4 bars from one-bar motifs. `make()` returns a new motif (notes with
// in-bar steps); `vary(motif, amount)` returns a variation of one.
function arrange(make, vary, form = pickWeighted(forms)) {
  const motifs = {};
  return {
    form: form.join(" "),
    bars: form.map((label) => {
      const letter = label[0];
      if (!motifs[letter]) motifs[letter] = make();
      const primes = label.length - 1;
      return primes > 0 ? vary(motifs[letter], 0.25 * primes + rand(0, 0.2)) : motifs[letter];
    }),
  };
}

// A generic rhythmic variation: drop a few notes and add a few new ones,
// leaning toward the last beat (where fills live).
function varySteps(motif, amount, makeNote) {
  const kept = motif.filter(() => !chance(amount * 0.35));
  const taken = new Set(kept.map((note) => note.step));
  const additions = randInt(0, Math.round(1 + amount * 3));
  for (let i = 0; i < additions; i++) {
    const step = chance(0.5) ? randInt(12, 15) : randInt(0, 15);
    if (!taken.has(step)) {
      taken.add(step);
      kept.push(makeNote(step));
    }
  }
  return kept.sort((a, b) => a.step - b.step);
}

function humanize(velocity, amount = 0.08) {
  return clamp(velocity + rand(-amount, amount), 0.15, 1);
}

function flatten(bars, place) {
  const notes = [];
  bars.forEach((motif, bar) => {
    motif.forEach((note) => {
      const placed = place ? place(note, bar) : note;
      if (placed) notes.push({ ...placed, step: bar * STEPS_PER_BAR + note.step });
    });
  });
  return notes;
}

// ---------------------------------------------------------------------------
// Stage 0: seed

function rollSeed() {
  // lean: 0 = pop (chord changes, melody, bright) ... 1 = techno (vamps, loops, dark)
  const lean = Math.random();
  const energyAmount = Math.random();
  const energy = energyAmount < 0.3 ? "chill" : energyAmount < 0.72 ? "groove" : "peak";
  // Tempo: a band first (house tempos likeliest, with slower disco/downtempo
  // and faster techno both possible), then a spot inside it. Techno leans
  // faster, chill songs slower.
  const band = pickWeighted([
    [[98, 110], 0.12 + (energy === "chill" ? 0.1 : 0)],
    [[110, 120], 0.25 - lean * 0.08],
    [[120, 128], 0.35],
    [[128, 136], 0.18 + lean * 0.12],
    [[136, 145], 0.05 + lean * 0.06 + (energy === "peak" ? 0.04 : 0)],
  ]);
  const bpm = Math.round(rand(band[0], band[1]));
  const scaleId = pickWeighted([
    ["minor", 0.45 + lean * 0.15],
    ["major", 0.4 - lean * 0.25],
    ["dorian", 0.1 + lean * 0.06],
    ["mixolydian", 0.06],
    ["phrygian", 0.02 + lean * 0.05],
    ["lydian", 0.03],
  ]);

  // The palette is the song's shared sound character; techno leans darker
  // and grittier, pop brighter and cleaner.
  const palette = pickWeighted(palettes.map((item) => [item, Math.max(0.05, 1 - Math.abs(item.lean - lean) * 1.6)]));

  return {
    bpm,
    keyIndex: randInt(0, 11),
    scaleId,
    lean,
    energy,
    energyAmount,
    palette,
    swing: chance(0.45) ? 0 : rand(0, lean < 0.5 ? 0.12 : 0.06),
  };
}

// ---------------------------------------------------------------------------
// Stage 1: harmony

// A chord built in thirds from the mode, with optional color tones.
function buildChord(mode, degree, color) {
  const steps = modes[mode].steps;
  const at = (index) => steps[index % 7] + 12 * Math.floor(index / 7);
  let offsets = [0, 2, 4];
  if (color.sus) offsets = [0, color.sus === 2 ? 1 : 3, 4];
  if (color.seventh) offsets.push(6);
  if (color.ninth) offsets.push(8);
  const tones = offsets.map((offset) => at(degree + offset));
  return { degree, root: steps[degree], tones, diminished: at(degree + 4) - at(degree) === 6 };
}

// Random harmonic rhythm: how the 64 steps split into chord slots.
function rollSlotLengths(seed) {
  const count = seed.lean > 0.55 ? pickWeighted([[1, 0.3], [2, 0.4], [4, 0.3]]) : pickWeighted([[2, 0.1], [3, 0.05], [4, 0.7], [6, 0.08], [8, 0.07]]);
  const options = {
    1: [[64]],
    2: [[32, 32], [48, 16], [56, 8]],
    3: [[32, 16, 16], [16, 16, 32], [24, 24, 16]],
    4: [[16, 16, 16, 16], [16, 16, 16, 16], [16, 16, 16, 16], [16, 16, 24, 8], [24, 8, 24, 8], [8, 24, 8, 24]],
    6: [[16, 16, 8, 8, 8, 8], [8, 8, 16, 8, 8, 16], [16, 8, 8, 16, 8, 8]],
    8: [[8, 8, 8, 8, 8, 8, 8, 8], [12, 4, 12, 4, 12, 4, 12, 4]],
  };
  return pick(options[count]);
}

function rollHarmony(seed) {
  const mode = seed.scaleId;
  const family = chance(seed.lean) ? "techno" : "pop";
  const lengths = rollSlotLengths(seed);

  // Root motion weights by distance in scale steps (up a 4th / down a 5th
  // strongest, then thirds and steps).
  const motion = { 0: family === "techno" ? 1.4 : 0.25, 1: 1.3, 2: 1.1, 3: 2.6, 4: 2.2, 5: 1.6, 6: 1.3 };
  const probe = (degree) => buildChord(mode, degree, {});
  const familiar = (familiarProgressions[modes[mode].parent] ?? []).filter((degrees) => degrees.length === lengths.length && !degrees.some((degree) => probe(degree).diminished));
  if (familiar.length > 0 && chance(0.65)) return colorSlots(mode, family, lengths, pick(familiar));
  const degrees = [chance(0.55) ? 0 : pickWeighted([[0, 2], [5, 1.5], [3, 1.4], [6, 0.8], [1, 0.6], [4, 0.6]])];
  for (let i = 1; i < lengths.length; i++) {
    const from = degrees[i - 1];
    const last = i === lengths.length - 1;
    const options = [0, 1, 2, 3, 4, 5, 6].map((to) => {
      let weight = motion[(to - from + 7) % 7];
      if (probe(to).diminished) weight *= 0.12;
      if (to === 0) weight *= 1.3;
      // The last chord should lead back into the first.
      if (last) weight *= [1, 3, 4].includes((degrees[0] - to + 7) % 7) ? 2 : 0.6;
      return [to, weight];
    });
    degrees.push(pickWeighted(options));
  }

  return colorSlots(mode, family, lengths, degrees);
}

// Familiar loops (scale degrees, 0-based) in the shapes the harmonic rhythm
// produces. Modes borrow their parent's list.
const familiarProgressions = {
  minor: [[0, 5, 2, 6], [0, 6, 5, 6], [0, 3, 4, 0], [0, 5, 3, 4], [5, 6, 0, 0], [0, 3, 5, 6], [0, 6, 5, 4], [0, 3, 0, 3], [0, 5], [0, 3], [0, 6], [0]],
  major: [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4], [0, 3, 4, 3], [3, 4, 0, 0], [0, 3, 0, 4], [3, 0, 4, 5], [0, 3], [0, 4], [3, 4], [0]],
};

function colorSlots(mode, family, lengths, degrees) {
  const colorTaste = { seventh: family === "pop" ? rand(0.15, 0.6) : rand(0, 0.35), ninth: rand(0, 0.2), sus: rand(0, 0.12) };
  let start = 0;
  const slots = degrees.map((degree, i) => {
    const color = {
      seventh: chance(colorTaste.seventh),
      ninth: chance(colorTaste.ninth),
      sus: chance(colorTaste.sus) ? pick([2, 4]) : 0,
    };
    const slot = { ...buildChord(mode, degree, color), start, length: lengths[i] };
    start += lengths[i];
    return slot;
  });
  return { family, slots };
}

function slotAt(slots, step) {
  const wrapped = ((step % TOTAL_STEPS) + TOTAL_STEPS) % TOTAL_STEPS;
  return slots.find((slot) => wrapped >= slot.start && wrapped < slot.start + slot.length) ?? slots[0];
}

// The chord a note should use: the next chord when the note anticipates a
// change by a step or two ("pushes", a house staple).
function chordFor(slots, step, pushChance) {
  const current = slotAt(slots, step);
  const next = slotAt(slots, current.start + current.length);
  const untilChange = current.start + current.length - step;
  return next !== current && untilChange <= 2 && chance(pushChance) ? next : current;
}

// Voicings with smooth voice leading: each chord takes the inversion nearest
// the previous one (sometimes the second nearest, for movement).
function voiceSlots(slots, keyIndex, low, spread) {
  let previous = null;
  const center = (notes) => notes.reduce((sum, note) => sum + note, 0) / notes.length;
  return slots.map((slot) => {
    const base = slot.tones.map((tone) => placeInRegister(keyIndex + tone, low)).sort((a, b) => a - b);
    const options = base.map((_, inversion) => base.map((note, i) => (i < inversion ? note + 12 : note)).sort((a, b) => a - b));
    const ranked = previous ? [...options].sort((a, b) => Math.abs(center(a) - center(previous)) - Math.abs(center(b) - center(previous))) : options;
    let voicing = ranked[ranked.length > 1 && chance(0.2) ? 1 : 0];
    if (spread === "open" && voicing.length >= 3) voicing = [voicing[0], ...voicing.slice(2), voicing[1] + 12].sort((a, b) => a - b);
    if (spread === "doubled") voicing = [...voicing, voicing[0] + 12];
    previous = voicing;
    return voicing;
  });
}

// ---------------------------------------------------------------------------
// Stage 2: track set

export const roleInfo = {
  kick: { label: "Kick", kind: "drum", band: "sub" },
  clap: { label: "Clap", kind: "drum", band: "mid" },
  snare: { label: "Snare", kind: "drum", band: "mid" },
  hat: { label: "Hats", kind: "drum", band: "air" },
  perc: { label: "Perc", kind: "drum", band: "upper" },
  bass: { label: "Bass", kind: "melodic", band: "low" },
  chords: { label: "Chords", kind: "melodic", band: "mid" },
  pad: { label: "Pad", kind: "melodic", band: "lowmid" },
  lead: { label: "Lead", kind: "melodic", band: "high" },
  arp: { label: "Arp", kind: "melodic", band: "upper" },
};

function rollTrackSet(seed) {
  const level = seed.energyAmount;
  const roles = ["kick", "bass"];

  if (chance(0.85)) roles.push(chance(0.65 - seed.lean * 0.2) ? "clap" : "snare");
  if (chance(0.9)) roles.push("hat");
  if (chance(0.25 + level * 0.25 + seed.lean * 0.15)) roles.push("perc");

  // At least one harmonic part; techno leans toward pads, pop toward chords.
  const chords = chance(0.75 - seed.lean * 0.35);
  const pad = chance(0.3 + seed.lean * 0.35);
  if (chords) roles.push("chords");
  if (pad) roles.push("pad");
  if (!chords && !pad) roles.push(seed.lean < 0.5 ? "chords" : "pad");

  const lead = chance(0.7 - seed.lean * 0.4);
  if (lead) roles.push("lead");
  if (chance(0.25 + seed.lean * 0.3 + (lead ? -0.1 : 0.2))) roles.push("arp");

  return roles;
}

// ---------------------------------------------------------------------------
// Stage 3: patterns

const drumPitch = 60;

function kickPattern(seed, keyIndex) {
  const midi = placeInRegister(keyIndex, 33);
  const straight = chance(0.93 - seed.lean * 0.05);
  const pulses = straight ? null : euclid(pick([3, 4, 5]), 16, pick([0, 0, 2, 3]));
  const ghostChance = chance(0.6) ? 0 : rand(0, 0.25) * (0.5 + seed.energyAmount);
  const make = () => {
    const steps = straight ? [0, 4, 8, 12] : [...Array(16).keys()].filter((step) => pulses[step] || step === 0);
    const notes = steps.map((step) => ({ step, length: 2, midi, velocity: humanize(1, 0.04) }));
    [3, 7, 11, 14, 15].forEach((step) => {
      if (!steps.includes(step) && chance(ghostChance * 0.4)) notes.push({ step, length: 1, midi, velocity: rand(0.45, 0.7) });
    });
    return notes.sort((a, b) => a.step - b.step);
  };
  const vary = (motif, amount) => {
    const notes = motif.map((note) => ({ ...note }));
    // Bar-end variations: drop the last kick, or add a pickup.
    if (chance(0.35 * amount + 0.1)) return notes.filter((note) => note.step < 12);
    const step = pick([14, 15]);
    if (chance(0.5) && !notes.some((note) => note.step === step)) notes.push({ step, length: 1, midi, velocity: rand(0.55, 0.8) });
    return notes.sort((a, b) => a.step - b.step);
  };
  const { bars, form } = arrange(make, vary, pickWeighted([[["A", "A", "A", "A'"], 3], [["A", "A", "A", "A"], 1], [["A", "A'", "A", "A''"], 1]]));
  return { style: straight ? `four on the floor, ${form}` : `broken kick, ${form}`, notes: flatten(bars) };
}

function backbeatPattern(seed, role) {
  const halfTime = chance(0.05);
  const ghostDensity = chance(0.5) ? 0 : rand(0, 0.3) * (0.4 + seed.energyAmount);
  const flam = chance(0.1);
  const lateBeat = chance(0.15) ? rand(0.02, 0.06) : 0;
  const make = () => {
    const notes = (halfTime ? [8] : [4, 12]).map((step) => ({ step, length: 2, midi: drumPitch, velocity: humanize(0.95, 0.05), nudge: lateBeat }));
    [...Array(16).keys()]
      .filter((step) => metric[step] < 0.5)
      .forEach((step) => {
        if (chance(ghostDensity * 0.3)) notes.push({ step, length: 1, midi: drumPitch, velocity: rand(0.2, 0.42) });
      });
    if (flam) notes.push({ step: halfTime ? 7 : 11, length: 1, midi: drumPitch, velocity: rand(0.25, 0.4), nudge: 0.5 });
    return notes.sort((a, b) => a.step - b.step);
  };
  const vary = (motif, amount) => {
    const notes = varySteps(motif, amount * 0.6, (step) => ({ step, length: 1, midi: drumPitch, velocity: rand(0.25, 0.5) }));
    // A fill: a short roll into the next bar.
    if (chance(role === "snare" ? 0.55 : 0.35)) {
      const start = pick([12, 13, 14]);
      for (let step = start; step < 16; step++) {
        if (!notes.some((note) => note.step === step)) notes.push({ step, length: 1, midi: drumPitch, velocity: lerp(0.35, 0.85, (step - start) / 3) });
      }
    }
    return notes.sort((a, b) => a.step - b.step);
  };
  const { bars, form } = arrange(make, vary);
  return { style: `${halfTime ? "half-time" : "on 2 and 4"}${ghostDensity > 0.15 ? " with ghosts" : ""}, ${form}`, notes: flatten(bars) };
}

function hatPattern(seed) {
  const core = pickWeighted([
    ["offbeat", 0.6 - seed.energyAmount * 0.15],
    ["eighths", 0.22],
    ["sixteenths", 0.08 + seed.energyAmount * 0.25],
    ["euclid", 0.05],
  ]);
  const openMode = pickWeighted([["none", 1], ["offbeats", core === "offbeat" ? 2 : 0.6], ["few", 0.8]]);
  const extra = chance(0.5) ? 0 : rand(0, 0.3) * seed.energyAmount;
  const accents = euclid(pick([3, 4, 5, 6]), 16, randInt(0, 3));
  const pulses = euclid(randInt(5, 11), 16, randInt(0, 15));
  const push = rand(-0.03, 0.05);
  const make = () => {
    const base = {
      offbeat: [2, 6, 10, 14],
      eighths: [0, 2, 4, 6, 8, 10, 12, 14],
      sixteenths: [...Array(16).keys()],
      euclid: [...Array(16).keys()].filter((step) => pulses[step]),
    }[core];
    const steps = [...new Set([...base, ...[...Array(16).keys()].filter(() => chance(extra * 0.3))])].sort((a, b) => a - b);
    return steps.map((step) => {
      const open = openMode === "offbeats" ? step % 4 === 2 : openMode === "few" ? chance(0.08) : false;
      const accent = accents[step] || (core === "offbeat" && step % 4 === 2);
      return { step, length: open ? 2 : 1, midi: drumPitch, velocity: humanize(accent ? 0.9 : rand(0.4, 0.65)), open, nudge: push + rand(-0.02, 0.02) };
    });
  };
  const vary = (motif, amount) => {
    const notes = varySteps(motif, amount, (step) => ({ step, length: 1, midi: drumPitch, velocity: rand(0.35, 0.6), nudge: push }));
    // Ratchet: a quick double hit half a step later.
    if (chance(0.25)) notes.push({ step: pick([13, 14, 15, 7]), length: 0.5, midi: drumPitch, velocity: rand(0.35, 0.55), nudge: 0.5 });
    return notes.sort((a, b) => a.step - b.step);
  };
  const { bars, form } = arrange(make, vary);
  const notes = flatten(bars);
  const openShare = notes.filter((note) => note.open).length / Math.max(1, notes.length);
  return { style: `${core} hats${openMode !== "none" ? " with opens" : ""}, ${form}`, notes, open: openShare > 0.3 };
}

function percPattern() {
  const pitches = [0, 0, 0, 0, pick([5, 7, -5]), pick([12, 7, 3]), pick([-7, 2, 10])];
  // Classic figures most of the time: clave, tresillo, offbeat 16ths.
  const classics = [[0, 3, 6, 10, 12], [0, 3, 6, 8, 11, 14], [3, 7, 11, 15], [2, 5, 10, 13], [6, 14], [0, 3, 6, 9, 12]];
  const make = () => {
    if (chance(0.55)) return pick(classics).map((step) => ({ step, length: 1, midi: drumPitch + pick(pitches), velocity: humanize(rand(0.6, 0.9)), nudge: rand(-0.02, 0.02) }));
    const pulses = chance(0.6) ? euclid(randInt(3, 7), 16, randInt(0, 15)) : null;
    const steps = pulses ? [...Array(16).keys()].filter((step) => pulses[step]) : randomSteps(rand(0.2, 0.45), rand(0.5, 1), { min: 3 });
    return steps.map((step) => ({ step, length: 1, midi: drumPitch + pick(pitches), velocity: humanize(rand(0.55, 0.9)), nudge: rand(-0.03, 0.03) }));
  };
  const vary = (motif, amount) => varySteps(motif, amount, (step) => ({ step, length: 1, midi: drumPitch + pick(pitches), velocity: rand(0.45, 0.8) }));
  const { bars, form } = arrange(make, vary);
  return { style: `syncopated, ${form}`, notes: flatten(bars) };
}

function bassPattern(seed, slots, keyIndex, kickSteps) {
  const style = pickWeighted([
    ["offbeat", 0.5 - seed.lean * 0.15],
    ["rolling", 0.08 + seed.lean * 0.3],
    ["syncopated", 0.16],
    ["pulse", 0.1],
    ["sustained", 0.06 + (seed.energy === "chill" ? 0.12 : 0)],
  ]);
  const low = randInt(28, 35);
  const avoidKick = rand(0.4, 1);
  const density = rand(0.25, 0.45);
  const sync = rand(0.4, 0.85);
  const gate = rand(0.6, 1);
  const tasteOctave = rand(0, 0.25);
  const tasteFifth = rand(0, 0.12);
  const pushChance = rand(0, 0.35);
  const kinds = () => pickWeighted([["root", 1.2], ["octave", tasteOctave], ["fifth", tasteFifth], ["tone", 0.04], ["approach", 0.05]]);

  if (style === "sustained") {
    const notes = slots.map((slot) => ({ step: slot.start, length: slot.length, midi: placeInRegister(keyIndex + slot.root, low), velocity: humanize(0.95, 0.04) }));
    return { style: "sustained roots", notes, sustained: true };
  }

  const make = () => {
    let steps;
    if (style === "offbeat") steps = [...new Set([2, 6, 10, 14, ...randomSteps(0.12, 1, { min: 0 }).filter((step) => step % 2 === 1)])];
    else if (style === "rolling") steps = [...Array(16).keys()].filter((step) => step % 4 !== 0 && !chance(0.15));
    else if (style === "pulse") steps = [0, 2, 4, 6, 8, 10, 12, 14].filter((step) => !(kickSteps.has(step) && chance(avoidKick)));
    else steps = randomSteps(density, sync, { min: 3 }).filter((step) => !(kickSteps.has(step) && chance(avoidKick)));
    steps.sort((a, b) => a - b);
    if (steps.length === 0) steps = [2, 10];
    return steps.map((step, i) => {
      const gap = (steps[i + 1] ?? 16) - step;
      return { step, length: Math.max(0.5, Math.min(gap, 4) * gate), kind: i === 0 ? "root" : kinds(), velocity: humanize(metric[step] > 0.5 ? 0.95 : 0.8) };
    });
  };
  const vary = (motif, amount) => varySteps(motif, amount, (step) => ({ step, length: 1, kind: kinds(), velocity: rand(0.7, 0.9) }));
  const { bars, form } = arrange(make, vary);

  const scale = modes[seed.scaleId].steps;
  const notes = flatten(bars, (note, bar) => {
    const chord = chordFor(slots, bar * STEPS_PER_BAR + note.step, pushChance);
    const root = placeInRegister(keyIndex + chord.root, low);
    let midi = root;
    if (note.kind === "octave") midi = root + 12;
    if (note.kind === "fifth") midi = root + (chord.tones[2] - chord.tones[0]);
    if (note.kind === "tone") midi = root + pick(chord.tones) - chord.tones[0];
    if (note.kind === "approach") {
      // A scale step toward the next chord's root.
      const next = slotAt(slots, chord.start + chord.length);
      const target = placeInRegister(keyIndex + next.root, low);
      const scalePitches = scale.flatMap((s) => [placeInRegister(keyIndex + s, low - 3), placeInRegister(keyIndex + s, low - 3) + 12]);
      midi = nearest(scalePitches.filter((p) => p !== target), target + pick([-1, 1]));
    }
    return { length: note.length, midi, velocity: note.velocity };
  });
  return { style: `${style} bass, ${form}`, notes };
}

function chordPattern(seed, slots, keyIndex, busyLead) {
  const style = pickWeighted([
    ["stabs", 0.5 + seed.lean * 0.15],
    ["sustained", 0.25],
    ["offbeat", 0.2],
    ["chops", 0.03 + seed.energyAmount * 0.06],
  ]);
  const voicings = voiceSlots(slots, keyIndex, randInt(55, 62), pickWeighted([["close", 2], ["open", 1], ["doubled", 0.6]]));
  const density = rand(0.15, 0.4) * (busyLead ? 0.8 : 1);
  const sync = rand(0.55, 1);
  const gate = rand(0.4, 1);
  const pushChance = style === "stabs" ? rand(0.2, 0.7) : rand(0, 0.25);
  // House stab rhythms; random ones stay possible.
  const stabRhythms = [[3, 6, 11, 14], [2, 6, 10, 14], [0, 3, 6, 10, 12], [2, 5, 8, 11, 14], [0, 6, 12], [3, 10], [0, 3, 8, 11], [2, 7, 10, 15], [0, 3, 6, 11, 14]];

  if (style === "sustained") {
    const reattack = chance(0.35);
    const notes = [];
    slots.forEach((slot, i) => {
      const hits = reattack && slot.length >= 16 ? [0, slot.length / 2 + pick([0, 2, -2])] : [0];
      hits.forEach((offset, h) => {
        const length = (hits[h + 1] ?? slot.length) - offset;
        voicings[i].forEach((midi) => notes.push({ step: slot.start + offset, length, midi, velocity: humanize(0.8, 0.05) }));
      });
    });
    return { style: `held chords${reattack ? " with re-hits" : ""}`, notes, sustained: true };
  }

  const make = () => {
    let steps;
    if (style === "offbeat") steps = chance(0.5) ? [2, 6, 10, 14] : [2, 6, 10, 14].filter(() => !chance(0.25));
    else if (style === "chops") steps = randomSteps(rand(0.35, 0.6), rand(0.3, 0.8), { min: 5 });
    else if (chance(0.6)) steps = pick(stabRhythms);
    else steps = randomSteps(density, sync, { min: 2 });
    if (steps.length === 0) steps = [2, 10];
    return steps.map((step, i) => {
      const gap = (steps[i + 1] ?? 16) - step;
      const length = style === "chops" ? Math.max(0.5, gate * 0.8) : Math.max(0.5, Math.min(gap, 3) * gate);
      return { step, length, velocity: humanize(metric[step] > 0.5 ? 0.85 : 0.75) };
    });
  };
  const vary = (motif, amount) => varySteps(motif, amount, (step) => ({ step, length: Math.max(0.5, gate * 1.5), velocity: rand(0.65, 0.85) }));
  const { bars, form } = arrange(make, vary);

  const notes = [];
  bars.forEach((motif, bar) => {
    motif.forEach((note) => {
      const absolute = bar * STEPS_PER_BAR + note.step;
      const chord = chordFor(slots, absolute, pushChance);
      voicings[slots.indexOf(chord)].forEach((midi) => notes.push({ step: absolute, length: note.length, midi, velocity: note.velocity }));
    });
  });
  return { style: `${style}, ${form}`, notes };
}

function padPattern(seed, slots, keyIndex) {
  const voicing = pickWeighted([["open", 2], ["cluster", 1], ["high", 0.7], ["fifths", 0.6]]);
  const rhythm = pickWeighted([["hold", 3], ["bars", 1], ["halves", 0.6]]);
  const low = randInt(46, 53);
  const notes = [];
  slots.forEach((slot) => {
    const root = placeInRegister(keyIndex + slot.root, low);
    const tone = (index) => root + slot.tones[index % slot.tones.length] - slot.tones[0] + 12 * Math.floor(index / slot.tones.length);
    const chord = {
      open: [root, root + 7, root + 12, tone(1) + 12],
      cluster: [tone(0) + 12, tone(1) + 12, tone(2) + 12, tone(3) + 12],
      high: [tone(1) + 12, tone(2) + 12, tone(0) + 24],
      fifths: [root, root + 7, root + 14],
    }[voicing];
    const every = rhythm === "hold" ? slot.length : rhythm === "bars" ? Math.min(16, slot.length) : Math.min(8, slot.length);
    for (let offset = 0; offset < slot.length; offset += every) {
      chord.forEach((midi) => notes.push({ step: slot.start + offset, length: Math.min(every, slot.length - offset), midi, velocity: humanize(0.75, 0.05) }));
    }
  });
  const rhythmName = { hold: "held", bars: "each bar", halves: "half notes" }[rhythm];
  return { style: `${voicing} pad, ${rhythmName}`, notes, sustained: rhythm !== "halves" };
}

// Contours: a target height over a phrase, t in 0..1 -> -1..1.
const contours = {
  rise: () => (t) => t * 2 - 1,
  fall: () => (t) => 1 - t * 2,
  arch: () => (t) => Math.sin(Math.PI * t) * 2 - 1,
  valley: () => (t) => 1 - Math.sin(Math.PI * t) * 2,
  wave: () => {
    const cycles = pick([1, 1.5, 2, 3]);
    const phase = rand(0, Math.PI * 2);
    return (t) => Math.sin(Math.PI * 2 * cycles * t + phase);
  },
  zigzag: () => {
    const cycles = pick([2, 3, 4]);
    return (t) => Math.abs(((t * cycles) % 1) * 4 - 2) - 1;
  },
  drop: () => {
    const at = rand(0.4, 0.75);
    const high = rand(0.4, 0.9);
    return (t) => (t < at ? high : -0.7);
  },
  walk: () => {
    const points = [rand(-0.5, 0.5)];
    for (let i = 1; i <= 8; i++) points.push(clamp(points[i - 1] + rand(-0.6, 0.6), -1, 1));
    return (t) => {
      const x = t * 8;
      const i = Math.min(7, Math.floor(x));
      return lerp(points[i], points[i + 1], x - i);
    };
  },
};

function rollContour() {
  const name = pick(Object.keys(contours));
  return { name, at: contours[name]() };
}

// Most leads are hooks; some are freer contour melodies.
function leadPattern(seed, slots, keyIndex, busyChords) {
  return chance(0.75) ? hookMelody(seed, slots, keyIndex, busyChords) : freeMelody(seed, slots, keyIndex, busyChords);
}

function leadScale(seed, keyIndex, pentatonicChance) {
  const mode = modes[seed.scaleId];
  const pool = chance(pentatonicChance) ? mode.pentatonic.map((i) => mode.steps[i]) : mode.steps;
  const pitches = [];
  for (let midi = 48; midi <= 100; midi++) if (pool.includes(pitchClassOf(midi, keyIndex))) pitches.push(midi);
  return pitches;
}

// A conventional hook: a one-bar motif on the 8th-note grid (the odd 16th
// pickup aside) that moves mostly by step, repeated across the bars in a loop
// form, either holding its pitches or following the chords. Strong beats sit
// on chord tones and the phrase comes home at the end.
function hookMelody(seed, slots, keyIndex, busyChords) {
  const scalePitches = leadScale(seed, keyIndex, 0.45);
  const isChordTone = (midi, chord) => chord.tones.some((tone) => pitchClassOf(midi - tone, keyIndex) === 0);
  const center = randInt(66, 74);
  const density = rand(0.3, 0.6) * (busyChords ? 0.8 : 1);
  const sync = rand(0.1, 0.55);
  const gate = rand(0.55, 1);
  const followChords = chance(0.55);
  const contour = rollContour();
  const moves = [[0, 0.14], [1, 0.3], [-1, 0.3], [2, 0.1], [-2, 0.1], [3, 0.03], [-3, 0.03]];

  const makeMotif = () => {
    let steps = randomSteps(density, sync, { min: 3 }).filter((step) => step % 2 === 0 || chance(0.25));
    if (steps.length < 3) steps = pick([[0, 4, 8, 10], [2, 6, 10, 14], [0, 3, 6, 10], [0, 2, 4, 8]]);
    let degree = 0;
    return steps.map((step, i) => {
      if (i > 0) {
        let move = pickWeighted(moves);
        // Lean the direction toward the contour's slope.
        const slope = contour.at(Math.min(1, (step + 1) / 16)) - contour.at(steps[i - 1] / 16);
        if (move !== 0 && Math.sign(move) !== Math.sign(slope) && chance(0.4)) move = -move;
        degree = clamp(degree + move, -4, 5);
      }
      const gap = (steps[i + 1] ?? 16) - step;
      return { step, degree, length: Math.max(1, gap * gate) };
    });
  };
  // A variation keeps the rhythm and reworks the ending (or drops a note).
  const varyMotif = (motif, amount) => {
    const notes = motif.map((note) => ({ ...note }));
    const changes = Math.max(1, Math.round(amount * 2));
    for (let i = Math.max(1, notes.length - changes); i < notes.length; i++) notes[i].degree = clamp(notes[i - 1].degree + pick([-1, 1, -2, 0, 2]), -4, 5);
    if (notes.length > 3 && chance(amount * 0.4)) notes.splice(randInt(1, notes.length - 2), 1);
    return notes;
  };
  const { bars } = arrange(makeMotif, varyMotif, pickWeighted([[["A", "A'", "A", "B"], 2], [["A", "A", "A", "A'"], 2], [["A", "B", "A", "B'"], 2], [["A", "A'", "B", "A'"], 1], [["A", "B", "C", "A'"], 0.3]]));

  const notes = [];
  let anchor = null;
  let previous = null;
  bars.forEach((motif, bar) => {
    const chord = slotAt(slots, bar * STEPS_PER_BAR);
    const chordPitches = scalePitches.filter((midi) => isChordTone(midi, chord));
    // The motif hangs from a chord tone: fixed for the loop, or moving to the
    // nearest chord tone of each bar's chord.
    if (anchor === null || followChords) anchor = nearest(chordPitches.length ? chordPitches : scalePitches, anchor ?? center);
    const anchorIndex = Math.max(0, scalePitches.indexOf(anchor));
    motif.forEach((note, i) => {
      const step = bar * STEPS_PER_BAR + note.step;
      const here = slotAt(slots, step);
      let midi = scalePitches[clamp(anchorIndex + note.degree, 0, scalePitches.length - 1)];
      if (metric[note.step] >= 0.7 && !isChordTone(midi, here)) {
        const tones = scalePitches.filter((candidate) => isChordTone(candidate, here) && Math.abs(candidate - midi) <= 3);
        if (tones.length) midi = nearest(tones, midi);
      }
      // Fold big leaps back toward the last note.
      if (previous !== null && Math.abs(midi - previous) > 7) midi += midi > previous ? -12 : 12;
      const last = bar === BARS - 1 && i === motif.length - 1;
      let length = note.length;
      if (last) {
        // Come home: the tonic if the chord has it, else the chord's root.
        const homes = scalePitches.filter((candidate) => pitchClassOf(candidate, keyIndex) === 0 && isChordTone(candidate, here));
        const roots = scalePitches.filter((candidate) => pitchClassOf(candidate - here.tones[0], keyIndex) === 0);
        midi = nearest(homes.length ? homes : roots.length ? roots : [midi], midi);
        length = Math.max(length, STEPS_PER_BAR - note.step);
      }
      notes.push({ step, length: Math.min(length, TOTAL_STEPS - step), midi, velocity: humanize(metric[note.step] >= 0.7 ? 0.9 : 0.75) });
      previous = midi;
    });
  });
  return { style: "hook melody", notes };
}

function freeMelody(seed, slots, keyIndex, busyChords) {
  const mode = modes[seed.scaleId];
  const pool = chance(0.4) ? mode.pentatonic.map((i) => mode.steps[i]) : mode.steps;
  const scalePitches = [];
  for (let midi = 48; midi <= 100; midi++) if (pool.includes(pitchClassOf(midi, keyIndex))) scalePitches.push(midi);
  const center = randInt(65, 75);
  const span = rand(4, 8);
  const density = rand(0.18, 0.5) * (busyChords ? 0.75 : 1);
  const sync = rand(0.15, 0.9);
  const repeatChance = rand(0, 0.25);
  const maxLeap = randInt(5, 9);

  // One 2-bar phrase rhythm (32 steps), often with a breath at the end.
  const makeRhythm = () => {
    const breath = chance(0.6) ? randInt(2, 6) : 0;
    const steps = randomSteps(density, sync, { min: 4, length: 32 - breath });
    return steps.map((step, i) => {
      const gap = (steps[i + 1] ?? 32) - step;
      return { step, length: chance(0.3) ? 1 : Math.max(1, Math.min(gap, randInt(1, 6))) };
    });
  };

  const isChordTone = (midi, chord, tones = chord.tones) => tones.some((tone) => pitchClassOf(midi - tone, keyIndex) === 0);

  const realize = (rhythm, contour, shift, phraseStart, resolve) => {
    let previous = null;
    let lastMove = 0;
    return rhythm.map((note, index) => {
      const absolute = phraseStart + note.step;
      const chord = slotAt(slots, absolute);
      const strong = metric[note.step % 16] >= 0.7 || note.length >= 4;
      const final = resolve && index === rhythm.length - 1;
      const target = center + shift + span * contour.at(note.step / 32);
      let options = scalePitches;
      if (strong) options = scalePitches.filter((midi) => isChordTone(midi, chord));
      // Phrase ends land on the chord's root or third.
      if (final) options = scalePitches.filter((midi) => isChordTone(midi, chord, chord.tones.slice(0, 2)));
      if (options.length === 0) options = scalePitches;
      let midi = nearest(options, target);
      if (previous !== null) {
        if (!final && chance(repeatChance)) midi = previous;
        // Big leaps get pulled in, and a leap is followed by a step back.
        if (Math.abs(midi - previous) > maxLeap) midi = nearest(options, previous + Math.sign(midi - previous) * maxLeap * 0.7);
        if (!final && Math.abs(lastMove) > 4 && Math.sign(midi - previous) === Math.sign(lastMove)) midi = nearest(scalePitches, previous - Math.sign(lastMove) * 2);
        lastMove = midi - previous;
      }
      previous = midi;
      const length = final ? Math.max(note.length, randInt(3, 6)) : note.length;
      return { step: absolute, length: Math.min(length, 64 - absolute), midi, velocity: humanize(strong ? 0.9 : 0.72) };
    });
  };

  const rhythmA = makeRhythm();
  const contourA = rollContour();
  const call = realize(rhythmA, contourA, 0, 0, false);
  const form = pickWeighted([["A A'", 2], ["A B", 1.2], ["A A", 0.5]]);
  let response;
  let contourB = contourA;
  if (form === "A B") {
    contourB = rollContour();
    response = realize(makeRhythm(), contourB, pick([-3, 0, 2]), 32, true);
  } else {
    // A': the same rhythm lightly varied, the contour shifted, a resolved end.
    const varied = form === "A A" ? rhythmA : rhythmA.filter(() => !chance(0.15)).concat(chance(0.5) ? [{ step: randInt(24, 29), length: 2 }] : []);
    const rhythm = [...new Map(varied.map((note) => [note.step, note])).values()].sort((a, b) => a.step - b.step);
    response = realize(rhythm, contourA, form === "A A" ? 0 : pick([-4, -2, 2, 3]), 32, true);
  }
  const shape = contourB === contourA ? contourA.name : `${contourA.name}/${contourB.name}`;
  return { style: `${shape} melody, ${form}`, notes: [...call, ...response] };
}

function arpPattern(seed, slots, keyIndex, busyLead) {
  const voicings = voiceSlots(slots, keyIndex, randInt(62, 69), "close");
  const octaves = pickWeighted([[1, 1.5], [2, 2], [3, 0.3]]);
  const order = pickWeighted([["up", 3], ["updown", 2], ["riff", 1.2], ["down", 1], ["downup", 1], ["pinky", 0.8], ["converge", 0.4]]);
  const rate = pickWeighted([[1, 0.6], [2, 0.32], [3, 0.08]]);
  const gate = rand(0.45, 1);
  const mask = chance(0.15) ? euclid(randInt(7, 13), 16, randInt(0, 15)) : null;
  const accents = euclid(randInt(3, 5), 16, randInt(0, 3));
  const resetEachBar = chance(0.5);
  const riff = Array.from({ length: randInt(3, 8) }, () => Math.random());

  const sequenceFor = (tones) => {
    const n = tones.length;
    if (order === "up") return tones;
    if (order === "down") return [...tones].reverse();
    if (order === "updown") return [...tones, ...tones.slice(1, -1).reverse()];
    if (order === "downup") return [...[...tones].reverse(), ...tones.slice(1, -1)];
    if (order === "pinky") return tones.slice(0, -1).flatMap((tone) => [tone, tones[n - 1]]);
    if (order === "converge") return tones.map((_, i) => (i % 2 ? tones[n - 1 - Math.floor(i / 2)] : tones[Math.floor(i / 2)]));
    // A random figure, scaled to however many tones this chord has.
    return riff.map((value) => tones[Math.floor(value * n)]);
  };

  const notes = [];
  let index = 0;
  for (let step = 0; step < TOTAL_STEPS; step += rate) {
    const local = step % STEPS_PER_BAR;
    if (resetEachBar && local < rate) index = 0;
    const chord = slotAt(slots, step);
    const voicing = voicings[slots.indexOf(chord)];
    const tones = [];
    for (let octave = 0; octave < octaves; octave++) voicing.forEach((midi) => tones.push(midi + 12 * octave));
    const sequence = sequenceFor(tones);
    const midi = sequence[index % sequence.length];
    index++;
    if (mask && !mask[local]) continue;
    if (busyLead && chance(0.2)) continue;
    notes.push({ step, length: Math.max(0.4, rate * gate), midi, velocity: humanize(accents[local] ? 0.9 : 0.62) });
  }

  const rateName = { 1: "16ths", 2: "8ths", 3: "dotted 8ths" }[rate];
  return { style: `${order} ${rateName}${mask ? ", gated" : ""}`, notes };
}

// ---------------------------------------------------------------------------

export function generateSong() {
  const seed = rollSeed();
  const harmony = rollHarmony(seed);
  const roles = rollTrackSet(seed);
  const hasLead = roles.includes("lead");

  const patterns = {};
  patterns.kick = kickPattern(seed, seed.keyIndex);
  const kickSteps = new Set(patterns.kick.notes.filter((note) => note.step < STEPS_PER_BAR).map((note) => note.step));
  if (roles.includes("clap")) patterns.clap = backbeatPattern(seed, "clap");
  if (roles.includes("snare")) patterns.snare = backbeatPattern(seed, "snare");
  if (roles.includes("hat")) patterns.hat = hatPattern(seed);
  if (roles.includes("perc")) patterns.perc = percPattern();
  patterns.bass = bassPattern(seed, harmony.slots, seed.keyIndex, kickSteps);
  if (roles.includes("chords")) patterns.chords = chordPattern(seed, harmony.slots, seed.keyIndex, hasLead);
  if (roles.includes("pad")) patterns.pad = padPattern(seed, harmony.slots, seed.keyIndex);
  if (hasLead) patterns.lead = leadPattern(seed, harmony.slots, seed.keyIndex, Boolean(patterns.chords && !patterns.chords.sustained));
  if (roles.includes("arp")) patterns.arp = arpPattern(seed, harmony.slots, seed.keyIndex, hasLead);

  const order = ["kick", "clap", "snare", "hat", "perc", "bass", "chords", "pad", "lead", "arp"];
  const tracks = order
    .filter((role) => patterns[role])
    .map((role) => ({ id: role, role, ...roleInfo[role], pattern: patterns[role] }));

  return {
    ...seed,
    keyName: noteNames[seed.keyIndex],
    scaleLabel: modes[seed.scaleId].label,
    family: harmony.family,
    chords: harmony.slots,
    // Sidechain pump depth: deeper with more energy and a more techno lean.
    pump: clamp(0.25 + seed.energyAmount * 0.25 + seed.lean * 0.15 + rand(-0.05, 0.05), 0.2, 0.7),
    tracks,
  };
}
