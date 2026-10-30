// Generated sounds for band parts. Every sound has a vibe: a point in a small
// trait space (bright, grit, space, width, motion) taken from a palette, which
// recipes turn into a patch for the part (bass, lead...). Sounds come out in
// the older sound format; the engine upgrades them (lib/upgrade.js).
import { buildPreset, createDefaultShapers, randomWaveShape } from "../lib/shapes.js";
import { createDrumSpec } from "./drums.js";
import { drumRecipe, recipeToSound } from "../lib/drumPatches.js";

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
// Band parts.

// A new sound for a band part ("bass" or "lead") in a palette's character
// (traits nudged a little each time), and its name.
export function createPartSound(role, paletteId, bpm) {
  const palette = palettes.find((item) => item.id === paletteId) ?? pick(palettes);
  const traits = Object.fromEntries(traitKeys.map((key) => [key, clamp(palette.traits[key] + rand(-0.15, 0.15), 0, 1)]));
  const sound = createBaseSound();
  recipes[role]({ sound, traits, envFit: 1, octaveShift: 0, pattern: { sustained: false } });
  applyTraits(sound, traits, { bpm, role });
  sound.tempo = bpm;
  return { sound, name: nameFor(sound, role, null) };
}

// A drum kit (kick, snare, clap, hat) in a palette's character.
export function createKit(paletteId) {
  const palette = palettes.find((item) => item.id === paletteId) ?? pick(palettes);
  const traits = Object.fromEntries(traitKeys.map((key) => [key, clamp(palette.traits[key] + rand(-0.15, 0.15), 0, 1)]));
  const kit = Object.fromEntries(["kick", "snare", "clap", "hat"].map((role) => [role, createDrumSpec(role, { traits, envFit: 1, octaveShift: 0, pattern: { notes: [{ midi: 36 }] } })]));
  return { engine: "machine", kit, name: `${kit.kick.noun}, ${kit.snare.noun}, ${kit.hat.noun}` };
}

// A small change to a sound: the filter, envelope, detune and levels each
// move a little, so the part keeps its character. Works on synth sounds too.
export function varySound(sound) {
  const next = JSON.parse(JSON.stringify(sound));
  const scale = (value, octaves, min, max) => (typeof value === "number" ? clamp(value * 2 ** rand(-octaves, octaves), min, max) : value);
  next.filterCutoff = scale(next.filterCutoff, 0.35, 40, 20000);
  next.filterResonance = scale(next.filterResonance, 0.25, 0.1, 30);
  next.attack = scale(next.attack, 0.3, 0.001, 4);
  next.decay = scale(next.decay, 0.3, 0.005, 4);
  next.release = scale(next.release, 0.3, 0.01, 6);
  if (typeof next.sustain === "number") next.sustain = clamp(next.sustain + rand(-0.1, 0.1), 0, 1);
  next.oscillators = (next.oscillators ?? []).map((osc) =>
    osc.enabled ? { ...osc, detune: clamp((osc.detune ?? 0) + rand(-4, 4), -100, 100), gain: clamp((osc.gain ?? 0.3) * 2 ** rand(-0.25, 0.25), 0, 1) } : osc,
  );
  return next;
}

// The same nudge for a kit: each drum's tuning-free numbers move up to about
// 12%, keeping its name and the kick's key.
const fixedDrumKeys = new Set(["midi", "end", "crushBits", "crushHold", "bursts", "level"]);
const unitDrumKeys = new Set(["metal", "shape", "sub", "air", "crack", "width"]);
export function varyKit({ engine, kit, name }) {
  if (engine === "synth") {
    const varied = Object.fromEntries(Object.entries(kit).map(([role, piece]) => [role, { ...piece, sound: varySound(piece.sound), level: null }]));
    return { engine, kit: varied, name: name.replace(/ \(varied\)$/, "") + " (varied)" };
  }
  const next = Object.fromEntries(
    Object.entries(kit).map(([role, spec]) => [
      role,
      Object.fromEntries(Object.entries(spec).map(([key, value]) => [key, typeof value === "number" && !fixedDrumKeys.has(key) ? (unitDrumKeys.has(key) ? clamp(value * rand(0.88, 1.12), 0, 1) : value * rand(0.88, 1.12)) : value])),
    ]),
  );
  // The kick's sweep start is relative to its (fixed) end note.
  if (next.kick) next.kick.start = Math.max(next.kick.start, next.kick.end * 2);
  return { engine: "machine", kit: next, name: `${next.kick.noun}, ${next.snare.noun}, ${next.hat.noun}` };
}

// A kit of synth drums (the synth's own drum recipes, lib/drumPatches): each
// piece is an ordinary sound, so it could be opened in the synth. The
// palette's grit picks how clean or dirty they come out.
const kitNames = { kick: "kick", snare: "snare", clap: "clap", hat: "hats" };
export function createSynthKit(paletteId, bpm = 120) {
  const palette = palettes.find((item) => item.id === paletteId) ?? pick(palettes);
  const mode = palette.traits.grit > 0.6 ? "industrial" : palette.traits.grit < 0.25 ? "clean" : "balanced";
  const kit = Object.fromEntries(Object.keys(kitNames).map((role) => [role, { kind: role, sound: recipeToSound(drumRecipe(role, mode), { tempo: bpm }), level: null }]));
  return { engine: "synth", kit, name: `synth drums (${mode})` };
}
