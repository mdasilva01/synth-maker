// The synth's fixed lists (wave types, filter types, randomizer options,
// lock groups, note names) and the starting patch: what Reset goes back to
// and what the patch store starts from. Moved out of App.jsx unchanged.

import { createDefaultModal } from "./modal.js";
import { createDefaultRoutes } from "./modulation.js";
import { createDefaultSample } from "./sampleTables.js";

export const waveTypes = ["sine", "saw", "square", "triangle", "draw", "table"];
export const filterTypes = ["lowpass", "highpass", "bandpass", "formant", "comb"];
export const filter2Types = ["lowpass", "highpass", "bandpass", "notch"];
export const vowelLabels = ["A", "E", "I", "O", "U"];
export const fmRatios = [0.5, 1, 1.5, 2, 3, 4];
export const voiceModes = ["poly", "mono", "legato"];
export const distortionTypes = ["softClip", "hardClip", "foldback", "asymmetric", "fuzz"];
export const randomizeModes = [
  { id: "balanced", label: "Balanced", note: "playable range with a mix of clean and dirty FX" },
  { id: "clean", label: "Clean", note: "fewer layers, lower drive, effects often stay subtle or off" },
  { id: "industrial", label: "Industrial", note: "more oscillators, noise, crush, ring mod, and reverb" },
];
export const synthTypeOptions = [
  { id: "lead", label: "Lead", note: "bright, present, playable melodic synth" },
  { id: "pad", label: "Pad", note: "wide sustained tone with slower movement" },
  { id: "bass", label: "Bass", note: "low, tight, weight-forward patch" },
  { id: "pluck", label: "Pluck", note: "short struck synth for riffs and arps" },
  { id: "kick", label: "Kick", note: "short low transient with pitch drop energy" },
  { id: "snare", label: "Snare", note: "noise-forward mid hit with quick body" },
  { id: "clap", label: "Clap", note: "bright noisy snap with a short room tail" },
  { id: "hat", label: "Hat", note: "tight high metallic/noise percussion" },
  { id: "cymbal", label: "Cymbal", note: "long bright metallic wash" },
  { id: "tom", label: "Tom", note: "pitched drum body with a falling hit" },
  { id: "rim", label: "Rim", note: "short woody click with narrow tone" },
  { id: "perc", label: "Perc", note: "compact synthetic percussion hit" },
  { id: "fx", label: "FX", note: "risers, downlifters, impacts, zaps and drones, each playing its own length" },
];
export const characterOptions = [
  { id: "neutral", label: "Neutral", note: "keeps the type profile close to center" },
  { id: "metallic", label: "Metallic", note: "ring mod, resonance, foldback, and bright tone" },
  { id: "dreamy", label: "Dreamy", note: "chorus, reverb, delay, and slow movement" },
  { id: "dark", label: "Dark", note: "lower cutoff, softer top end, heavier body" },
  { id: "bright", label: "Bright", note: "higher cutoff and sharper presence" },
  { id: "gritty", label: "Gritty", note: "drive, bitcrush, noise, and rough edges" },
  { id: "hollow", label: "Hollow", note: "bandpass/narrower tone with nasal resonance" },
  { id: "buzzy", label: "Buzzy", note: "saw/square harmonics with lively high-end fizz" },
  { id: "thick", label: "Thick", note: "more body, width, detune, and stronger fundamentals" },
  { id: "warm", label: "Warm", note: "rounded top end with soft saturation" },
  { id: "glassy", label: "Glassy", note: "clear highs, light body, and shimmering space" },
];
export const motionOptions = [
  { id: "still", label: "Still", note: "stable tone with little modulation" },
  { id: "subtle", label: "Subtle", note: "slow gentle motion" },
  { id: "pulse", label: "Pulse", note: "rhythmic filter movement" },
  { id: "wobble", label: "Wobble", note: "stronger filter or pitch movement" },
  { id: "vibrato", label: "Vibrato", note: "pitch-centered modulation" },
  { id: "chaotic", label: "Chaotic", note: "fast, wide, unstable motion" },
];
export const spaceOptions = [
  { id: "dry", label: "Dry", note: "close and immediate" },
  { id: "room", label: "Room", note: "small space with short reverb" },
  { id: "slap", label: "Slap", note: "short delay without a big wash" },
  { id: "wide", label: "Wide", note: "chorus width and moderate space" },
  { id: "scattered", label: "Scattered", note: "oscillators spread left/right across the stereo field" },
  { id: "echo", label: "Echo", note: "audible delay repeats" },
];
export const transientOptions = [
  { id: "soft", label: "Soft", note: "rounded attack and smoother onset" },
  { id: "pick", label: "Pick", note: "quick decay and low sustain" },
  { id: "punch", label: "Punch", note: "fast attack with solid body" },
  { id: "click", label: "Click", note: "sharp front edge" },
  { id: "snap", label: "Snap", note: "crisp percussion transient" },
  { id: "smear", label: "Smear", note: "longer release and less definition" },
];
export const densityOptions = [
  { id: "lean", label: "Lean", note: "few active oscillators and cleaner layer math" },
  { id: "focused", label: "Focused", note: "two or three core oscillators with light support" },
  { id: "layered", label: "Layered", note: "balanced stack with room for extra color layers" },
  { id: "unison", label: "Unison", note: "many close layers detuned around one coherent pitch center" },
  { id: "stacked", label: "Stacked", note: "more active oscillators with controlled gain" },
  { id: "swarm", label: "Swarm", note: "many detuned layers for wide animated density" },
];
export const registerOptions = [
  { id: "low", label: "Low", note: "bass-weighted octave choices" },
  { id: "mid", label: "Mid", note: "keeps octave choices near the type profile" },
  { id: "high", label: "High", note: "brighter upper-octave generation" },
  { id: "spread", label: "Spread", note: "spreads layers across low, mid, and high octaves" },
];
export const randomizeAxisLocks = [
  { key: "macro-type", label: "Type" },
  { key: "macro-character", label: "Character" },
  { key: "macro-motion", label: "Motion" },
  { key: "macro-space", label: "Space" },
];
export const effectLockKeys = ["group-ott", "group-texture", "group-crush", "group-ring", "group-chorus", "group-delay", "group-reverb"];
// Sections that show as one panel but keep separate locks for Randomize.
export const voiceLockKeys = ["group-voice", "group-envelope"];
export const modulationLockKeys = ["group-modulators", "group-routing"];
// The locks each group's padlock sets at once.
export const sourceLockKeys = ["group-oscillators", "group-noise", "group-object", "group-sample"];
export const shapingLockKeys = [...voiceLockKeys, "group-filter", ...modulationLockKeys];
export const noiseFilterTypes = [["lowpass", "Low"], ["bandpass", "Band"], ["highpass", "High"]];
export const noiseSnaps = [["off", "Off"], ["snare", "Snare"], ["clap", "Clap"]];
// 1.41 (about the square root of 2) is inharmonic: the metallic clang of hats.
export const ringRatios = [0.5, 1, 1.41, 1.5, 2, 2.5, 3, 4, 5, 6, 8];

export const chromaticNotes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
// Every key, black keys spelled as sharps. The value is what the note maths
// reads (C#); the label is how the menu shows it (C♯).
export const rootOptions = [
  ["C", "C"],
  ["C#", "C♯"],
  ["D", "D"],
  ["D#", "D♯"],
  ["E", "E"],
  ["F", "F"],
  ["F#", "F♯"],
  ["G", "G"],
  ["G#", "G♯"],
  ["A", "A"],
  ["A#", "A♯"],
  ["B", "B"],
];
export const maxLiveVoices = 10;
// The Reset button's starting point: a single plain sine and nothing else.
export const initPatch = {
  version: 3,
  name: "Init",
  oscillators: Array.from({ length: 8 }, (_, index) => ({
    enabled: index === 0,
    added: index === 0,
    type: "sine",
    octave: 0,
    semi: 0,
    detune: 0,
    gain: index === 0 ? 0.5 : 0.2,
    pan: 0,
    unison: 1,
    unisonSpread: 20,
    skew: 0,
    mod: "none",
    modAmount: 2,
    modRatio: 1,
    table: "harmonics",
    tablePosition: 0,
  })),
  envelope: { attack: 0.01, decay: 0.2, sustain: 0.8, release: 0.3 },
  filter: {
    type: "lowpass",
    cutoff: 12000,
    resonance: 0.7,
    drive: 0,
    vowel: 0,
    filter2: { enabled: false, type: "highpass", cutoff: 180, resonance: 0.7, routing: "serial" },
  },
  voice: { mode: "poly", glide: 0.08 },
  modulation: { version: 2, modulators: [], routes: createDefaultRoutes() },
  modifiers: {
    noiseLevel: 0,
    noise: { filterType: "bandpass", color: 2500, resonance: 0.8, snap: "off" },
    drive: 0,
    distortionType: "softClip",
    bitcrushBits: 16,
    bitcrushAmount: 0,
    ringModRatio: 1,
    ringModMix: 0,
    toneCutoff: 16000,
    toneResonance: 0.7,
    chorusMix: 0,
    chorusRate: 0.8,
    chorusDepthMs: 4,
    delayTime: 0.25,
    delayFeedback: 0,
    delayMix: 0,
    reverbDecay: 1.2,
    reverbMix: 0,
    ott: { enabled: false, depth: 0.5 },
    enabled: { noise: false, chorus: false, delay: false, bitcrush: false, ringMod: false, reverb: false },
  },
};

// `added` puts an oscillator slot in the list; `enabled` is its On/Off switch,
// so a slot can be switched off without disappearing.
export function withAddedFlags(oscillators) {
  return oscillators.map((osc) => ({ ...osc, added: osc.added ?? osc.enabled }));
}

// Unison copies, FM/sync modulation, and the wavetable (for Table waves).
// How long a note plays: "key" while the key is held (the usual), or a
// fixed length at the BPM, whatever the key does (risers, one-shots).
export const noteLengths = ["key", "1/16", "1/8", "1/4", "1/2", "1/1", "2/1", "4/1", "8/1"];

export const oscillatorDefaults = { semi: 0, pan: 0, unison: 1, unisonSpread: 20, skew: 0, mod: "none", modAmount: 2, modRatio: 1, table: "harmonics", tablePosition: 0 };

// The starting sound: one plain sine; the other slots wait in reserve.
export const initialOscillators = withAddedFlags(
  Array.from({ length: 8 }, (_, index) => ({ id: index + 1, enabled: index === 0, type: "sine", octave: 0, detune: 0, gain: index === 0 ? 0.5 : 0.25, ...oscillatorDefaults }))
);

// Everything the patch store tracks (and undo/redo restores). UI state such as
// open sections, locks and keyboard settings stays outside it.
export const initialPatchState = {
  oscillators: initialOscillators,
  attack: 0.01,
  decay: 0.2,
  sustain: 0.8,
  release: 0.3,
  // Master switches for the three groups, then for the categories in them
  // (the Object's is modal.enabled, the Sample's sample.enabled).
  sourcesEnabled: true,
  shapingEnabled: true,
  oscillatorsEnabled: true,
  voiceEnabled: true,
  filterSectionEnabled: true,
  modulationEnabled: true,
  effectsEnabled: true,
  filterEnabled: true,
  filterType: "lowpass",
  filterCutoff: 12000,
  filterResonance: 0.7,
  filterDrive: 0,
  filterVowel: 0,
  filter2Enabled: false,
  filter2Type: "highpass",
  filter2Cutoff: 180,
  filter2Resonance: 0.7,
  filter2Routing: "serial",
  voiceMode: "poly",
  glideTime: 0.08,
  noteLength: "key",
  ottEnabled: false,
  ottDepth: 0.5,
  noiseLevel: 0,
  noiseFilterType: "bandpass",
  noiseColor: 2550,
  noiseResonance: 0.8,
  noiseSnap: "off",
  // Seconds for the noise to fade on its own (0: it lasts as long as the note).
  noiseDecay: 0,
  driveEnabled: true,
  drive: 0,
  chorusMix: 0,
  chorusRate: 0.65,
  chorusDepthMs: 4,
  // Chorus rate and delay time always follow the BPM (the Hz/seconds
  // values are only read to convert older patches).
  chorusSync: true,
  chorusDivision: "1/1",
  delayTime: 0.22,
  delayFeedback: 0,
  delayMix: 0,
  delaySync: true,
  delayDivision: "1/8D",
  distortionType: "softClip",
  bitcrushBits: 12,
  bitcrushAmount: 0,
  ringModRatio: 1,
  ringModMix: 0,
  toneCutoff: 16000,
  toneResonance: 0.7,
  reverbDecay: 1.6,
  reverbMix: 0,
  noiseEnabled: false,
  chorusEnabled: false,
  delayEnabled: false,
  bitcrushEnabled: false,
  ringModEnabled: false,
  reverbEnabled: false,
  synthType: "lead",
  synthCharacter: "neutral",
  synthMotion: "subtle",
  synthSpace: "room",
  patchName: "Sine",
  modal: createDefaultModal(),
  // The sampler: settings only; its audio is held in lib/sampleTables.js.
  sample: createDefaultSample(),
  // Only velocity on volume, so playing harder plays louder.
  modulation: { modulators: [], routes: createDefaultRoutes() },
};
