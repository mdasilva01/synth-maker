// Sound candidates for song tracks. Every candidate has a vibe: a point in a
// small trait space (bright, grit, space, width, motion). The song has a
// palette in the same space; a candidate's fit to the song is built from
//   - palette distance (does it share the song's character?)
//   - envelope fit (does its shape suit the part, e.g. short tails on stabs?)
//   - register fit (does it sit in its own range or crowd a neighbor's?)
// Each track gets three candidates made on purpose as one best fit, one
// middling, and one clash, shuffled, with honest descriptive names.
import { buildPreset, createDefaultShapers, randomWaveShape } from "../lib/shapes.js";
import { createDrumSpec } from "./drums.js";

const traitKeys = ["bright", "grit", "space", "width", "motion"];

export const palettes = [
  { id: "glassy", label: "Glassy pop", lean: 0.15, traits: { bright: 0.85, grit: 0.1, space: 0.65, width: 0.7, motion: 0.35 } },
  { id: "disco", label: "Warm disco", lean: 0.25, traits: { bright: 0.5, grit: 0.2, space: 0.4, width: 0.5, motion: 0.3 } },
  { id: "dreamy", label: "Dreamy deep house", lean: 0.45, traits: { bright: 0.35, grit: 0.1, space: 0.85, width: 0.8, motion: 0.55 } },
  { id: "rave", label: "Neon rave", lean: 0.6, traits: { bright: 0.85, grit: 0.6, space: 0.45, width: 0.65, motion: 0.75 } },
  { id: "minimal", label: "Dark minimal", lean: 0.8, traits: { bright: 0.2, grit: 0.4, space: 0.5, width: 0.3, motion: 0.4 } },
  { id: "warehouse", label: "Gritty warehouse", lean: 0.9, traits: { bright: 0.5, grit: 0.9, space: 0.3, width: 0.3, motion: 0.6 } },
];

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function pick(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function traitDistance(a, b) {
  return Math.sqrt(traitKeys.reduce((sum, key) => sum + (a[key] - b[key]) ** 2, 0) / traitKeys.length);
}

// ---------------------------------------------------------------------------
// Base sound: every field the voice engine reads, set to neutral.

const oscillatorDefaults = { unison: 1, unisonSpread: 20, mod: "none", modAmount: 2, modRatio: 1, morph: 0, morphType: "square" };

function oscillator(id, overrides = {}) {
  return { id, enabled: false, type: "sine", octave: 0, detune: 0, gain: 0.3, phase: 0, ...oscillatorDefaults, ...overrides };
}

export function createBaseSound() {
  return {
    oscillators: Array.from({ length: 8 }, (_, i) => oscillator(i + 1)),
    attack: 0.005,
    decay: 0.2,
    sustain: 0.7,
    release: 0.2,
    filterType: "lowpass",
    filterCutoff: 8000,
    filterResonance: 0.7,
    filterEnvelopeAmount: 0,
    filterAttack: 0.005,
    filterDecay: 0.2,
    filterSustain: 0.5,
    filterRelease: 0.2,
    filterDrive: 0,
    filterVowel: 0,
    filter2Enabled: false,
    filter2Type: "highpass",
    filter2Cutoff: 120,
    filter2Resonance: 0.7,
    filter2Routing: "serial",
    lfoTarget: "off",
    lfoRate: 1,
    lfoDepth: 0,
    noiseEnabled: false,
    noiseLevel: 0,
    drive: 0,
    distortionType: "softClip",
    bitcrushEnabled: false,
    bitcrushBits: 16,
    bitcrushAmount: 0,
    ringModEnabled: false,
    ringModRate: 48,
    ringModMix: 0,
    toneCutoff: 16000,
    toneResonance: 0.7,
    chorusEnabled: false,
    chorusMix: 0,
    chorusRate: 0.8,
    chorusDepthMs: 4,
    delayEnabled: false,
    delayTime: 0.25,
    delayFeedback: 0,
    delayMix: 0,
    reverbEnabled: false,
    reverbDecay: 1.2,
    reverbMix: 0,
    shapers: createDefaultShapers(),
    synthType: "lead",
    synthSpace: "room",
    tempo: 124,
    tempoEpoch: 0,
  };
}

// ---------------------------------------------------------------------------
// Shared trait -> parameter mapping, applied after a role recipe.

function applyTraits(sound, traits, { bpm, role }) {
  const percussive = ["kick", "clap", "snare", "hat", "perc"].includes(role);

  // Grit: drive, harder clipping, crush at the extreme.
  sound.drive = clamp(traits.grit * (role === "kick" ? 0.5 : 0.7), 0, 0.85);
  sound.distortionType = traits.grit > 0.7 ? pick(["hardClip", "fuzz", "asymmetric"]) : traits.grit > 0.4 ? "asymmetric" : "softClip";
  if (traits.grit > 0.78 && role !== "kick") {
    sound.bitcrushEnabled = true;
    sound.bitcrushBits = Math.round(rand(6, 10));
    sound.bitcrushAmount = rand(0.15, 0.45);
  }

  // Brightness: tone filter and the filter's base cutoff.
  sound.toneCutoff = clamp(2500 + traits.bright * 13000, 1500, 16000);
  sound.filterCutoff = clamp(sound.filterCutoff * (0.45 + traits.bright * 1.1), 60, 16000);

  // Space: reverb and (for melodic parts) a tempo-synced delay.
  const spaceScale = percussive ? (role === "clap" || role === "snare" ? 0.5 : 0.25) : role === "bass" ? 0.15 : 1;
  sound.reverbEnabled = traits.space * spaceScale > 0.08;
  sound.reverbMix = clamp(traits.space * 0.45 * spaceScale, 0, 0.5);
  sound.reverbDecay = clamp(0.5 + traits.space * 3.5, 0.3, 5);
  if (!percussive && role !== "bass" && traits.space > 0.55) {
    sound.delayEnabled = true;
    sound.delayTime = (60 / bpm) * 0.75; // dotted eighth
    sound.delayFeedback = 0.2 + traits.space * 0.3;
    sound.delayMix = clamp((traits.space - 0.4) * 0.35, 0, 0.3);
  }

  // Width: unison and chorus on melodic parts.
  if (!percussive && role !== "bass") {
    const voices = traits.width > 0.75 ? 5 : traits.width > 0.45 ? 3 : 1;
    sound.oscillators = sound.oscillators.map((osc) => (osc.enabled ? { ...osc, unison: voices, unisonSpread: Math.round(10 + traits.width * 25) } : osc));
    sound.chorusEnabled = traits.width > 0.55;
    sound.chorusMix = clamp((traits.width - 0.4) * 0.6, 0, 0.35);
  }

  // Motion: one or two random tempo-synced shapers (sweeps, gates, pans,
  // morphs, pitch wobbles), more and deeper as motion rises.
  if (!percussive && traits.motion > 0.35) {
    const shapers = createDefaultShapers();
    const count = traits.motion > 0.7 && Math.random() < 0.5 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const target = pick(role === "bass" ? ["filter", "filter", "amp", "drive"] : ["filter", "filter", "amp", "pan", "morph", "pitch"]);
      const depthRange = { filter: [0.5, 2.5], amp: [25, 70], pan: [30, 80], morph: [40, 100], pitch: [0.15, 0.5], drive: [3, 10] }[target];
      shapers[i + 1] = {
        ...shapers[i + 1],
        enabled: true,
        target,
        mode: "loop",
        sync: true,
        division: pick(target === "amp" ? ["1/16", "1/8", "1/8T", "1/16T", "1/8D"] : ["1/1", "1/2", "1/4", "1/4D", "1/8", "1/8D"]),
        depth: rand(depthRange[0], depthRange[1]) * (0.6 + traits.motion * 0.6),
        shape: buildPreset(pick(target === "amp" ? ["gate", "square", "rampDown", "random"] : ["sine", "triangle", "rampDown", "rampUp", "random"])),
      };
    }
    sound.shapers = shapers;
  }
}

// ---------------------------------------------------------------------------
// Melodic patches, built from scratch for every candidate: a random stack of
// oscillators (any waveform, including random drawn ones), random detune,
// FM, sync and morph, a random filter, and random modulation. Each role only
// sets the bounds that keep the part playable (a bass keeps a solid
// fundamental, a pad stays soft-edged) and the envelope its part needs.
// `envFit` 1 = shaped for the part; 0 = wrong for it (tails that smear stabs,
// a slow swell on a pluck part). `octaveShift` moves the sound out of its
// range (register clash).

const waveTypes = ["sine", "triangle", "saw", "square", "draw"];

function randInt(min, max) {
  return Math.floor(rand(min, max + 1));
}

function chance(p) {
  return Math.random() < p;
}

function logRand(min, max) {
  return min * (max / min) ** Math.random();
}

function pickWeighted(entries) {
  let roll = Math.random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [value, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

// Waveform odds follow brightness: dark sounds lean sine/triangle, bright ones saw/square.
function rollWave(traits, soft = false) {
  const bright = soft ? traits.bright * 0.6 : traits.bright;
  return pickWeighted([
    ["sine", 1.2 - bright],
    ["triangle", 1 - bright * 0.6],
    ["saw", 0.3 + bright],
    ["square", 0.3 + bright * 0.7],
    ["draw", 0.35],
  ]);
}

const roleBounds = {
  bass: { voices: [1, 3], octaves: [[0, 3], [1, 1], [-1, 0.2]], cutoff: [250, 2500], resonance: [0.7, 14], envAmount: [0, 5000], detune: 18, anchor: true },
  chords: { voices: [1, 3], octaves: [[0, 3], [1, 1]], cutoff: [900, 8000], resonance: [0.7, 8], envAmount: [0, 5000], detune: 14 },
  pad: { voices: [2, 4], octaves: [[0, 3], [1, 1.2], [-1, 0.5]], cutoff: [500, 5000], resonance: [0.5, 4], envAmount: [0, 1500], detune: 22, soft: true },
  lead: { voices: [1, 3], octaves: [[0, 3], [1, 0.8], [-1, 0.4]], cutoff: [1500, 9000], resonance: [0.7, 8], envAmount: [0, 4000], detune: 12 },
  arp: { voices: [1, 2], octaves: [[0, 3], [1, 0.8]], cutoff: [1000, 9000], resonance: [0.7, 12], envAmount: [0, 5000], detune: 8 },
};

function buildPatch(sound, role, traits, octaveShift) {
  const bounds = roleBounds[role];
  const count = randInt(bounds.voices[0], bounds.voices[1]);
  const fmChance = 0.12 + traits.grit * 0.25 + traits.bright * 0.1;
  const syncChance = role === "lead" || role === "bass" ? 0.06 + traits.grit * 0.2 : 0.04;
  const gains = Array.from({ length: count }, (_, i) => (i === 0 ? 1 : rand(0.2, 0.9)));
  const total = gains.reduce((sum, gain) => sum + gain, 0);

  for (let i = 0; i < count; i++) {
    // A bass keeps a solid fundamental: its first voice is a sine or triangle at pitch.
    const anchor = bounds.anchor && i === 0 && chance(0.7);
    const type = anchor ? pick(["sine", "triangle"]) : rollWave(traits, bounds.soft);
    const spec = {
      type,
      octave: (anchor || i === 0 ? 0 : pickWeighted(bounds.octaves)) + octaveShift,
      gain: (0.55 * gains[i]) / total,
      detune: i === 0 ? 0 : rand(-bounds.detune, bounds.detune),
      phase: randInt(0, 359),
    };
    if (type === "draw") spec.wave = randomWaveShape({ jagged: traits.grit > 0.6 && chance(0.5) });
    if (!anchor && chance(fmChance)) Object.assign(spec, { mod: "fm", modRatio: pick([0.5, 1, 1, 2, 2, 3, 4]), modAmount: rand(0.3, role === "pad" ? 1.2 : 3) });
    else if (!anchor && type !== "sine" && chance(syncChance)) Object.assign(spec, { mod: "sync", modAmount: rand(1.3, 3.5) });
    if (!anchor && chance(0.15)) Object.assign(spec, { morph: rand(0.2, 0.8), morphType: pick(waveTypes.filter((wave) => wave !== type && wave !== "draw")) });
    sound.oscillators[i] = oscillator(i + 1, { enabled: true, ...spec });
  }

  // Filter: mostly lowpass, sometimes something stranger.
  sound.filterType = pickWeighted([["lowpass", 4], ["bandpass", 0.5], ["formant", role === "bass" ? 0.2 : 0.8], ["highpass", role === "bass" ? 0 : 0.2]]);
  sound.filterCutoff = sound.filterType === "highpass" ? logRand(150, 600) : logRand(bounds.cutoff[0], bounds.cutoff[1]);
  sound.filterResonance = sound.filterType === "formant" ? rand(1, 4) : logRand(bounds.resonance[0], bounds.resonance[1]);
  sound.filterVowel = rand(0, 4);
  sound.filterEnvelopeAmount = chance(0.7) ? rand(bounds.envAmount[0], bounds.envAmount[1]) : 0;
  sound.filterAttack = chance(0.8) ? rand(0.001, 0.01) : rand(0.05, 0.4);
  sound.filterDecay = logRand(0.05, 0.6);
  sound.filterSustain = rand(0, 0.6);
  if (chance(0.15)) {
    sound.filter2Enabled = true;
    sound.filter2Type = pick(["highpass", "bandpass", "lowpass"]);
    sound.filter2Cutoff = sound.filter2Type === "highpass" ? logRand(80, 500) : logRand(1500, 9000);
    sound.filter2Resonance = rand(0.5, 4);
    sound.filter2Routing = pick(["serial", "parallel"]);
  }
  if (role === "bass" && chance(0.3)) sound.glide = rand(0.03, 0.1);
  if (role === "lead" && chance(0.35)) {
    sound.lfoTarget = "pitch";
    sound.lfoRate = rand(4, 6.5);
    sound.lfoDepth = rand(6, 20);
  }
}

// A plain name for what was rolled: its most telling feature plus the part.
function nameFor(sound, role, pattern) {
  const oscs = sound.oscillators.filter((osc) => osc.enabled);
  const has = (test) => oscs.some(test);
  const base = { bass: "bass", chords: pattern?.sustained ? "chords" : "stab", pad: "pad", lead: "lead", arp: "arp" }[role];
  const sawCount = oscs.filter((osc) => osc.type === "saw").length;
  let feature;
  if (has((osc) => osc.mod === "fm")) feature = has((osc) => osc.modRatio >= 3) ? "bell" : "FM";
  else if (has((osc) => osc.mod === "sync")) feature = "sync";
  else if (sound.filterType === "formant") feature = "vowel";
  else if (sound.filterType === "lowpass" && sound.filterResonance > 8 && sound.filterEnvelopeAmount > 1500) feature = "acid";
  else if (has((osc) => osc.type === "draw")) feature = "drawn-wave";
  else if (sawCount >= 2) feature = role === "bass" ? "reese" : "supersaw";
  else if (has((osc) => osc.morph > 0)) feature = "morphing";
  else if (oscs.every((osc) => osc.type === "sine" || osc.type === "triangle")) feature = oscs.length > 1 && new Set(oscs.map((osc) => osc.octave)).size > 1 ? "organ" : "soft";
  else if (has((osc) => osc.type === "square")) feature = "square";
  else feature = "saw";
  return `${feature} ${base}`;
}

const recipes = {
  bass({ sound, traits, envFit, octaveShift, pattern }) {
    sound.synthType = "bass";
    const sustained = Boolean(pattern.sustained);
    sound.attack = rand(0.001, 0.006);
    // Short parts want short notes; a sustained bass wants to hold.
    const shortShape = { decay: rand(0.1, 0.3), sustain: rand(0.15, 0.55), release: rand(0.04, 0.12) };
    const longShape = { decay: rand(0.3, 0.6), sustain: rand(0.7, 0.95), release: rand(0.15, 0.35) };
    const shape = envFit > 0.5 ? (sustained ? longShape : shortShape) : sustained ? { decay: 0.08, sustain: 0, release: 0.05 } : { decay: 0.6, sustain: 0.9, release: 0.9 };
    Object.assign(sound, shape);
    buildPatch(sound, "bass", traits, octaveShift);
  },
  chords({ sound, traits, envFit, octaveShift, pattern }) {
    sound.synthType = "pluck";
    const sustained = Boolean(pattern.sustained);
    const fitting = sustained ? { attack: rand(0.005, 0.06), decay: rand(0.3, 0.6), sustain: rand(0.55, 0.85), release: rand(0.25, 0.5) } : { attack: rand(0.001, 0.006), decay: rand(0.1, 0.3), sustain: rand(0, 0.3), release: rand(0.06, 0.18) };
    const wrong = sustained ? { attack: 0.002, decay: 0.08, sustain: 0, release: 0.05 } : { attack: 0.002, decay: 0.8, sustain: 0.8, release: 1.4 };
    Object.assign(sound, envFit > 0.5 ? fitting : wrong);
    buildPatch(sound, "chords", traits, octaveShift);
  },
  pad({ sound, traits, envFit, octaveShift }) {
    sound.synthType = "pad";
    Object.assign(sound, envFit > 0.5 ? { attack: rand(0.15, 0.8), decay: rand(0.4, 1), sustain: rand(0.6, 0.9), release: rand(0.6, 1.6) } : { attack: 0.002, decay: 0.1, sustain: 0, release: 0.05 });
    buildPatch(sound, "pad", traits, octaveShift);
  },
  lead({ sound, traits, envFit, octaveShift }) {
    sound.synthType = "lead";
    Object.assign(sound, envFit > 0.5 ? { attack: rand(0.002, 0.03), decay: rand(0.1, 0.35), sustain: rand(0.4, 0.8), release: rand(0.1, 0.3) } : { attack: 0.35, decay: 0.6, sustain: 0.8, release: 1.4 });
    buildPatch(sound, "lead", traits, octaveShift);
  },
  arp({ sound, traits, envFit, octaveShift }) {
    sound.synthType = "pluck";
    Object.assign(sound, envFit > 0.5 ? { attack: rand(0.001, 0.005), decay: rand(0.05, 0.2), sustain: rand(0, 0.15), release: rand(0.04, 0.12) } : { attack: 0.2, decay: 0.6, sustain: 0.8, release: 1 });
    buildPatch(sound, "arp", traits, octaveShift);
  },
};

// ---------------------------------------------------------------------------
// Names: two honest descriptors from the strongest traits plus what the
// sound is, and an envelope word when the envelope is the notable thing.

const descriptors = {
  bright: ["Dark", "Bright"],
  grit: ["Clean", "Gritty"],
  space: ["Dry", "Spacious"],
  width: ["Narrow", "Wide"],
  motion: ["Steady", "Moving"],
};

function describe(traits, role, sound, takenWords, noun) {
  const ranked = traitKeys
    .map((key) => ({ key, strength: Math.abs(traits[key] - 0.5), word: descriptors[key][traits[key] > 0.5 ? 1 : 0] }))
    .sort((a, b) => b.strength - a.strength);
  // Lead with a descriptor no other candidate on this track has used.
  const fresh = ranked.filter((item) => !takenWords.has(item.word));
  const words = [...fresh, ...ranked.filter((item) => takenWords.has(item.word))].slice(0, 2).map((item) => item.word);
  words.forEach((word) => takenWords.add(word));
  const longTail = sound.drum ? sound.drum.longTail : sound.release > 0.6 && !["pad"].includes(role);
  const slowSwell = sound.attack > 0.15 && role !== "pad";
  const envelopeWord = longTail ? "long-tail" : slowSwell ? "swelling" : null;
  return {
    name: `${[...words, ...(envelopeWord ? [envelopeWord] : [])].join(", ").toLowerCase()} ${noun}`.replace(/^./, (c) => c.toUpperCase()),
    chips: [...words, ...(envelopeWord ? [envelopeWord] : [])],
  };
}

// ---------------------------------------------------------------------------
// Candidates

const tierRecipes = {
  best: { traitSpread: 0.07, envFit: 1, octaveShift: 0 },
  middle: { traitSpread: null, envFit: () => (Math.random() < 0.5 ? 1 : 0.4), octaveShift: () => (Math.random() < 0.3 ? 1 : 0) },
  clash: { traitSpread: null, envFit: 0, octaveShift: () => (Math.random() < 0.5 ? 1 : -1) },
};

function tierTraits(palette, tier) {
  const base = palette.traits;
  if (tier === "clash") {
    // Mostly the palette's opposite, so it pulls against the song.
    return Object.fromEntries(traitKeys.map((key) => [key, clamp(0.85 * (1 - base[key]) + 0.15 * Math.random(), 0, 1)]));
  }
  const spread = tierRecipes[tier].traitSpread;
  if (tier === "middle") {
    // Two traits move clearly across the middle so this reads as its own
    // character; the rest stay near the palette.
    const moved = shuffle(traitKeys).slice(0, 2);
    return Object.fromEntries(
      traitKeys.map((key) => {
        if (!moved.includes(key)) return [key, clamp(base[key] + rand(-0.08, 0.08), 0, 1)];
        const direction = base[key] > 0.5 ? -1 : 1;
        return [key, clamp(base[key] + direction * rand(0.35, 0.5), 0, 1)];
      })
    );
  }
  return Object.fromEntries(traitKeys.map((key) => [key, clamp(base[key] + rand(-spread, spread), 0, 1)]));
}

function resolve(value) {
  return typeof value === "function" ? value() : value;
}

// Raw fit for a candidate: closeness to the palette, envelope fit, register fit.
function rawFit({ traits, envFit, octaveShift }, palette) {
  const paletteFit = 1 - Math.min(1, traitDistance(traits, palette.traits) / 0.75);
  const registerFit = octaveShift === 0 ? 1 : 0;
  return 0.55 * paletteFit + 0.25 * envFit + 0.2 * registerFit;
}

const drumRoles = ["kick", "clap", "snare", "hat", "perc"];

export function createCandidates(song, track) {
  const takenWords = new Set();
  const drum = drumRoles.includes(track.role);
  const candidates = ["best", "middle", "clash"].map((tier) => {
    const recipe = tierRecipes[tier];
    const traits = tierTraits(song.palette, tier);
    const envFit = resolve(recipe.envFit);
    // Unpitched drums have no register to move, so their clash is all character and envelope.
    const octaveShift = ["clap", "snare", "hat"].includes(track.role) ? 0 : resolve(recipe.octaveShift);
    const sound = createBaseSound();
    sound.synthType = track.role;
    if (!drum) recipes[track.role]({ sound, traits, envFit, octaveShift, pattern: track.pattern });
    applyTraits(sound, traits, { bpm: song.bpm, role: track.role });
    sound.tempo = song.bpm;
    // Drums play from the drum machine.
    if (drum) sound.drum = createDrumSpec(track.role, { traits, envFit, octaveShift, pattern: track.pattern });
    const noun = drum ? sound.drum.noun : nameFor(sound, track.role, track.pattern);

    return { tier, traits, envFit, octaveShift, sound, ...describe(traits, track.role, sound, takenWords, noun), raw: rawFit({ traits, envFit, octaveShift }, song.palette) };
  });

  // Normalize so this track's best candidate is exactly 1 and its clash exactly 0.
  const best = candidates.find((candidate) => candidate.tier === "best").raw;
  const worst = candidates.find((candidate) => candidate.tier === "clash").raw;
  candidates.forEach((candidate) => {
    candidate.fit = candidate.tier === "best" ? 1 : candidate.tier === "clash" ? 0 : clamp((candidate.raw - worst) / Math.max(best - worst, 1e-6), 0.15, 0.85);
  });

  return shuffle(candidates);
}
