import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import {
  Keyboard,
  Layers,
  Gauge,
  Flame,
  Grid3x3,
  CircleDot,
  Copy,
  Repeat,
  Mountain,
  Wind,
  Filter,
  Shuffle,
  Dices,
  Sigma,
  Download,
  AudioLines,
  FolderOpen,
  ChevronDown,
  Upload,
  Lock,
  Unlock,
  Activity,
  ChevronRight,
  Music,
  RotateCcw,
  Undo2,
  Redo2,
  Plus,
  X,
  Box,
  MoreHorizontal,
} from "lucide-react";
import "./App.css";
import { usePatchHistory } from "./state/usePatchHistory.js";
import {
  builtinSources,
  createDefaultRoutes,
  createEnvelope,
  createLfo,
  divisionSeconds,
  getCurveLength,
  getLfoRate,
  getModTarget,
  getModulatorLabel,
  getSourceInfo,
  lfoWaves,
  maxEnvelopes,
  maxLfos,
  maxRoutes,
  migrateLegacyModulation,
  modTargets,
  nextModulatorId,
  readModulation,
  sanitizeModulation,
} from "./lib/modulation.js";
import { ModulatorsPanel } from "./components/ModulatorsPanel.jsx";
import { RoutingPanel } from "./components/RoutingPanel.jsx";
import { RateControl } from "./components/RateControl.jsx";
import { createDefaultModal, modalMaterials, modalShapes, sanitizeModal } from "./lib/modal.js";
import {
  addSample,
  buildSampleTables,
  createDefaultSample,
  cutMethods,
  findAudibleRegion,
  getSample,
  getSampleAudio,
  getSampleTableIds,
  loadSampleFile,
  maxRegionSeconds,
  sanitizeSample,
} from "./lib/sampleTables.js";
import { hasTable } from "./lib/wavetables.js";
import { SamplerPanel } from "./components/SamplerPanel.jsx";
import { ViewBoundary } from "./components/ViewBoundary.jsx";

// three.js is large, so the 3D object view loads only once its section opens.
const ObjectViewer = lazy(() => import("./components/ObjectViewer.jsx"));
const MathPanel = lazy(() => import("./components/MathPanel.jsx"));
const WavetableView = lazy(() => import("./components/WavetableView.jsx"));
import { NumberControl, NumberField, SliderControl } from "./components/Controls.jsx";
import { ChoiceLabel, InfoTip } from "./components/Explain.jsx";
import { explanations } from "./lib/explanations.js";
import { StencilMark } from "./components/StencilMark.jsx";
import { LeafDrops } from "./components/LeafDrops.jsx";
import { TitleScreen } from "./components/TitleScreen.jsx";
import { FaqPanel } from "./components/FaqPanel.jsx";
import { FallingLeaves } from "./components/FallingLeaves.jsx";
import LeafyWaves from "./components/LeafyWaves.jsx";
import { Lightning } from "./components/Lightning.jsx";
import { applyLook, getLook, loadLookId, lookOptions, saveLookId } from "./lib/looks.js";
import { drumRecipe } from "./lib/drumPatches.js";
import { Section, SectionGroup } from "./components/Section.jsx";
import { audioBufferToWav } from "./audio/wav.js";
import { measureSoundCalibration, renderSound } from "./audio/render.js";
import { exportRootNotes, recordZone, sustains, zoneKeyRange } from "./audio/multisample.js";
import { writeSoundFont } from "./audio/soundfont.js";
import { Oscilloscope } from "./components/Oscilloscope.jsx";
import {
  buildVoice,
  createEffectsBus,
  createMasterBus,
  getEffectsSettings,
  getCalibratedGain,
  getDelaySeconds,
  getDistortionLabel,
  getSyncedPhase,
  loadBitcrusherModule,
  releaseVoiceAt,
  voiceOutputGain,
} from "./audio/engine.js";
import { chordsLine, keyboardPattern, scales } from "./lib/melody.js";
import {
  chorusSamples,
  delaySamples,
  filterResponseSamples,
  industrialSamples,
  noisePreviewSamples,
  modulatorPreviewValues,
  objectRingSamples,
  oscillatorWaveSamples,
  ottSamples,
  oscillatorMixSamples,
  reverbSamples,
  textureSamples,
} from "./lib/visuals.js";
import { ShapeEditor, WavePreview } from "./components/ShapeEditor.jsx";
import {
  buildPreset,
  createDefaultShapers,
  createDefaultWave,
  delayDivisions,
  nearestDivision,
  shaperDivisions,
  randomWaveShape,
  rollShaper,
  envelopeDisplaySamples,
  sanitizeShape,
} from "./lib/shapes.js";
import { builtInTables, getOscillatorTableSpec, getTablePreview } from "./lib/wavetables.js";
import { addFilterEnvelope, addPitchDrop, getSpacePan, getTypeNoiseColor, getTypeNoiseSnap, noiseHeavyTypes, ringRateToRatio, soundVersion, upgradeSound } from "./lib/upgrade.js";

const waveTypes = ["sine", "saw", "square", "triangle", "draw", "table"];
const filterTypes = ["lowpass", "highpass", "bandpass", "formant", "comb"];
const filter2Types = ["lowpass", "highpass", "bandpass", "notch"];
const vowelLabels = ["A", "E", "I", "O", "U"];
const fmRatios = [0.5, 1, 1.5, 2, 3, 4];
const voiceModes = ["poly", "mono", "legato"];
const distortionTypes = ["softClip", "hardClip", "foldback", "asymmetric", "fuzz"];
const randomizeModes = [
  { id: "balanced", label: "Balanced", note: "playable range with a mix of clean and dirty FX" },
  { id: "clean", label: "Clean", note: "fewer layers, lower drive, effects often stay subtle or off" },
  { id: "industrial", label: "Industrial", note: "more oscillators, noise, crush, ring mod, and reverb" },
];
const synthTypeOptions = [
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
];
const characterOptions = [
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
const motionOptions = [
  { id: "still", label: "Still", note: "stable tone with little modulation" },
  { id: "subtle", label: "Subtle", note: "slow gentle motion" },
  { id: "pulse", label: "Pulse", note: "rhythmic filter movement" },
  { id: "wobble", label: "Wobble", note: "stronger filter or pitch movement" },
  { id: "vibrato", label: "Vibrato", note: "pitch-centered modulation" },
  { id: "chaotic", label: "Chaotic", note: "fast, wide, unstable motion" },
];
const spaceOptions = [
  { id: "dry", label: "Dry", note: "close and immediate" },
  { id: "room", label: "Room", note: "small space with short reverb" },
  { id: "slap", label: "Slap", note: "short delay without a big wash" },
  { id: "wide", label: "Wide", note: "chorus width and moderate space" },
  { id: "scattered", label: "Scattered", note: "oscillators spread left/right across the stereo field" },
  { id: "echo", label: "Echo", note: "audible delay repeats" },
];
const transientOptions = [
  { id: "soft", label: "Soft", note: "rounded attack and smoother onset" },
  { id: "pick", label: "Pick", note: "quick decay and low sustain" },
  { id: "punch", label: "Punch", note: "fast attack with solid body" },
  { id: "click", label: "Click", note: "sharp front edge" },
  { id: "snap", label: "Snap", note: "crisp percussion transient" },
  { id: "smear", label: "Smear", note: "longer release and less definition" },
];
const densityOptions = [
  { id: "lean", label: "Lean", note: "few active oscillators and cleaner layer math" },
  { id: "focused", label: "Focused", note: "two or three core oscillators with light support" },
  { id: "layered", label: "Layered", note: "balanced stack with room for extra color layers" },
  { id: "unison", label: "Unison", note: "many close layers detuned around one coherent pitch center" },
  { id: "stacked", label: "Stacked", note: "more active oscillators with controlled gain" },
  { id: "swarm", label: "Swarm", note: "many detuned layers for wide animated density" },
];
const registerOptions = [
  { id: "low", label: "Low", note: "bass-weighted octave choices" },
  { id: "mid", label: "Mid", note: "keeps octave choices near the type profile" },
  { id: "high", label: "High", note: "brighter upper-octave generation" },
  { id: "spread", label: "Spread", note: "spreads layers across low, mid, and high octaves" },
];
const randomizeAxisLocks = [
  { key: "macro-type", label: "Type" },
  { key: "macro-character", label: "Character" },
  { key: "macro-motion", label: "Motion" },
  { key: "macro-space", label: "Space" },
];
const effectLockKeys = ["group-ott", "group-texture", "group-crush", "group-ring", "group-chorus", "group-delay", "group-reverb"];
// Sections that show as one panel but keep separate locks for Randomize.
const voiceLockKeys = ["group-voice", "group-envelope"];
const modulationLockKeys = ["group-modulators", "group-routing"];
// The locks each group's padlock sets at once.
const sourceLockKeys = ["group-oscillators", "group-noise", "group-object", "group-sample"];
const shapingLockKeys = [...voiceLockKeys, "group-filter", ...modulationLockKeys];
const noiseFilterTypes = [["lowpass", "Low"], ["bandpass", "Band"], ["highpass", "High"]];
const noiseSnaps = [["off", "Off"], ["snare", "Snare"], ["clap", "Clap"]];
// 1.41 (about the square root of 2) is inharmonic: the metallic clang of hats.
const ringRatios = [0.5, 1, 1.41, 1.5, 2, 2.5, 3, 4, 5, 6, 8];

const chromaticNotes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
// Every key, black keys spelled as sharps. The value is what the note maths
// reads (C#); the label is how the menu shows it (C♯).
const rootOptions = [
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
const maxLiveVoices = 10;
// The Reset button's starting point: a single plain sine and nothing else.
const initPatch = {
  version: 3,
  name: "Init",
  oscillators: Array.from({ length: 8 }, (_, index) => ({
    enabled: index === 0,
    added: index === 0,
    type: "sine",
    octave: 0,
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
function withAddedFlags(oscillators) {
  return oscillators.map((osc) => ({ ...osc, added: osc.added ?? osc.enabled }));
}

// Unison copies, FM/sync modulation, and the wavetable (for Table waves).
const oscillatorDefaults = { pan: 0, unison: 1, unisonSpread: 20, skew: 0, mod: "none", modAmount: 2, modRatio: 1, table: "harmonics", tablePosition: 0 };

// The starting sound: one plain sine; the other slots wait in reserve.
const initialOscillators = withAddedFlags(
  Array.from({ length: 8 }, (_, index) => ({ id: index + 1, enabled: index === 0, type: "sine", octave: 0, detune: 0, gain: index === 0 ? 0.5 : 0.25, ...oscillatorDefaults }))
);

// Everything the patch store tracks (and undo/redo restores). UI state such as
// open sections, locks and keyboard settings stays outside it.
const initialPatchState = {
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

// Keys typed into these go to the field, not to note or undo shortcuts.
// Sliders, checkboxes and buttons don't take text, so shortcuts still work
// after clicking one.
const nonTextInputTypes = ["range", "checkbox", "radio", "button", "submit", "reset", "color", "file"];
function isTextEntry(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === "INPUT") return !nonTextInputTypes.includes(target.type);
  return ["TEXTAREA", "SELECT", "OPTION"].includes(target.tagName);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function rand(min, max, decimals = 2) {
  return Number((min + Math.random() * (max - min)).toFixed(decimals));
}

function randInt(min, max) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function pick(array) {
  return array[Math.floor(Math.random() * array.length)];
}

function sanitizeFileName(name) {
  return (
    name
      .trim()
      .replace(/[^a-z0-9-_ ]/gi, "")
      .replace(/\s+/g, "_")
      .slice(0, 48) || "Sound_Foliage_Synth"
  );
}

function formatSeconds(seconds) {
  return seconds < 0.1 ? `${Math.round(seconds * 1000)}ms` : `${seconds.toFixed(2)}s`;
}

function noteNameToMidi(fullName) {
  const match = fullName.match(/^([A-G]#?)(-?\d+)$/);
  if (!match) return 60;

  return (Number(match[2]) + 1) * 12 + chromaticNotes.indexOf(match[1]);
}

function midiToNoteName(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${chromaticNotes[midi % 12]}${octave}`;
}

function midiToFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

function getScaleKeyboard(rootNote, octave, scaleId) {
  const rootMidi = noteNameToMidi(`${rootNote}${octave}`);

  return keyboardPattern(scaleId).map((offset) => ({
    name: midiToNoteName(rootMidi + offset),
    frequency: midiToFrequency(rootMidi + offset),
  }));
}

// The On/Off pill used by every section, oscillator, modulator and route.
// `offBecause` names a switch above it that is off: the pill then reads Off
// (it is silent) while remembering its own setting.
function PowerToggle({ on, onToggle, disabled = false, label, offBecause = null }) {
  const sounding = on && !offBecause;
  const title = offBecause && on ? `${label} is on, but ${offBecause} is off` : `${on ? "Switch off" : "Switch on"} ${label}`;
  return (
    <button type="button" className={`toggle ${sounding ? "active" : ""} ${offBecause && on ? "held-off" : ""}`} onClick={onToggle} disabled={disabled} aria-pressed={on} title={title}>
      {sounding ? "On" : "Off"}
    </button>
  );
}

// The most resonance the randomizer gives a filter at this cutoff: full
// range up to 2.5 kHz, tapering (on a log scale) to 3 by 9 kHz.
function maxResonanceAt(cutoff) {
  return clamp(18 - (15 * Math.log2(Math.max(cutoff, 1) / 2500)) / Math.log2(9000 / 2500), 3, 18);
}

// Oscillators are numbered by their place in the list (1, 2, 3...), not by
// their internal slot, so removing one renumbers the rest.
function oscLabel(oscillators, osc) {
  return `Osc ${oscillators.filter((item) => item.added).indexOf(osc) + 1}`;
}

function tableLabel(osc) {
  if (osc.table === "pair") return "morph pair";
  return (builtInTables.find((table) => table.id === osc.table) ?? builtInTables[0]).label;
}

function GroupLockButton({ locked, label, onToggle }) {
  return (
    <button
      type="button"
      className={`group-lock-button ${locked ? "is-locked" : ""}`}
      onClick={onToggle}
      aria-pressed={locked}
      aria-label={locked ? `Unlock ${label}` : `Lock ${label}`}
      title={locked ? `Unlock ${label} (Randomize and Chaos change it again)` : `Lock ${label} (Randomize and Chaos leave it alone)`}
    >
      {locked ? <Lock size={12} /> : <Unlock size={12} />}
    </button>
  );
}

// A patch's sampler settings pointed at audio that came with it (or left
// naming audio that isn't loaded, so the panel can ask for it).
function withSampleAudio(settings, sampleId) {
  const recording = getSample(sampleId);
  if (!recording) return settings;
  return { ...settings, sampleId, sampleName: settings.sampleName || recording.name, sampleSeconds: recording.seconds, end: Math.min(settings.end || recording.seconds, recording.seconds) };
}

// Applies a drum recipe (lib/drumPatches) to the patch, part by part,
// wherever that part isn't locked.
function applyDrumRecipe(drum, setters, isLocked) {
  const {
    setOscillators, setAttack, setDecay, setSustain, setRelease, setVoiceMode, setFilterEnabled, setFilterType, setFilterCutoff,
    setFilterResonance, setFilterDrive, setFilter2Enabled, setNoiseEnabled, setNoiseLevel, setNoiseFilterType, setNoiseColor,
    setNoiseResonance, setNoiseSnap, setNoiseDecay, setDriveEnabled, setDrive, setDistortionType, setToneCutoff, setToneResonance,
    setRingModEnabled, setRingModMix, setRingModRatio, setChorusEnabled, setDelayEnabled, setReverbEnabled, setReverbMix,
    setReverbDecay, setOttEnabled, setModal, setModulation,
  } = setters;
  const setIfUnlocked = (setter, value, group) => {
    if (!isLocked(group)) setter(value);
  };
  if (!isLocked("group-oscillators")) {
    setOscillators((current) =>
      current.map((osc, index) => {
        if (isLocked(`osc-${osc.id}`)) return osc;
        const next = drum.oscillators[index];
        return next ? { ...osc, ...next, enabled: true, added: true } : { ...osc, enabled: false, added: index === 0 && drum.oscillators.length === 0 };
      })
    );
  }
  setIfUnlocked(setAttack, drum.envelope.attack, "group-envelope");
  setIfUnlocked(setDecay, drum.envelope.decay, "group-envelope");
  setIfUnlocked(setSustain, drum.envelope.sustain, "group-envelope");
  setIfUnlocked(setRelease, drum.envelope.release, "group-envelope");
  if (!isLocked("group-voice")) setVoiceMode("poly");
  if (!isLocked("group-filter")) {
    setFilterEnabled(drum.filter.enabled);
    setFilterType(drum.filter.type);
    setFilterCutoff(drum.filter.cutoff);
    setFilterResonance(drum.filter.resonance);
    setFilterDrive(0);
    setFilter2Enabled(false);
  }
  if (!isLocked("group-noise")) {
    setNoiseEnabled(drum.noise.enabled);
    setNoiseLevel(drum.noise.level);
    setNoiseFilterType(drum.noise.filterType);
    setNoiseColor(drum.noise.color);
    setNoiseResonance(drum.noise.resonance);
    setNoiseSnap(drum.noise.snap);
    setNoiseDecay(drum.noise.decay);
  }
  if (!isLocked("group-texture")) {
    setDriveEnabled(drum.drive.enabled);
    setDrive(drum.drive.amount);
    setDistortionType(drum.drive.type);
    setToneCutoff(drum.tone);
    setToneResonance(0.7);
  }
  if (!isLocked("group-ring")) {
    setRingModEnabled(Boolean(drum.ring));
    if (drum.ring) {
      setRingModMix(drum.ring.mix);
      setRingModRatio(drum.ring.ratio);
    }
  }
  setIfUnlocked(setChorusEnabled, false, "group-chorus");
  setIfUnlocked(setDelayEnabled, false, "group-delay");
  if (!isLocked("group-reverb")) {
    setReverbEnabled(drum.reverb > 0);
    setReverbMix(drum.reverb);
    setReverbDecay(drum.reverbDecay);
  }
  setIfUnlocked(setOttEnabled, false, "group-ott");
  if (!isLocked("group-object")) setModal((current) => ({ ...current, enabled: Boolean(drum.object), ...(drum.object ?? {}) }));
  if (!isLocked("group-modulators") && !isLocked("group-routing")) {
    // Only the pitch drop: nothing else should wobble a drum.
    const modulators = [];
    const routes = [];
    if (drum.pitch) {
      modulators.push(createEnvelope("env1", { polarity: "unipolar", style: "curve", shape: drum.pitch.shape, length: drum.pitch.seconds }));
      routes.push({ source: "env1", target: "pitch", amount: drum.pitch.semitones });
    }
    setModulation((current) => sanitizeModulation({ modulators, routes: [...routes, ...current.routes.filter((route) => builtinSources.some((source) => source.id === route.source))] }));
  }
}
function App() {
  const { patch, setters, setPatch, checkpoint, undo, redo, canUndo, canRedo } = usePatchHistory(initialPatchState);
  const {
    oscillators, attack, decay, sustain, release, filterEnabled, driveEnabled, filterType, oscillatorsEnabled,
    sourcesEnabled, shapingEnabled, voiceEnabled, filterSectionEnabled, modulationEnabled, effectsEnabled, filterCutoff, filterResonance, filterDrive, filterVowel,
    filter2Enabled, filter2Type, filter2Cutoff, filter2Resonance, filter2Routing, voiceMode, glideTime,
    ottEnabled, ottDepth, noiseLevel, noiseFilterType, noiseColor, noiseResonance, noiseSnap, noiseDecay, drive,
    chorusMix, chorusRate, chorusDepthMs, delayTime, delayFeedback, delayMix, distortionType,
    bitcrushBits, bitcrushAmount, ringModRatio, ringModMix, toneCutoff, toneResonance, reverbDecay, reverbMix, noiseEnabled,
    chorusEnabled, delayEnabled, bitcrushEnabled, ringModEnabled, reverbEnabled, synthType, synthCharacter,
    synthMotion, synthSpace, patchName, modal, modulation, delaySync, delayDivision, chorusSync, chorusDivision,
    sample,
  } = patch;
  const {
    setOscillators, setAttack, setDecay, setSustain, setRelease, setFilterEnabled, setDriveEnabled, setFilterType,
    setSourcesEnabled, setShapingEnabled, setOscillatorsEnabled, setVoiceEnabled, setFilterSectionEnabled, setModulationEnabled, setEffectsEnabled, setFilterCutoff,
    setFilterResonance, setFilterDrive, setFilterVowel, setFilter2Enabled, setFilter2Type, setFilter2Cutoff,
    setFilter2Resonance, setFilter2Routing, setVoiceMode, setGlideTime, setOttEnabled, setOttDepth,
    setNoiseLevel, setNoiseFilterType, setNoiseColor, setNoiseResonance, setNoiseSnap, setNoiseDecay, setDrive,
    setChorusMix, setChorusRate, setChorusDepthMs, setDelayTime, setDelayFeedback,
    setDelayMix, setDistortionType, setBitcrushBits, setBitcrushAmount, setRingModRatio, setRingModMix,
    setToneCutoff, setToneResonance, setReverbDecay, setReverbMix, setNoiseEnabled, setChorusEnabled, setDelayEnabled,
    setBitcrushEnabled, setRingModEnabled, setReverbEnabled, setSynthType, setSynthCharacter, setSynthMotion,
    setSynthSpace, setPatchName, setModal, setModulation, setDelaySync, setDelayDivision, setChorusSync,
    setChorusDivision, setSample,
  } = setters;
  // Every section starts collapsed.
  const [openSections, setOpenSections] = useState([]);
  // True while the Chaos dice play their roll after a click.
  const [chaosRolling, setChaosRolling] = useState(false);
  const modulationRef = useRef(modulation);
  const noteStartRef = useRef(0);


  // Beat-synced modulators count beats from here (the audio clock's start).
  const tempoEpoch = 0;






  const [keyboardRoot, setKeyboardRoot] = useState("C");
  const [keyboardOctave, setKeyboardOctave] = useState(4);
  const [keyboardScale, setKeyboardScale] = useState("major");
  const [autoTempo, setAutoTempo] = useState(120);
  const [activeKeyboardNotes, setActiveKeyboardNotes] = useState({});
  const [locks, setLocks] = useState({});
  // Which Table oscillator the wavetable view shows (the first one by default).
  // The math panel replaces the scope on the right while open.
  const [mathOpen, setMathOpen] = useState(false);
  // How far the 3D object visibly moves (display only; not saved).
  const [objectMotion, setObjectMotion] = useState(1);

  const [isExporting, setIsExporting] = useState(false);
  // How far the Logic export has got (0..1), for its button.
  const [exportProgress, setExportProgress] = useState(0);
  // On phones the top bar keeps only the essentials; the rest opens from ⋯.
  const [topbarMenuOpen, setTopbarMenuOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  // The page's look (lib/looks.js), picked in the File menu and remembered
  // in this browser. Put on the page before it first draws.
  const [lookId, setLookId] = useState(() => applyLook(loadLookId()).id);
  useEffect(() => saveLookId(lookId), [lookId]);
  const appliedLook = useMemo(() => getLook(lookId), [lookId]);
  // The page's colours go on in the same frame the trees are rebuilt in
  // (LeafyWaves rebuilds before paint too), with every CSS fade held off
  // for that frame so nothing crossfades behind the rest.
  const firstLookRef = useRef(true);
  useLayoutEffect(() => {
    if (firstLookRef.current) {
      firstLookRef.current = false;
      return undefined;
    }
    const root = document.documentElement;
    root.classList.add("look-switching");
    applyLook(lookId);
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => root.classList.remove("look-switching"));
    });
    const fallback = setTimeout(() => root.classList.remove("look-switching"), 120);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(fallback);
      root.classList.remove("look-switching");
    };
    // appliedLook changes exactly when the look on the page should.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedLook]);
  // Why the last import failed, shown in the File menu until the next one.
  const [fileError, setFileError] = useState("");
  const fileMenuRef = useRef(null);
  // The File menu closes on a click outside it or Escape.
  useEffect(() => {
    if (!fileMenuOpen) return undefined;
    const close = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      if (event.type === "pointerdown" && fileMenuRef.current?.contains(event.target)) return;
      setFileMenuOpen(false);
      setFileError("");
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [fileMenuOpen]);

  const keyboardRef = useRef(null);
  const appRef = useRef(null);
  const importInputRef = useRef(null);

  const audioContextRef = useRef(null);
  const outputAnalyserRef = useRef(null);
  const masterBusRef = useRef(null);
  const effectsBusRef = useRef(null);
  const levelCalibrationRef = useRef(null);
  const activeVoicesRef = useRef([]);
  const keyboardVoicesRef = useRef({});
  const monoRef = useRef({ voice: null, held: [], lastFrequency: null, nextId: 0 });
  const playheadTimingRef = useRef({ tempo: 120, epoch: 0 });
  const keyboardHandlersRef = useRef({ keyDown: null, keyUp: null });
  // When the struck object last rang, for the 3D view's animation.
  const modalHitRef = useRef(null);

  useEffect(() => {
    modulationRef.current = modulation;
  }, [modulation]);

  useEffect(() => {
    playheadTimingRef.current = { tempo: autoTempo, epoch: tempoEpoch };
  }, [autoTempo, tempoEpoch]);

  // Playhead getters for the modulator editors, one per id and created once,
  // reading the latest modulation and tempo from refs so the editors'
  // animation loops never restart. Only shown while a note is held.
  const playheadGettersRef = useRef({});
  function getModulatorPlayhead(id) {
    if (!playheadGettersRef.current[id]) {
      playheadGettersRef.current[id] = () => {
        const modulator = modulationRef.current.modulators.find((item) => item.id === id);
        const isPlaying = activeVoicesRef.current.some((voice) => !voice.released);
        if (!modulator || !isPlaying) return null;

        const { tempo, epoch } = playheadTimingRef.current;
        if (modulator.kind === "env") return Math.min(1, (performance.now() - noteStartRef.current) / 1000 / getCurveLength(modulator, tempo));
        return getSyncedPhase((audioContextRef.current?.currentTime ?? 0) - epoch, getLfoRate(modulator, tempo));
      };
    }
    return playheadGettersRef.current[id];
  }

  const keyboardNotes = useMemo(() => getScaleKeyboard(keyboardRoot, keyboardOctave, keyboardScale), [keyboardRoot, keyboardOctave, keyboardScale]);

  // Undo and redo switch the sound too, so the old one zoops out first
  // (cutAllSound).
  function undoPatch() {
    if (!canUndo) return;
    cutAllSound();
    undo();
  }

  function redoPatch() {
    if (!canRedo) return;
    cutAllSound();
    redo();
  }

  const undoShortcutRef = useRef(null);
  useEffect(() => {
    undoShortcutRef.current = { undoPatch, redoPatch };
  });

  // Cmd/Ctrl+Z undoes, Shift+Cmd/Ctrl+Z or Ctrl+Y redoes. Text fields keep
  // their own undo.
  useEffect(() => {
    function handleUndoKeys(event) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (isTextEntry(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) undoShortcutRef.current?.redoPatch();
        else undoShortcutRef.current?.undoPatch();
      } else if (key === "y" && event.ctrlKey) {
        event.preventDefault();
        undoShortcutRef.current?.redoPatch();
      }
    }

    window.addEventListener("keydown", handleUndoKeys);
    return () => window.removeEventListener("keydown", handleUndoKeys);
  }, []);

  function isLocked(key) {
    return Boolean(locks[key]);
  }

  function toggleLock(key) {
    setLocks((current) => ({ ...current, [key]: !current[key] }));
  }

  function setLockGroup(keys, locked) {
    setLocks((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, locked])) }));
  }

  function setAllCategoryLocks(locked) {
    setLocks((current) => {
      const next = { ...current };
      randomizeAxisLocks.forEach((axis) => {
        next[axis.key] = locked;
      });
      return next;
    });
  }

  function updateOscillator(id, field, value) {
    if (isLocked(`osc-${id}`) || isLocked("group-oscillators")) return;

    setOscillators((current) =>
      current.map((osc) => (osc.id === id ? { ...osc, [field]: value } : osc))
    );
  }

  function addFilterEnvelopeModulator() {
    if (isLocked("group-modulators") || isLocked("group-routing")) return;
    setModulation((current) => sanitizeModulation(addFilterEnvelope(current, { attack: 0.005, decay: 0.25, sustain: 0.4, release: 0.3, amount: 2000 }).modulation));
    setOpenSections((current) => (current.includes("modulation") ? current : [...current, "modulation"]));
  }

  // Adds the first free oscillator slot to the list, switched on.
  function addOscillator() {
    if (isLocked("group-oscillators")) return;
    const slot = oscillators.find((osc) => !osc.added && !isLocked(`osc-${osc.id}`));
    if (!slot) return;
    setOscillators((current) => current.map((osc) => (osc.id === slot.id ? { ...osc, added: true, enabled: true } : osc)));
    setOpenSections((current) => [...current, `osc-${slot.id}`]);
  }

  function removeOscillator(id) {
    if (isLocked(`osc-${id}`) || isLocked("group-oscillators")) return;
    setOscillators((current) => current.map((osc) => (osc.id === id ? { ...osc, added: false, enabled: false } : osc)));
  }

  function selectOscillatorWave(id, type) {
    if (isLocked(`osc-${id}`) || isLocked("group-oscillators")) return;

    setOscillators((current) =>
      current.map((osc) => (osc.id === id ? { ...osc, type, wave: osc.wave || createDefaultWave() } : osc))
    );
  }

  const leafDropsRef = useRef(null);
  // Faint lightning behind the header's trees, shaped like the wave (see
  // components/Lightning); it strikes every time the key's root note plays
  // and stays, moving with the wave, while that note is held.
  const lightningRef = useRef(null);

  // The title screen shows until the first click; the synth loads under it.
  // `revealing` starts as soon as it's clicked (the page fades in while the
  // name is still flying up); `entered` once the name has landed.
  const [revealing, setRevealing] = useState(false);
  const [entered, setEntered] = useState(false);
  // The title screen's falling leaves outlive it: after the click they
  // finish falling over the page, then go.
  const [leavesFallen, setLeavesFallen] = useState(false);
  // The title screen's sky clears to the page's green while the page fades
  // in (the same 0.5 s), then goes.
  const [skyGone, setSkyGone] = useState(false);
  useEffect(() => {
    if (!revealing) return undefined;
    const timer = setTimeout(() => setSkyGone(true), 500);
    return () => clearTimeout(timer);
  }, [revealing]);

  // Clicking the name in the header goes back to the title screen, playing
  // the way in backwards: the name flies down to the middle (0.75 s) while
  // the page fades out and the sky comes back (0.5 s), then the far leaves
  // fade in as it lands.
  const [returning, setReturning] = useState(false);
  // The header's trees: they start growing the moment the title screen is
  // clicked (before the page fades in) and sink as soon as it's reached again.
  const [treesUp, setTreesUp] = useState(false);
  // The scope switches on a second after the page has come in, and off
  // again on the way back to the title screen.
  const [scopeOn, setScopeOn] = useState(false);
  useEffect(() => {
    if (!entered) return undefined;
    const timer = setTimeout(() => setScopeOn(true), 1000);
    return () => clearTimeout(timer);
  }, [entered]);
  const returnTimers = useRef([]);
  // The scope switches off (collapsing to its centre, 0.45 s) and the trees
  // start to sink at once; the page starts going a moment later, so the
  // scope is still in full view as it closes.
  const tvOffLeadMs = 350;
  const leavingRef = useRef(false);
  function returnToTitle() {
    if (!entered || returning || leavingRef.current) return;
    leavingRef.current = true;
    setTreesUp(false);
    setScopeOn(false);
    returnTimers.current = [
      setTimeout(() => {
        setReturning(true);
        setSkyGone(false);
        setRevealing(false);
        setEntered(false);
      }, tvOffLeadMs),
      setTimeout(() => setLeavesFallen(false), tvOffLeadMs + 500),
    ];
  }
  useEffect(() => () => returnTimers.current.forEach(clearTimeout), []);
  // Going forward again from a title screen reached by going back.
  function startFromTitle(value) {
    leavingRef.current = false;
    setReturning(false);
    setRevealing(value);
  }

  // The folded groups (Sources, Shaping, Effects). All three start folded,
  // as big tiles filling the column beside the scope. Opening one shrinks
  // just that one to the usual layout; folded ones stay tiles (App.css).
  const [foldedGroups, setFoldedGroups] = useState(["sources", "shaping", "effects"]);
  const isGroupOpen = (id) => !foldedGroups.includes(id);
  // Opening or folding a group glides: each group's height is noted just
  // before the change, and after it each one eases from the old height to
  // its new one (see the layout effect below).
  const groupColumnRef = useRef(null);
  const groupHeightsRef = useRef(null);
  const toggleGroup = (id) => {
    const column = groupColumnRef.current;
    if (column) groupHeightsRef.current = new Map([...column.querySelectorAll(":scope > .section-group")].map((group) => [group.dataset.group, group.getBoundingClientRect().height]));
    setFoldedGroups((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };
  useLayoutEffect(() => {
    const before = groupHeightsRef.current;
    groupHeightsRef.current = null;
    const column = groupColumnRef.current;
    if (!before || !column || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // A folding group still holds its sections for a moment; measure where
    // everything settles without them.
    column.classList.add("is-measuring");
    const after = new Map([...column.querySelectorAll(":scope > .section-group")].map((group) => [group, group.getBoundingClientRect().height]));
    column.classList.remove("is-measuring");
    column.querySelectorAll(":scope > .section-group").forEach((group) => {
      const from = before.get(group.dataset.group);
      const to = after.get(group);
      if (!from || Math.abs(from - to) < 2) return;
      // Tiles share space with flex, which would override the height, so
      // the glide holds their flex sizing still while it runs.
      const frame = (height) => ({ height: `${height}px`, overflow: "hidden", flexGrow: 0, flexShrink: 0, flexBasis: "auto" });
      group.animate([frame(from), frame(to)], { duration: 480, easing: "cubic-bezier(0.22, 0.8, 0.24, 1)" });
    });
  }, [foldedGroups]);

  function isSectionOpen(id) {
    return openSections.includes(id);
  }

  function toggleSection(id) {
    setOpenSections((current) => (current.includes(id) ? current.filter((openId) => openId !== id) : [...current, id]));
  }


  // Randomize skips values in locked sections.
  function setIfUnlocked(setter, value, groupKey) {
    if (!groupKey || !isLocked(groupKey)) setter(value);
  }

  // `categories` (Type, Character, Motion, Space) can be given to roll a
  // sound for exactly those, as when a category is changed by hand.
  function randomizeParameters({ categories = null } = {}) {
    cutAllSound();
    checkpoint();
    const app = appRef.current;
    if (app) {
      app.classList.remove("is-randomizing");
      void app.offsetWidth;
      app.classList.add("is-randomizing");
    }

    // The four categories steer the roll and can be locked. Quality,
    // transient, density and register vary the result too, but are picked
    // fresh every time.
    const shouldRollAxis = (axis) => !categories && !isLocked(`macro-${axis}`);
    const mode = pick(randomizeModes).id;
    const type = categories?.type ?? (shouldRollAxis("type") ? pick(synthTypeOptions).id : synthType);
    const character = categories?.character ?? (shouldRollAxis("character") ? pick(characterOptions).id : synthCharacter);
    const motion = categories?.motion ?? (shouldRollAxis("motion") ? pick(motionOptions).id : synthMotion);
    const space = categories?.space ?? (shouldRollAxis("space") ? pick(spaceOptions).id : synthSpace);
    const transient = pick(transientOptions).id;
    const density = pick(densityOptions).id;
    const register = pick(registerOptions).id;
    const chance = (p) => Math.random() < p;

    if (shouldRollAxis("type")) setSynthType(type);
    if (shouldRollAxis("character")) setSynthCharacter(character);
    if (shouldRollAxis("motion")) setSynthMotion(motion);
    if (shouldRollAxis("space")) setSynthSpace(space);
    const motionProfiles = {
      still: { targets: ["off"], rate: [0.05, 0.4], pitchDepth: [0, 8], filterDepth: [0, 80] },
      subtle: { targets: ["off", "filter", "pitch"], rate: [0.05, 1.4], pitchDepth: [2, 18], filterDepth: [60, 550] },
      pulse: { targets: ["filter"], rate: [0.5, 5.5], pitchDepth: [0, 12], filterDepth: [450, 1900] },
      wobble: { targets: ["filter", "pitch"], rate: [0.18, 4.2], pitchDepth: [12, 45], filterDepth: [700, 2800] },
      vibrato: { targets: ["pitch"], rate: [3.5, 7.5], pitchDepth: [10, 40], filterDepth: [0, 300] },
      chaotic: { targets: ["pitch", "filter"], rate: [2, 12], pitchDepth: [30, 120], filterDepth: [900, 4000] },
    };
    const spaceProfiles = {
      dry: { chorus: -0.55, delay: -0.55, reverb: -0.6, chorusMix: [0, 0.08], delayMix: [0, 0.06], delayFeedback: [0, 0.08], reverbMix: [0, 0.05], reverbDecay: [0.2, 0.55] },
      room: { chorus: -0.08, delay: -0.18, reverb: 0.12, chorusMix: [0.02, 0.16], delayMix: [0, 0.1], delayFeedback: [0.02, 0.14], reverbMix: [0.04, 0.16], reverbDecay: [0.35, 1.2] },
      slap: { chorus: -0.18, delay: 0.18, reverb: -0.08, chorusMix: [0, 0.12], delayMix: [0.08, 0.22], delayFeedback: [0.04, 0.18], reverbMix: [0, 0.11], reverbDecay: [0.25, 0.9], delayTime: [0.055, 0.14] },
      wide: { chorus: 0.34, delay: 0.02, reverb: 0.08, chorusMix: [0.16, 0.42], delayMix: [0.03, 0.16], delayFeedback: [0.06, 0.24], reverbMix: [0.06, 0.22], reverbDecay: [0.7, 2.4] },
      scattered: { chorus: 0.18, delay: 0.08, reverb: 0.04, chorusMix: [0.08, 0.28], delayMix: [0.04, 0.18], delayFeedback: [0.05, 0.26], reverbMix: [0.03, 0.18], reverbDecay: [0.55, 1.8] },
      echo: { chorus: 0, delay: 0.35, reverb: 0.06, chorusMix: [0.02, 0.22], delayMix: [0.16, 0.42], delayFeedback: [0.18, 0.55], reverbMix: [0.03, 0.2], reverbDecay: [0.55, 2] },
    };
    const transientProfiles = {
      soft: { attack: 2.5, decay: 1.25, sustain: 1.1, release: 1.45, noiseScale: 0.85 },
      pick: { attack: 0.55, decay: 0.62, sustain: 0.38, release: 0.7, noiseScale: 0.75 },
      punch: { attack: 0.55, decay: 0.85, sustain: 0.85, release: 0.82, noiseScale: 0.9 },
      click: { attack: 0.32, decay: 0.55, sustain: 0.28, release: 0.55, noiseScale: 0.65 },
      snap: { attack: 0.28, decay: 0.5, sustain: 0.2, release: 0.55, noiseScale: 0.72 },
      smear: { attack: 1.2, decay: 1.7, sustain: 1.15, release: 2.2, noiseScale: 0.8 },
    };
    const densityProfiles = {
      lean: { profileBias: -0.18, typeBias: -0.16, upperDropoff: 0.08, detuneScale: 0.75, gainScale: 1 },
      focused: { profileBias: -0.06, typeBias: -0.04, upperDropoff: 0.055, detuneScale: 0.9, gainScale: 1 },
      layered: { profileBias: 0, typeBias: 0, upperDropoff: 0.035, detuneScale: 1, gainScale: 1 },
      unison: { profileBias: 0.16, typeBias: 0.16, upperDropoff: 0.02, detuneScale: 0.65, gainScale: 0.88, unison: true },
      stacked: { profileBias: 0.2, typeBias: 0.18, upperDropoff: 0.015, detuneScale: 1.18, gainScale: 0.9 },
      swarm: { profileBias: 0.34, typeBias: 0.28, upperDropoff: 0, detuneScale: 1.45, gainScale: 0.75 },
    };
    const registerProfiles = {
      low: { shift: -1, cutoffScale: 0.78, wide: false },
      mid: { shift: 0, cutoffScale: 1, wide: false },
      high: { shift: 1, cutoffScale: 1.22, wide: false },
      spread: { shift: 0, cutoffScale: 1.04, wide: true },
    };
    const characterProfiles = {
      neutral: {
        waveBias: null, cutoffScale: 1, toneScale: 1, driveAdd: 0, resonanceAdd: 0,
        effectBias: {}, distortion: null,
      },
      metallic: {
        waveBias: ["saw", "square"], cutoffScale: 1.28, toneScale: 1.38, driveAdd: 0.08, resonanceAdd: 2.2,
        effectBias: { ring: 0.34, bitcrush: 0.14, chorus: -0.1, reverb: 0.04 }, distortion: ["foldback", "hardClip", "asymmetric"],
      },
      dreamy: {
        waveBias: ["sine", "triangle", "saw"], cutoffScale: 0.86, toneScale: 0.82, driveAdd: -0.04, resonanceAdd: -0.4,
        effectBias: { chorus: 0.34, delay: 0.28, reverb: 0.36, bitcrush: -0.14, ring: -0.12 }, distortion: ["softClip", "asymmetric"],
      },
      dark: {
        waveBias: ["sine", "triangle", "square"], cutoffScale: 0.52, toneScale: 0.48, driveAdd: 0.02, resonanceAdd: 0,
        effectBias: { delay: -0.04, reverb: 0.08, noise: -0.04 }, distortion: ["softClip", "asymmetric"],
      },
      bright: {
        waveBias: ["saw", "square", "triangle"], cutoffScale: 1.45, toneScale: 1.55, driveAdd: 0.02, resonanceAdd: 0.8,
        effectBias: { noise: 0.08, delay: 0.04 }, distortion: null,
      },
      gritty: {
        waveBias: ["saw", "square"], cutoffScale: 1.05, toneScale: 1.08, driveAdd: 0.18, resonanceAdd: 0.6,
        effectBias: { noise: 0.2, bitcrush: 0.28, ring: 0.08, reverb: -0.04 }, distortion: ["hardClip", "fuzz", "asymmetric"],
      },
      hollow: {
        waveBias: ["square", "triangle", "saw"], cutoffScale: 0.78, toneScale: 0.72, driveAdd: 0.04, resonanceAdd: 3.2,
        effectBias: { chorus: -0.04, ring: 0.1, reverb: 0.08 }, distortion: ["foldback", "asymmetric", "softClip"],
        forceFilter: ["bandpass"],
      },
      buzzy: {
        waveBias: ["saw", "square"], cutoffScale: 1.22, toneScale: 1.34, driveAdd: 0.1, resonanceAdd: 1.1,
        effectBias: { noise: 0.1, bitcrush: 0.08, chorus: -0.04, ring: 0.02 }, distortion: ["softClip", "asymmetric", "fuzz"],
      },
      thick: {
        waveBias: ["saw", "square", "triangle"], cutoffScale: 0.86, toneScale: 0.78, driveAdd: 0.06, resonanceAdd: -0.5,
        effectBias: { chorus: 0.22, reverb: 0.02, bitcrush: -0.08, ring: -0.12 }, distortion: ["softClip", "asymmetric"],
      },
      warm: {
        waveBias: ["sine", "triangle", "saw"], cutoffScale: 0.7, toneScale: 0.62, driveAdd: 0.04, resonanceAdd: -0.8,
        effectBias: { chorus: 0.08, reverb: 0.12, bitcrush: -0.2, ring: -0.18, noise: -0.08 }, distortion: ["softClip"],
      },
      glassy: {
        waveBias: ["sine", "triangle", "square"], cutoffScale: 1.36, toneScale: 1.42, driveAdd: -0.05, resonanceAdd: 1.4,
        effectBias: { chorus: 0.2, delay: 0.12, reverb: 0.22, bitcrush: -0.14, noise: -0.04 }, distortion: ["softClip", "foldback"],
      },
    };
    const byType = {
      lead: {
        oscOn: [true, true, chance(0.75), chance(0.28), chance(0.16)],
        waves: ["saw", "square", "triangle"],
        octave: (index) => randInt(index === 2 ? -1 : 0, index >= 3 ? 2 : 1),
        gain: (index) => rand(index >= 3 ? 0.04 : 0.12, mode === "clean" ? 0.32 : 0.46, 2),
        attack: [0.003, 0.055, 3], decay: [0.05, 0.32, 3], sustain: [0.42, 0.92, 2], release: [0.08, 0.62, 2],
        filter: ["lowpass", "bandpass"], cutoff: [1800, 11500], resonance: [0.4, 8.5], envelope: [600, 7200],
        lfoTargets: ["off", "pitch", "filter"], lfoRate: [0.12, 6], pitchDepth: [0, 120], filterDepth: [0, 1500],
        effectBias: { noise: 0, chorus: 0.1, delay: 0.08, bitcrush: 0, ring: 0, reverb: 0 },
      },
      pad: {
        oscOn: [true, true, true, chance(0.72), chance(0.42)],
        waves: ["sine", "saw", "triangle"],
        octave: (index) => randInt(index === 0 ? -1 : 0, index >= 3 ? 2 : 1),
        gain: (index) => rand(index >= 3 ? 0.03 : 0.08, mode === "clean" ? 0.26 : 0.34, 2),
        attack: [0.22, 1, 3], decay: [0.24, 1, 3], sustain: [0.66, 1, 2], release: [0.75, 2, 2],
        filter: ["lowpass"], cutoff: [650, 6200], resonance: [0.2, 4.2], envelope: [-700, 2600],
        lfoTargets: ["filter", "pitch"], lfoRate: [0.05, 1.2], pitchDepth: [4, 42], filterDepth: [120, 1200],
        effectBias: { noise: -0.12, chorus: 0.28, delay: 0.1, bitcrush: -0.2, ring: -0.22, reverb: 0.34 },
      },
      bass: {
        oscOn: [true, true, chance(0.46), false, false],
        waves: ["sine", "saw", "square", "triangle"],
        octave: (index) => randInt(index === 0 ? -2 : -1, index === 2 ? 0 : -1),
        gain: (index) => rand(index === 0 ? 0.18 : 0.08, mode === "clean" ? 0.34 : 0.5, 2),
        attack: [0.001, 0.035, 3], decay: [0.04, 0.28, 3], sustain: [0.35, 0.82, 2], release: [0.04, 0.32, 2],
        filter: ["lowpass"], cutoff: [180, 2800], resonance: [0.2, 6], envelope: [0, 4800],
        lfoTargets: ["off", "filter"], lfoRate: [0.08, 4], pitchDepth: [0, 50], filterDepth: [0, 1100],
        effectBias: { noise: -0.18, chorus: -0.18, delay: -0.28, bitcrush: 0.03, ring: -0.08, reverb: -0.3 },
      },
      pluck: {
        oscOn: [true, true, chance(0.38), false, false],
        waves: ["saw", "square", "triangle"],
        octave: (index) => randInt(index === 2 ? -1 : 0, 1),
        gain: (index) => rand(index >= 2 ? 0.05 : 0.1, mode === "clean" ? 0.3 : 0.42, 2),
        attack: [0.001, 0.018, 3], decay: [0.04, 0.22, 3], sustain: [0.02, 0.28, 2], release: [0.04, 0.34, 2],
        filter: ["lowpass", "bandpass"], cutoff: [900, 9400], resonance: [0.8, 10], envelope: [1200, 8000],
        lfoTargets: ["off", "filter"], lfoRate: [0.12, 5], pitchDepth: [0, 55], filterDepth: [0, 1800],
        effectBias: { noise: -0.06, chorus: -0.08, delay: 0.18, bitcrush: 0.04, ring: -0.04, reverb: -0.06 },
      },
      kick: {
        oscOn: [true, chance(0.25), false, false, false],
        waves: ["sine", "triangle"],
        octave: (index) => (index === 0 ? -2 : -1),
        gain: (index) => rand(index === 0 ? 0.34 : 0.06, index === 0 ? 0.62 : 0.18, 2),
        attack: [0.001, 0.006, 3], decay: [0.08, 0.28, 3], sustain: [0, 0.08, 2], release: [0.03, 0.16, 2],
        filter: ["lowpass"], cutoff: [90, 1200], resonance: [0.2, 5.5], envelope: [-1200, 1800],
        lfoTargets: ["pitch", "off"], lfoRate: [6, 12], pitchDepth: [180, 520], filterDepth: [0, 400],
        effectBias: { noise: 0.12, chorus: -0.46, delay: -0.42, bitcrush: 0.04, ring: -0.24, reverb: -0.28 },
      },
      snare: {
        oscOn: [true, chance(0.42), false, false, false],
        waves: ["triangle", "square", "saw"],
        octave: () => randInt(-1, 0),
        gain: (index) => rand(index === 0 ? 0.06 : 0.03, 0.22, 2),
        attack: [0.001, 0.006, 3], decay: [0.045, 0.16, 3], sustain: [0, 0.08, 2], release: [0.035, 0.16, 2],
        filter: ["bandpass", "highpass"], cutoff: [1600, 7600], resonance: [0.8, 8.5], envelope: [-900, 2400],
        lfoTargets: ["off", "filter"], lfoRate: [0.2, 8], pitchDepth: [0, 90], filterDepth: [0, 1400],
        effectBias: { noise: 0.26, chorus: -0.28, delay: -0.2, bitcrush: 0.08, ring: 0.04, reverb: 0.08 },
      },
      clap: {
        oscOn: [chance(0.34), false, false, false, false],
        waves: ["square", "saw", "triangle"],
        octave: () => randInt(0, 1),
        gain: () => rand(0.02, 0.1, 2),
        attack: [0.001, 0.005, 3], decay: [0.025, 0.1, 3], sustain: [0, 0.04, 2], release: [0.055, 0.22, 2],
        filter: ["highpass", "bandpass"], cutoff: [2600, 10500], resonance: [0.7, 9.5], envelope: [-700, 2600],
        lfoTargets: ["off"], lfoRate: [0.1, 2], pitchDepth: [0, 30], filterDepth: [0, 600],
        effectBias: { noise: 0.34, chorus: -0.28, delay: -0.12, bitcrush: 0.06, ring: -0.08, reverb: 0.18 },
      },
      hat: {
        oscOn: [chance(0.22), false, false, false, false],
        waves: ["square", "saw"],
        octave: () => randInt(1, 2),
        gain: () => rand(0.02, 0.12, 2),
        attack: [0.001, 0.006, 3], decay: [0.025, 0.11, 3], sustain: [0, 0.04, 2], release: [0.025, 0.14, 2],
        filter: ["highpass", "bandpass"], cutoff: [4500, 12000], resonance: [0.6, 11], envelope: [-400, 2200],
        lfoTargets: ["off"], lfoRate: [0.1, 2], pitchDepth: [0, 25], filterDepth: [0, 400],
        effectBias: { noise: 0.46, chorus: -0.34, delay: -0.22, bitcrush: 0.1, ring: 0.12, reverb: -0.08 },
      },
      cymbal: {
        oscOn: [chance(0.42), chance(0.24), false, false, false],
        waves: ["square", "saw", "triangle"],
        octave: () => randInt(1, 2),
        gain: () => rand(0.03, 0.14, 2),
        attack: [0.001, 0.018, 3], decay: [0.35, 1, 3], sustain: [0, 0.16, 2], release: [0.55, 2, 2],
        filter: ["highpass", "bandpass"], cutoff: [3200, 11000], resonance: [0.4, 10], envelope: [-600, 2600],
        lfoTargets: ["off", "filter"], lfoRate: [0.05, 3], pitchDepth: [0, 30], filterDepth: [0, 900],
        effectBias: { noise: 0.48, chorus: 0.06, delay: -0.08, bitcrush: 0.08, ring: 0.22, reverb: 0.26 },
      },
      tom: {
        oscOn: [true, chance(0.34), false, false, false],
        waves: ["sine", "triangle", "square"],
        octave: (index) => (index === 0 ? randInt(-1, 0) : randInt(0, 1)),
        gain: (index) => rand(index === 0 ? 0.2 : 0.04, index === 0 ? 0.48 : 0.18, 2),
        attack: [0.001, 0.012, 3], decay: [0.12, 0.46, 3], sustain: [0, 0.18, 2], release: [0.08, 0.4, 2],
        filter: ["lowpass", "bandpass"], cutoff: [220, 3600], resonance: [0.3, 6.8], envelope: [-1600, 2400],
        lfoTargets: ["pitch", "off"], lfoRate: [3, 10], pitchDepth: [90, 360], filterDepth: [0, 700],
        effectBias: { noise: 0.06, chorus: -0.36, delay: -0.2, bitcrush: 0.06, ring: -0.1, reverb: 0.02 },
      },
      rim: {
        oscOn: [true, chance(0.28), false, false, false],
        waves: ["square", "triangle"],
        octave: () => randInt(0, 1),
        gain: () => rand(0.07, 0.24, 2),
        attack: [0.001, 0.006, 3], decay: [0.025, 0.1, 3], sustain: [0, 0.04, 2], release: [0.025, 0.16, 2],
        filter: ["bandpass", "highpass"], cutoff: [900, 5200], resonance: [2.5, 12], envelope: [-1200, 1800],
        lfoTargets: ["off"], lfoRate: [0.1, 2], pitchDepth: [0, 20], filterDepth: [0, 300],
        effectBias: { noise: 0.12, chorus: -0.34, delay: -0.18, bitcrush: 0.18, ring: 0.12, reverb: -0.06 },
      },
      perc: {
        oscOn: [true, chance(0.38), chance(0.18), false, false],
        waves: ["sine", "triangle", "square", "saw"],
        octave: (index) => randInt(index === 0 ? -1 : 0, 1),
        gain: (index) => rand(index === 0 ? 0.1 : 0.04, 0.32, 2),
        attack: [0.001, 0.014, 3], decay: [0.045, 0.24, 3], sustain: [0, 0.18, 2], release: [0.04, 0.28, 2],
        filter: ["lowpass", "bandpass", "highpass"], cutoff: [280, 8500], resonance: [0.4, 9], envelope: [-1800, 4200],
        lfoTargets: ["off", "pitch", "filter"], lfoRate: [0.2, 9], pitchDepth: [0, 240], filterDepth: [0, 1100],
        effectBias: { noise: 0.16, chorus: -0.18, delay: -0.04, bitcrush: 0.18, ring: 0.12, reverb: 0.02 },
      },
    };

    const profiles = {
      clean: {
        oscOn: [true, true, chance(0.45), false, false],
        noise: chance(0.25), chorus: chance(0.65), delay: chance(0.35), bitcrush: chance(0.08), ring: chance(0.08), reverb: chance(0.35),
        driveMax: 0.16, crushMax: 0.18, ringMax: 0.18, delayMax: 0.22, reverbMax: 0.18,
      },
      balanced: {
        oscOn: [true, true, chance(0.8), chance(0.38), chance(0.22)],
        noise: chance(0.55), chorus: chance(0.65), delay: chance(0.55), bitcrush: chance(0.3), ring: chance(0.28), reverb: chance(0.55),
        driveMax: 0.42, crushMax: 0.48, ringMax: 0.38, delayMax: 0.38, reverbMax: 0.28,
      },
      industrial: {
        oscOn: [true, true, true, chance(0.72), chance(0.52)],
        noise: chance(0.78), chorus: chance(0.38), delay: chance(0.48), bitcrush: chance(0.62), ring: chance(0.55), reverb: chance(0.62),
        driveMax: 0.82, crushMax: 0.74, ringMax: 0.62, delayMax: 0.42, reverbMax: 0.36,
      },
    };

    const profile = profiles[mode] || profiles.balanced;
    const typeProfile = byType[type] || byType.lead;
    const characterProfile = characterProfiles[character] || characterProfiles.neutral;
    const motionProfile = motionProfiles[motion] || motionProfiles.subtle;
    const spaceProfile = spaceProfiles[space] || spaceProfiles.room;
    const transientProfile = transientProfiles[transient] || transientProfiles.punch;
    const densityProfile = densityProfiles[density] || densityProfiles.layered;
    const registerProfile = registerProfiles[register] || registerProfiles.mid;
    const wavePool = characterProfile.waveBias || typeProfile.waves;
    const scaledCutoff = [
      clamp(Math.round(typeProfile.cutoff[0] * characterProfile.cutoffScale * registerProfile.cutoffScale), 80, 12000),
      clamp(Math.round(typeProfile.cutoff[1] * characterProfile.cutoffScale * registerProfile.cutoffScale), 100, 12000),
    ];
    const applyRegisterOctave = (baseOctave, index) => {
      const wideShift = registerProfile.wide ? [-1, 0, 1, 0, 1, -1, 2, -2][index % 8] : 0;
      return clamp(baseOctave + registerProfile.shift + wideShift, -2, 2);
    };
    const biasedChance = (alreadyOn, key) => {
      const noiseRequired = noiseHeavyTypes.includes(type);
      const base =
        key === "noise" && !noiseRequired
          ? alreadyOn
            ? 0.28
            : 0.06
          : alreadyOn
            ? 0.68
            : 0.18;
      return chance(clamp(
        base +
          (typeProfile.effectBias[key] || 0) +
          (characterProfile.effectBias[key] || 0) +
          (spaceProfile[key] || 0),
        0.02,
        0.96
      ));
    };
    const effectOn = {
      noise: biasedChance(profile.noise, "noise"),
      chorus: biasedChance(profile.chorus, "chorus"),
      delay: biasedChance(profile.delay, "delay"),
      bitcrush: biasedChance(profile.bitcrush, "bitcrush"),
      ring: biasedChance(profile.ring, "ring"),
      reverb: biasedChance(profile.reverb, "reverb"),
    };

    if (noiseHeavyTypes.includes(type)) {
      effectOn.noise = true;
    }

    const isPercussiveType = ["kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc"].includes(type);
    const shouldEnableLayer = (index) => {
      const denseCharacterBonus = ["thick", "dreamy", "buzzy", "metallic", "glassy"].includes(character) ? 0.12 : 0;
      const denseSpaceBonus = ["wide", "scattered", "echo"].includes(space) ? 0.08 : 0;
      const denseMotionBonus = ["pulse", "wobble", "vibrato", "chaotic"].includes(motion) ? 0.06 : 0;
      const densityExtra = {
        lean: 0,
        focused: 0.04,
        layered: 0.1,
        unison: 0.34,
        stacked: 0.44,
        swarm: 0.56,
      }[density] || 0;
      const upperLayerDropoff = Math.max(0, index - 2) * densityProfile.upperDropoff;
      const profileFallback = clamp(
        (mode === "clean" ? 0.12 : mode === "industrial" ? 0.5 : 0.34) +
          denseCharacterBonus +
          denseSpaceBonus +
          denseMotionBonus -
          upperLayerDropoff +
          densityProfile.profileBias,
        0.04,
        0.82
      );
      const typeFallback = clamp(
        (isPercussiveType ? 0.08 : type === "pad" ? 0.62 : type === "lead" ? 0.48 : type === "pluck" ? 0.36 : type === "bass" ? 0.2 : 0.28) +
          denseCharacterBonus +
          denseSpaceBonus -
          upperLayerDropoff +
          densityProfile.typeBias,
        0.03,
        0.86
      );
      const profileLayer = profile.oscOn[index] ?? chance(profileFallback);
      const typeLayer = typeProfile.oscOn[index] ?? chance(typeFallback);

      if (profileLayer && typeLayer) return true;

      if (!isPercussiveType && index >= 3 && densityExtra > 0) {
        return chance(clamp(densityExtra + denseCharacterBonus + denseSpaceBonus - upperLayerDropoff, 0, 0.72));
      }

      return false;
    };

    // Drawn waves: rare in clean patches, common in chaos; never for kick/tom,
    // which need a pure body. Gritty characters get jagged shapes.
    const drawWaveChance = type === "kick" || type === "tom" ? 0 : { clean: 0.04, balanced: 0.1, industrial: 0.18 }[mode] ?? 0.1;
    const jaggedWaves = ["gritty", "buzzy", "metallic"].includes(character);

    // Unison follows density; FM, sync and wavetables appear by character and
    // quality. Drums stay simple so their pitch drops and transients read.
    const wildness = { clean: 0.4, balanced: 1, industrial: 1.5 }[mode] ?? 1;
    const rollOscillatorExtras = (index) => {
      const unisonByDensity = {
        unison: index < 2 ? [3, 5, 12, 30] : null,
        swarm: index < 3 ? [5, 7, 20, 45] : null,
        stacked: index < 2 && chance(0.5) ? [2, 3, 10, 22] : null,
      }[density];
      const pitchedPad = ["pad", "lead"].includes(type) && index < 2 && chance(0.2);
      const unison = isPercussiveType ? null : unisonByDensity || (pitchedPad ? [3, 3, 10, 25] : null);

      const fmChance = (["metallic", "glassy", "bright"].includes(character) ? 0.2 : 0.06) * wildness;
      const syncChance = (["buzzy", "gritty", "metallic"].includes(character) && ["lead", "bass", "pluck"].includes(type) ? 0.2 : 0.05) * wildness;
      const modAllowed = !["kick", "tom", "hat", "cymbal", "clap", "snare"].includes(type);
      const modRoll = Math.random();
      const mod = !modAllowed ? "none" : modRoll < fmChance ? "fm" : modRoll < fmChance + syncChance ? "sync" : "none";
      // A third of pitched oscillators play a wavetable.
      const tableOn = !isPercussiveType && chance(1 / 3);

      return {
        unison: unison ? randInt(unison[0], unison[1]) : 1,
        unisonSpread: unison ? randInt(unison[2], unison[3]) : 20,
        // Now and then a narrower pulse or a leaning wave.
        skew: chance(0.2) ? rand(-0.6, 0.6, 2) : 0,
        mod,
        modAmount: mod === "fm" ? rand(0.5, 2 + 2 * wildness, 2) : mod === "sync" ? rand(1.5, 2.5 + wildness * 1.5, 2) : 2,
        modRatio: mod === "fm" ? pick([1, 1, 2, 3, 0.5, 1.5]) : 1,
        ...(tableOn ? { type: "table", table: pick(builtInTables).id, tablePosition: rand(0, 1, 2) } : {}),
      };
    };

    // Every patch needs a sound source: if no oscillator ends up on and noise
    // is off, turn on noise for noise-driven types or the first oscillator.
    const oscillatorLocked = (osc) => isLocked("group-oscillators") || isLocked(`osc-${osc.id}`);
    const layerOn = oscillators.map((osc, index) => (oscillatorLocked(osc) ? osc.enabled : shouldEnableLayer(index)));
    if (!layerOn.some(Boolean) && !effectOn.noise) {
      if (noiseHeavyTypes.includes(type) || isLocked("group-oscillators")) effectOn.noise = true;
      else layerOn[oscillators.findIndex((osc) => !oscillatorLocked(osc))] = true;
    }

    // Wide and Scattered spaces spread the oscillators across the stereo field.
    const enabledCount = layerOn.filter(Boolean).length;
    // Register: the first oscillator that sounds is the main one and sits on
    // the played note, so what you hear matches the key you press. Layers
    // above it are quieter the higher they go, and only bass, kick and tom
    // reach below the note. Hats, cymbals and claps are mostly noise, so
    // their tonal layer may sit high.
    const mainIndex = layerOn.findIndex(Boolean);
    const canGoLow = ["bass", "kick", "tom"].includes(type);
    const pinMain = !["hat", "cymbal", "clap"].includes(type);
    const layerPlans = oscillators.map((osc, index) => {
      const baseOctave = densityProfile.unison && !isPercussiveType ? typeProfile.octave(index > 1 ? 1 : index) : typeProfile.octave(index);
      let octave = index === mainIndex && pinMain && !canGoLow ? 0 : applyRegisterOctave(baseOctave, index);
      if (!canGoLow) octave = Math.max(0, octave);
      return { octave, gain: clamp(typeProfile.gain(index) * densityProfile.gainScale, 0, 0.8) };
    });
    const mainGain = layerPlans[mainIndex]?.gain ?? 0.3;
    const mainOctave = layerPlans[mainIndex]?.octave ?? 0;
    if (!isLocked("group-oscillators")) {
      setOscillators((current) =>
        current.map((osc, index) => {
          if (isLocked(`osc-${osc.id}`)) return osc;
          const drawn = chance(drawWaveChance);
          const detuneRange = type === "kick" ? 8 : Math.round(14 * densityProfile.detuneScale * (register === "spread" ? 1.15 : 1));
          const { octave, gain: plannedGain } = layerPlans[index];
          const above = octave - mainOctave;
          const nextGain = index === mainIndex || above <= 0 ? plannedGain : Math.min(plannedGain, mainGain * (above >= 2 ? 0.4 : 0.7));

          return {
            ...osc,
            enabled: layerOn[index],
            added: layerOn[index],
            type: drawn ? "draw" : pick(wavePool),
            wave: drawn ? randomWaveShape({ jagged: jaggedWaves }) : osc.wave,
            octave,
            detune: randInt(-detuneRange, detuneRange),
            gain: Number(nextGain.toFixed(2)),
            phase: 0,
            pan: layerOn[index] ? getSpacePan(space, layerOn.slice(0, index).filter(Boolean).length, enabledCount) : 0,
            ...rollOscillatorExtras(index),
          };
        })
      );
    }

    let nextFilterType = filterType;
    if (!isLocked("group-filter")) {
      const formantChance = ["hollow", "dreamy", "glassy"].includes(character) ? 0.18 : 0.04;
      const combChance = character === "metallic" ? 0.2 : 0.03;
      const filterRoll = Math.random();
      const specialFilter = isPercussiveType && type !== "perc" ? null : filterRoll < formantChance ? "formant" : filterRoll < formantChance + combChance ? "comb" : null;
      nextFilterType = specialFilter || pick(characterProfile.forceFilter || typeProfile.filter);
      setFilterEnabled(chance(0.95));
      setFilterType(nextFilterType);
      setFilterVowel(rand(0, 4, 2));

      const secondFilter = chance(mode === "industrial" ? 0.45 : 0.25);
      setFilter2Enabled(secondFilter);
      if (secondFilter) {
        const cleanup = chance(0.6);
        setFilter2Type(cleanup ? "highpass" : pick(["bandpass", "notch", "lowpass"]));
        const filter2Cutoff = cleanup ? randInt(60, type === "bass" || type === "kick" ? 120 : 400) : randInt(400, 6000);
        setFilter2Cutoff(filter2Cutoff);
        setFilter2Resonance(Math.min(rand(0.5, cleanup ? 2 : 8, 1), maxResonanceAt(filter2Cutoff)));
        setFilter2Routing(chance(0.75) ? "serial" : "parallel");
      }
    }

    // The filter envelope (an envelope routed to Filter 1) gets its own
    // timing, shaped by the transient.
    const filterEnvelope = {
      attack: clamp(rand(...typeProfile.attack, 3) * transientProfile.attack, 0.001, 1.5),
      decay: clamp(rand(...typeProfile.decay, 3) * transientProfile.decay * rand(0.6, 1.6), 0.005, 2),
      sustain: clamp(type === "pluck" || isPercussiveType ? rand(0, 0.25) : rand(0.15, 0.8), 0, 1),
      release: clamp(rand(...typeProfile.release, 2) * transientProfile.release, 0.02, 3),
      amount: randInt(...typeProfile.envelope),
    };

    // Pre-filter drive lives in the Drive section, so only Drive's lock holds it.
    const filterDriveChance = ["gritty", "buzzy"].includes(character) || mode === "industrial" ? 0.5 : 0.15;
    setIfUnlocked(setFilterDrive, chance(filterDriveChance) ? rand(0.1, 0.4 + 0.3 * (wildness - 1), 2) : 0, "group-texture");

    setIfUnlocked(setAttack, clamp(rand(...typeProfile.attack) * transientProfile.attack, 0.001, 1), "group-envelope");
    setIfUnlocked(setDecay, clamp(rand(...typeProfile.decay) * transientProfile.decay, 0.001, 1), "group-envelope");
    setIfUnlocked(setSustain, clamp(rand(...typeProfile.sustain) * transientProfile.sustain, 0, 1), "group-envelope");
    setIfUnlocked(setRelease, clamp(rand(...typeProfile.release) * transientProfile.release, 0.01, 2), "group-envelope");

    // Guard against piercing sounds: pitched types don't get a narrow
    // bandpass up high (thin and whistly), and resonance shrinks as the
    // cutoff rises, since a resonant peak at 5-10 kHz is where ears hurt.
    const thinBandpass = !isPercussiveType && nextFilterType === "bandpass";
    const rolledCutoff = randInt(Math.min(...scaledCutoff), Math.max(...scaledCutoff));
    const nextCutoff = isLocked("group-filter") ? filterCutoff : thinBandpass ? Math.min(rolledCutoff, 2800) : rolledCutoff;
    setIfUnlocked(setFilterCutoff, nextCutoff, "group-filter");
    setIfUnlocked(setFilterResonance, clamp(rand(typeProfile.resonance[0], mode === "clean" ? Math.min(typeProfile.resonance[1], 4.8) : typeProfile.resonance[1], 1) + characterProfile.resonanceAdd, 0.1, maxResonanceAt(nextCutoff)), "group-filter");

    const allowedMotionTargets = motionProfile.targets.filter((target) => typeProfile.lfoTargets.includes(target) || target === "off");
    const nextTarget = pick(allowedMotionTargets.length > 0 ? allowedMotionTargets : ["off"]);
    const rolledLfoRate = rand(Math.max(typeProfile.lfoRate[0], motionProfile.rate[0]), motionProfile.rate[1], 2);
    const rolledLfoDepth = nextTarget === "pitch" ? randInt(...motionProfile.pitchDepth) : randInt(...motionProfile.filterDepth);

    const noiseLocked = isLocked("group-noise");
    if (!noiseLocked) setNoiseEnabled(effectOn.noise);
    if (!isLocked("group-chorus")) setChorusEnabled(effectOn.chorus);
    if (!isLocked("group-delay")) setDelayEnabled(effectOn.delay);
    if (!isLocked("group-crush")) setBitcrushEnabled(effectOn.bitcrush);
    if (!isLocked("group-ring")) setRingModEnabled(effectOn.ring);
    if (!isLocked("group-reverb")) setReverbEnabled(effectOn.reverb);

    const noiseHeavyType = noiseHeavyTypes.includes(type);
    const noiseMin = type === "snare" || type === "clap" ? 0.012 : noiseHeavyType ? 0.05 : 0.002;
    const noiseMax = type === "snare" || type === "clap" ? 0.052 : noiseHeavyType ? 0.16 : mode === "industrial" || character === "gritty" ? 0.032 : 0.018;
    if (!noiseLocked) {
      setNoiseLevel(effectOn.noise ? rand(noiseMin * transientProfile.noiseScale, noiseMax * transientProfile.noiseScale, 3) : 0);
      // Each type has its noise color, and snares and claps get a snap.
      const color = getTypeNoiseColor(type, nextCutoff);
      setNoiseFilterType(color.noiseFilterType);
      setNoiseColor(color.noiseColor);
      setNoiseResonance(color.noiseResonance);
      setNoiseSnap(getTypeNoiseSnap(type));
    }
    setIfUnlocked(setDrive, clamp(rand(type === "kick" ? 0.08 : mode === "industrial" ? 0.18 : 0, profile.driveMax, 2) + characterProfile.driveAdd, 0, 1), "group-texture");
    if (!isLocked("group-texture")) {
      setDriveEnabled(chance(0.9));
      setDistortionType(characterProfile.distortion ? pick(characterProfile.distortion) : mode === "clean" ? pick(["softClip", "asymmetric"]) : pick(distortionTypes));
    }

    setIfUnlocked(setChorusMix, effectOn.chorus ? rand(...spaceProfile.chorusMix, 2) : 0, "group-chorus");
    setIfUnlocked(setChorusRate, rand(0.1, 2.4, 2), "group-chorus");
    setIfUnlocked(setChorusDepthMs, rand(0, type === "pad" ? 18 : mode === "clean" ? 10 : 16, 1), "group-chorus");

    // Rolled as a time that suits the sound (a short slap, a longer echo),
    // then played as the nearest note length at the current BPM.
    const rolledDelay = spaceProfile.delayTime ? rand(...spaceProfile.delayTime, 2) : rand(type === "kick" ? 0.04 : 0.05, type === "pluck" ? 0.42 : 0.65, 2);
    setIfUnlocked(setDelayTime, rolledDelay, "group-delay");
    setIfUnlocked(setDelaySync, true, "group-delay");
    setIfUnlocked(setDelayDivision, nearestDivision(rolledDelay, autoTempo, delayDivisions), "group-delay");
    setIfUnlocked(setDelayFeedback, effectOn.delay ? rand(...spaceProfile.delayFeedback, 2) : 0, "group-delay");
    setIfUnlocked(setDelayMix, effectOn.delay ? rand(...spaceProfile.delayMix, 2) : 0, "group-delay");

    setIfUnlocked(setBitcrushBits, effectOn.bitcrush ? randInt(4, 14) : 16, "group-crush");
    setIfUnlocked(setBitcrushAmount, effectOn.bitcrush ? rand(0.08, profile.crushMax, 2) : 0, "group-crush");
    setIfUnlocked(setRingModRatio, ringRateToRatio(randInt(20, 360)), "group-ring");
    setIfUnlocked(setRingModMix, effectOn.ring ? rand(0.04, profile.ringMax, 2) : 0, "group-ring");
    const nextToneCutoff = clamp(Math.round(randInt(type === "bass" || type === "kick" ? 800 : mode === "industrial" ? 1200 : 2800, 12000) * characterProfile.toneScale), 400, 16000);
    setIfUnlocked(setToneCutoff, nextToneCutoff, "group-texture");

    setIfUnlocked(setToneResonance, Math.min(rand(0.2, mode === "industrial" ? 6.5 : 4.2, 1), maxResonanceAt(nextToneCutoff)), "group-texture");

    setIfUnlocked(setReverbDecay, rand(...spaceProfile.reverbDecay, 2), "group-reverb");
    setIfUnlocked(setReverbMix, effectOn.reverb ? rand(...spaceProfile.reverbMix, 2) : 0, "group-reverb");

    if (!isLocked("group-voice")) {
      const monoRoll = Math.random();
      const monoChance = type === "bass" ? 0.4 : type === "lead" ? 0.3 : type === "pluck" ? 0.1 : 0;
      setVoiceMode(monoRoll < monoChance * 0.6 ? "legato" : monoRoll < monoChance ? "mono" : "poly");
      setGlideTime(rand(0.03, mode === "industrial" ? 0.35 : 0.22, 3));
    }

    // The struck object joins about a quarter of patches, most often
    // percussive and plucked ones.
    if (!isLocked("group-object")) {
      const objectChance = isPercussiveType || type === "pluck" ? 0.35 : 0.2;
      const shape = pick(modalShapes);
      setModal({
        ...modal,
        enabled: chance(objectChance),
        shape: shape.id,
        material: pick(modalMaterials).id,
        strikeU: shape.strike[0],
        strikeV: shape.strike[1],
        hardness: rand(0.25, 0.95, 2),
        decay: rand(0.4, 1.8, 2),
        stretch: rand(-0.15, 0.15, 2),
        level: rand(0.3, 0.8, 2),
      });
    }

    // The sampler: never its audio or its on/off; a new region of the
    // audible part, frame count, cut and Position.
    const recording = getSample(sample.sampleId);
    if (recording && !isLocked("group-sample")) {
      const audible = findAudibleRegion(recording);
      const span = audible.end - audible.start;
      const length = Math.min(span, rand(Math.min(0.1, span), Math.min(3, span), 3));
      const start = audible.start + Math.random() * Math.max(0, span - length);
      setSample({
        ...sample,
        start,
        end: start + length,
        frames: pick([16, 32, 64, 64, 128]),
        method: pick(cutMethods)[0],
        position: rand(0, 1, 2),
      });
    }

    setIfUnlocked(setChorusSync, true, "group-chorus");
    setIfUnlocked(setChorusDivision, pick(["4/1", "2/1", "1/1", "1/2", "1/4"]), "group-chorus");

    if (!isLocked("group-ott")) {
      const ottChance = { clean: 0.08, balanced: 0.3, industrial: 0.55 }[mode] ?? 0.3;
      setOttEnabled(chance(ottChance));
      setOttDepth(rand(0.3, mode === "clean" ? 0.5 : 0.9, 2));
    }

    // Modulators follow the categories the way the old LFO and shapers did:
    // motion sets how often shapes appear and how fast loops run, transient
    // stretches one-shots, quality sets intensity. Routes from playing
    // sources (velocity, mod wheel...) are kept.
    if (!isLocked("group-modulators") && !isLocked("group-routing")) {
      const motionBonus = { still: -0.1, subtle: 0, pulse: 0.12, wobble: 0.15, vibrato: 0.05, chaotic: 0.2 }[motion] ?? 0;
      const baseChance = clamp(({ clean: 0.12, balanced: 0.25, industrial: 0.4 }[mode] ?? 0.25) + motionBonus, 0, 0.8);
      const rolledShapers = createDefaultShapers().map((slot, index) =>
        rollShaper(slot, {
          type,
          quality: mode,
          motionId: motion,
          motionRate: motionProfile.rate,
          transientScale: transientProfile.decay,
          activeChance: baseChance * [1, 0.7, 0.5][index],
        })
      );
      let generated = migrateLegacyModulation({ lfoTarget: nextTarget, lfoRate: rolledLfoRate, lfoDepth: rolledLfoDepth, shapers: rolledShapers, modMatrix: [] });
      // Formant and comb filters have no cutoff for an envelope to sweep.
      if (nextFilterType !== "formant" && nextFilterType !== "comb") generated = addFilterEnvelope(generated, filterEnvelope).modulation;
      generated = addPitchDrop(generated, type);
      setModulation((current) =>
        sanitizeModulation({
          modulators: generated.modulators,
          routes: [...generated.routes, ...current.routes.filter((route) => builtinSources.some((source) => source.id === route.source))],
        })
      );
    }

    // Drums replace the general roll with their own recipe.
    const drum = drumRecipe(type, mode);
    if (drum) applyDrumRecipe(drum, setters, isLocked);
  }



  // Chaos: every unlocked setting rolled evenly across its whole range.
  // Switches are 50/50, choices equally likely, and frequencies, rates and
  // times spread on a log scale (so each octave or doubling is equally
  // likely, rather than mostly highs). Two guards stay on: at least one
  // sound source, and resonance capped at high cutoffs to protect ears.
  function chaosParameters() {
    cutAllSound();
    checkpoint();
    const coin = () => Math.random() < 0.5;
    const uniform = (min, max) => min + Math.random() * (max - min);
    const logUniform = (min, max) => min * (max / min) ** Math.random();
    const round = (value, decimals) => Number(value.toFixed(decimals));
    const divisions = Object.keys(shaperDivisions);
    const unlocked = (key) => !isLocked(key);

    // The categories only steer Randomize, so Chaos leaves them as they are.

    const oscillatorsFree = unlocked("group-oscillators");
    let nextOscillators = oscillators;
    if (oscillatorsFree) {
      nextOscillators = oscillators.map((osc) => {
        if (isLocked(`osc-${osc.id}`)) return osc;
        const on = coin();
        const mod = pick(["none", "fm", "sync"]);
        const type = pick(waveTypes);
        return {
          ...osc,
          added: on,
          enabled: on,
          type,
          wave: type === "draw" ? randomWaveShape({ jagged: coin() }) : osc.wave,
          octave: randInt(-2, 2),
          detune: randInt(-50, 50),
          gain: round(uniform(0, 0.8), 2),
          pan: round(uniform(-1, 1), 2),
          phase: 0,
          unison: randInt(1, 7),
          unisonSpread: randInt(0, 100),
          skew: round(uniform(-0.9, 0.9), 2),
          mod,
          modAmount: mod === "sync" ? round(uniform(1, 8), 2) : round(uniform(0, 10), 2),
          modRatio: pick(fmRatios),
          table: pick(builtInTables).id,
          tablePosition: round(uniform(0, 1), 2),
        };
      });
    }

    const noiseFree = unlocked("group-noise");
    const nextNoise = noiseFree ? coin() : noiseEnabled;
    if (noiseFree) {
      setNoiseEnabled(nextNoise);
      setNoiseLevel(round(uniform(0, 0.3), 3));
      setNoiseFilterType(pick(noiseFilterTypes)[0]);
      setNoiseColor(Math.round(logUniform(100, 12000)));
      setNoiseResonance(round(uniform(0.1, 10), 1));
      setNoiseSnap(pick(noiseSnaps)[0]);
    }

    let nextModal = modal;
    if (unlocked("group-object")) {
      nextModal = {
        ...modal,
        enabled: coin(),
        shape: pick(modalShapes).id,
        material: pick(modalMaterials).id,
        strikeU: round(uniform(0, 1), 2),
        strikeV: round(uniform(0, 1), 2),
        hardness: round(uniform(0, 1), 2),
        decay: round(logUniform(0.1, 4), 2),
        stretch: round(uniform(-0.5, 0.5), 2),
        level: round(uniform(0, 1), 2),
      };
      setModal(nextModal);
    }

    // The sampler: anything but its audio, including switching it off.
    let nextSample = sample;
    const recording = getSample(sample.sampleId);
    if (recording && unlocked("group-sample")) {
      const length = Math.min(recording.seconds, maxRegionSeconds, logUniform(0.05, Math.max(0.06, Math.min(recording.seconds, maxRegionSeconds))));
      const start = Math.random() * Math.max(0, recording.seconds - length);
      nextSample = {
        ...sample,
        enabled: coin(),
        start,
        end: start + length,
        frames: Math.round(uniform(2, 128)),
        method: pick(cutMethods)[0],
        channel: recording.channels.length > 1 ? pick(["mono", "left", "right", "stereo"]) : "mono",
        reverse: coin(),
        normalize: coin(),
        position: round(uniform(0, 1), 2),
        level: round(uniform(0.2, 1), 2),
        octave: Math.round(uniform(-2, 2)),
      };
      setSample(nextSample);
    }
    const sampleSounds = Boolean(recording) && nextSample.enabled;

    // At least one source: turn on an unlocked oscillator (and the
    // Oscillators switch) if nothing sounds, or else audible noise.
    const oscillatorsSound = oscillatorsEnabled && nextOscillators.some((osc) => osc.enabled);
    if (!oscillatorsSound && !nextNoise && !nextModal.enabled && !sampleSounds) {
      const free = nextOscillators.filter((osc) => oscillatorsFree && !isLocked(`osc-${osc.id}`));
      if (free.length) {
        const chosen = pick(free).id;
        nextOscillators = nextOscillators.map((osc) => (osc.id === chosen ? { ...osc, added: true, enabled: true, gain: Math.max(osc.gain, 0.2) } : osc));
        setOscillatorsEnabled(true);
      } else if (noiseFree) {
        setNoiseEnabled(true);
        setNoiseLevel((level) => Math.max(level, 0.05));
      }
    }
    if (oscillatorsFree) setOscillators(nextOscillators);

    if (unlocked("group-voice")) {
      setVoiceMode(pick(voiceModes));
      // Log scale from 1 ms, snapped to the slider's 5 ms steps, so the
      // shortest glides land on 0 (no glide): about 13% of rolls.
      setGlideTime(round(Math.round(logUniform(0.001, 1) / 0.005) * 0.005, 3));
    }
    if (unlocked("group-envelope")) {
      setAttack(round(logUniform(0.001, 1), 3));
      setDecay(round(logUniform(0.001, 1), 3));
      setSustain(round(uniform(0, 1), 2));
      setRelease(round(logUniform(0.01, 2), 2));
    }

    if (unlocked("group-filter")) {
      const cutoff = Math.round(logUniform(80, 12000));
      const cutoff2 = Math.round(logUniform(20, 16000));
      setFilterEnabled(coin());
      setFilterType(pick(filterTypes));
      setFilterCutoff(cutoff);
      setFilterResonance(round(uniform(0.1, maxResonanceAt(cutoff)), 1));
      setFilterVowel(round(uniform(0, 4), 2));
      setFilter2Enabled(coin());
      setFilter2Type(pick(filter2Types));
      setFilter2Cutoff(cutoff2);
      setFilter2Resonance(round(uniform(0.1, maxResonanceAt(cutoff2)), 1));
      setFilter2Routing(coin() ? "serial" : "parallel");
    }

    if (unlocked("group-modulators") && unlocked("group-routing")) {
      // As many LFOs and envelopes as the panel allows (each count equally
      // likely), and 0-2 routes from every source, modulators and playing
      // sources alike. If that's more than the route limit, a random subset
      // is kept.
      let next = { modulators: [], routes: [] };
      const addRoutes = (id) => {
        for (let i = randInt(0, 2); i > 0; i--) {
          const target = pick(modTargets);
          next.routes.push({ source: id, target: target.id, amount: round(uniform(-target.range, target.range), target.decimals) });
        }
      };
      for (let i = randInt(0, maxLfos); i > 0; i--) {
        const id = nextModulatorId(next.modulators, "lfo");
        const wave = pick(lfoWaves).id;
        next.modulators.push(
          createLfo(id, {
            enabled: coin(),
            polarity: coin() ? "bipolar" : "unipolar",
            wave,
            shape: wave === "custom" ? randomWaveShape({ jagged: coin() }) : buildPreset(wave),
            sync: coin(),
            division: pick(divisions),
            rate: round(logUniform(0.02, 80), 2),
          })
        );
        addRoutes(id);
      }
      for (let i = randInt(0, maxEnvelopes); i > 0; i--) {
        const id = nextModulatorId(next.modulators, "env");
        next.modulators.push(
          createEnvelope(id, {
            enabled: coin(),
            polarity: coin() ? "bipolar" : "unipolar",
            style: coin() ? "adsr" : "curve",
            attack: round(logUniform(0.001, 4), 3),
            decay: round(logUniform(0.001, 4), 3),
            sustain: round(uniform(0, 1), 2),
            release: round(logUniform(0.01, 6), 2),
            shape: randomWaveShape({ jagged: coin() }),
            sync: coin(),
            division: pick(divisions),
            length: round(logUniform(0.02, 8), 2),
          })
        );
        addRoutes(id);
      }
      builtinSources.forEach((source) => addRoutes(source.id));
      // Shuffle so the route limit drops a random subset, not the last ones.
      for (let i = next.routes.length - 1; i > 0; i--) {
        const j = randInt(0, i);
        [next.routes[i], next.routes[j]] = [next.routes[j], next.routes[i]];
      }
      setModulation(sanitizeModulation(next));
    }

    if (unlocked("group-texture")) {
      const tone = Math.round(logUniform(400, 16000));
      setDriveEnabled(coin());
      setDistortionType(pick(distortionTypes));
      setDrive(round(uniform(0, 1), 2));
      setFilterDrive(round(uniform(0, 1), 2));
      setToneCutoff(tone);
      setToneResonance(round(uniform(0.1, Math.min(8, maxResonanceAt(tone))), 1));
    }
    if (unlocked("group-ott")) {
      setOttEnabled(coin());
      setOttDepth(round(uniform(0, 1), 2));
    }
    if (unlocked("group-crush")) {
      setBitcrushEnabled(coin());
      setBitcrushBits(randInt(2, 16));
      setBitcrushAmount(round(uniform(0, 1), 2));
    }
    if (unlocked("group-ring")) {
      setRingModEnabled(coin());
      setRingModRatio(pick(ringRatios));
      setRingModMix(round(uniform(0, 1), 2));
    }
    if (unlocked("group-chorus")) {
      setChorusEnabled(coin());
      setChorusMix(round(uniform(0, 1), 2));
      setChorusRate(round(logUniform(0.05, 8), 2));
      setChorusSync(true);
      setChorusDivision(pick(divisions));
      setChorusDepthMs(round(uniform(0, 18), 1));
    }
    if (unlocked("group-delay")) {
      setDelayEnabled(coin());
      setDelayTime(round(logUniform(0.04, 1.2), 2));
      setDelaySync(true);
      setDelayDivision(pick(delayDivisions));
      setDelayFeedback(round(uniform(0, 0.85), 2));
      setDelayMix(round(uniform(0, 0.75), 2));
    }
    if (unlocked("group-reverb")) {
      setReverbEnabled(coin());
      setReverbDecay(round(logUniform(0.2, 6), 2));
      setReverbMix(round(uniform(0, 0.75), 2));
    }
  }

  function getAudioContext() {
    if (!audioContextRef.current) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      audioContextRef.current = new AudioContext();

      const analyser = audioContextRef.current.createAnalyser();
      // Long window so period detection still works for low notes.
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0.45;
      analyser.connect(audioContextRef.current.destination);
      outputAnalyserRef.current = analyser;
      masterBusRef.current = createMasterBus(audioContextRef.current, analyser, { ottEnabled, ottDepth });
      // Chorus, delay and reverb are shared by every note (see createEffectsBus).
      effectsBusRef.current = createEffectsBus(audioContextRef.current, masterBusRef.current.input, getEffectsSettings(soundRef.current));
      loadBitcrusherModule(audioContextRef.current).catch(() => {});
    }
    // The context is created at page load, before any click, so the worklet
    // processors are ready for the first note. Browsers keep it suspended
    // until a click or key press; every note and gesture resumes it.
    if (audioContextRef.current.state === "suspended") audioContextRef.current.resume().catch(() => {});
    return audioContextRef.current;
  }

  // Switching to another sound stops the one before, all of it: every note
  // still sounding (held or releasing) slides down in pitch like a tape
  // stopping and fades out (`cutSeconds`), and the shared echo and reverb
  // fade with it, their tails included; a fresh effects bus takes over.
  const cutSeconds = 0.32;
  function cutAllSound() {
    const audioContext = audioContextRef.current;
    if (!audioContext) return;
    const now = audioContext.currentTime;
    activeVoicesRef.current.forEach((voice) => {
      voice.released = true;
      voice.pitchDrop?.(now, cutSeconds);
      const gain = voice.outputNode.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(0, now + cutSeconds);
      [...voice.sources, ...voice.lfos].forEach((source) => {
        try {
          source.stop(now + cutSeconds + 0.02);
        } catch {
          // Already stopped.
        }
      });
      setTimeout(() => {
        try {
          voice.sources.forEach((source) => source.disconnect());
          voice.lfos.forEach((lfo) => lfo.disconnect());
          voice.lfoGains.forEach((node) => node.disconnect());
          voice.nodes.forEach((node) => node.disconnect());
        } catch {
          // Best-effort cleanup.
        }
      }, (cutSeconds + 0.1) * 1000);
    });
    activeVoicesRef.current = [];
    lightningRef.current?.releaseAll();
    keyboardVoicesRef.current = {};
    setActiveKeyboardNotes({});
    monoRef.current = { voice: null, held: [], lastFrequency: null, nextId: monoRef.current.nextId };
    effectsBusRef.current?.retire(cutSeconds);
    effectsBusRef.current = createEffectsBus(audioContext, masterBusRef.current.input, getEffectsSettings(soundRef.current));
  }

  function removeVoice(voice) {
    activeVoicesRef.current = activeVoicesRef.current.filter((v) => v !== voice);
  }

  function enforceVoiceLimit() {
    const activeVoices = activeVoicesRef.current.filter((voice) => !voice.released);
    const voicesToRelease = Math.max(0, activeVoices.length - maxLiveVoices + 1);

    activeVoices.slice(0, voicesToRelease).forEach(releaseVoice);
  }

  function releaseVoice(voice) {
    if (!voice) return;
    const audioContext = audioContextRef.current;
    if (!audioContext) return;
    if (voice.released) return;
    voice.released = true;
    if (voice.lightning) lightningRef.current?.release(voice);
    rebalanceHeldVoices();

    const now = audioContext.currentTime;
    const releaseTime = voiceEnabled && shapingEnabled ? clamp(release, 0.045, 2.5) : 0.045;
    releaseVoiceAt(voice, now, releaseTime);

    // Echo and reverb tails ring on in the shared effects bus, so the voice
    // itself is done once its release has finished.
    const lifetime = releaseTime + 0.5;

    setTimeout(() => {
      try {
        voice.sources.forEach((source) => source.disconnect());
        voice.lfos.forEach((lfo) => lfo.disconnect());
        voice.lfoGains.forEach((gain) => gain.disconnect());
        voice.nodes.forEach((node) => node.disconnect());
      } catch {
        // Disconnect is best-effort cleanup for expired voices.
      }
      removeVoice(voice);
    }, lifetime * 1000);
  }

  useEffect(() => {
    masterBusRef.current?.setOtt(ottEnabled && effectsEnabled, ottDepth);
  }, [ottEnabled, ottDepth, effectsEnabled]);

  // The sampler's wavetables: rebuilt when the settings that shape them
  // change, after edits pause (a big table takes a moment to build).
  // Level, Position and Octave don't rebuild anything.
  const [sampleTableIds, setSampleTableIds] = useState([]);
  const [resampling, setResampling] = useState(false);
  const sampleShapeKey = JSON.stringify([sample.sampleId, sample.start, sample.end, sample.frames, sample.method, sample.channel, sample.reverse, sample.normalize]);
  useEffect(() => {
    let cancelled = false;
    const ready = getSampleTableIds(sample).every(hasTable);
    const timer = setTimeout(() => {
      buildSampleTables(sample)
        .then((ids) => {
          if (!cancelled) setSampleTableIds(ids);
        })
        .catch(() => {});
    }, ready ? 0 : 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // sampleShapeKey holds every setting that shapes the tables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sampleShapeKey]);

  useEffect(() => {
    const mono = monoRef.current;
    if (mono.voice) releaseVoice(mono.voice);
    monoRef.current = { voice: null, held: [], lastFrequency: null, nextId: mono.nextId };
    // Only a mode change should reset the mono voice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceMode]);

  // Every setting the voice engine reads, gathered for buildVoice.
  const sound = {
    version: soundVersion,
    // A switched-off group or category is applied here, so its settings stay
    // as they were: Sources off silences every source, Oscillators off
    // its oscillators; Shaping off is Voice, Filter and Modulation all off:
    // Voice off is an instant gate, Filter off bypasses both filters,
    // Modulation off drops every route.
    oscillators: oscillatorsEnabled && sourcesEnabled ? oscillators : oscillators.map((osc) => ({ ...osc, enabled: false })),
    attack: voiceEnabled && shapingEnabled ? attack : 0.003,
    decay: voiceEnabled && shapingEnabled ? decay : 0.001,
    sustain: voiceEnabled && shapingEnabled ? sustain : 1,
    release: voiceEnabled && shapingEnabled ? release : 0.02,
    filterEnabled: filterEnabled && filterSectionEnabled && shapingEnabled,
    filterType,
    filterCutoff,
    filterResonance,
    filterDrive,
    filterVowel,
    filter2Enabled: filter2Enabled && filterSectionEnabled && shapingEnabled,
    filter2Type,
    filter2Cutoff,
    filter2Resonance,
    filter2Routing,
    modal: sourcesEnabled ? modal : { ...modal, enabled: false },
    // The sampler's tables are built from its settings after a short pause
    // (see sampleTableIds); until then the last built ones keep playing.
    sample: { ...sample, enabled: sample.enabled && sourcesEnabled, tables: sampleTableIds },
    modulation: modulationEnabled && shapingEnabled ? modulation : { modulators: modulation.modulators, routes: [] },
    noiseEnabled: noiseEnabled && sourcesEnabled,
    noiseLevel,
    noiseFilterType,
    noiseColor,
    noiseResonance,
    noiseSnap: sourcesEnabled ? noiseSnap : "off",
    noiseDecay,
    driveEnabled: driveEnabled && effectsEnabled,
    drive,
    distortionType,
    toneCutoff,
    toneResonance,
    bitcrushEnabled: bitcrushEnabled && effectsEnabled,
    bitcrushBits,
    bitcrushAmount,
    ringModEnabled: ringModEnabled && effectsEnabled,
    ringModRatio,
    ringModMix,
    chorusEnabled: chorusEnabled && effectsEnabled,
    chorusMix,
    chorusRate,
    chorusDepthMs,
    chorusSync: true,
    chorusDivision,
    delayEnabled: delayEnabled && effectsEnabled,
    delayTime,
    delayFeedback,
    delayMix,
    delaySync: true,
    delayDivision,
    reverbEnabled: reverbEnabled && effectsEnabled,
    reverbDecay,
    reverbMix,
    tempo: autoTempo,
    tempoEpoch,
  };

  // The shared effects bus follows the patch's chorus, delay and reverb
  // settings (and the tempo, for synced times) as they change.
  const soundRef = useRef(sound);
  useEffect(() => {
    soundRef.current = sound;
  });
  const effectsKey = JSON.stringify(getEffectsSettings(sound));
  useEffect(() => {
    effectsBusRef.current?.update(JSON.parse(effectsKey));
  }, [effectsKey]);

  // Held notes share the loudness budget: each voice is scaled by 1/sqrt(N),
  // so a chord lands near the level of a single note instead of stacking up.
  function getPolyphonyScale(heldCount) {
    return 1 / Math.sqrt(Math.max(1, heldCount));
  }

  function rebalanceHeldVoices() {
    const audioContext = audioContextRef.current;
    if (!audioContext) return;

    const held = activeVoicesRef.current.filter((voice) => !voice.released);
    const scale = getPolyphonyScale(held.length);
    held.forEach((voice) => voice.outputNode.gain.setTargetAtTime(voice.baseGain * scale, audioContext.currentTime, 0.04));
  }

  // Lightning shows only while a voice is playing the key's root note, in
  // any octave: it strikes when a voice starts on (or slides to) the root,
  // and fades when that voice slides to another note or is let go (see
  // releaseVoice).
  function isRootNote(frequency) {
    const pitchClass = (((Math.round(69 + 12 * Math.log2(frequency / 440)) % 12) + 12) % 12);
    return pitchClass === chromaticNotes.indexOf(keyboardRoot);
  }

  function followLightning(voice, frequency) {
    const root = isRootNote(frequency);
    if (root && !voice.lightning) {
      voice.lightning = true;
      lightningRef.current?.strike(voice);
    } else if (!root && voice.lightning) {
      voice.lightning = false;
      lightningRef.current?.release(voice);
    }
  }

  // `soundOverride` plays settings that haven't reached state yet (striking
  // the 3D object moves the strike point and plays it in the same click).
  function triggerNote(baseFrequency, { glideFrom = null, velocity = 1, soundOverride = null } = {}) {
    const voiceSound = soundOverride ?? sound;
    const hasSource =
      voiceSound.oscillators.some((osc) => osc.enabled) || (voiceSound.noiseEnabled && voiceSound.noiseLevel > 0) || voiceSound.modal?.enabled || (voiceSound.sample?.enabled && voiceSound.sample.tables?.length > 0);
    if (!hasSource) return null;

    const audioContext = getAudioContext();
    enforceVoiceLimit();

    const baseGain = voiceOutputGain * getCalibratedGain(levelCalibrationRef.current, baseFrequency);
    const heldAfterThisNote = activeVoicesRef.current.filter((item) => !item.released).length + 1;
    const voice = {
      ...buildVoice(audioContext, voiceSound, {
        baseFrequency,
        now: audioContext.currentTime,
        destination: effectsBusRef.current.input,
        sharedEffects: true,
        outputGain: baseGain * getPolyphonyScale(heldAfterThisNote),
        glideFrom,
        glideTime: glideFrom ? glideTime : 0,
        velocity,
      }),
      baseGain,
      released: false,
    };

    activeVoicesRef.current.push(voice);
    noteStartRef.current = performance.now();
    followLightning(voice, baseFrequency);
    if (voiceSound.modal?.enabled) modalHitRef.current = { time: performance.now(), velocity };
    rebalanceHeldVoices();

    return voice;
  }

  // Notes go through noteOn/noteOff so poly, mono and legato all work the same
  // for the keyboard and auto-play. Mono keeps one voice and glides from the
  // last note; legato also slides an already-sounding voice instead of
  // retriggering it. Held notes stack, so releasing one returns to the last.
  function noteOn(frequency, { velocity = 1, sound: soundOverride = null } = {}) {
    if (voiceMode === "poly" || !voiceEnabled || !shapingEnabled) {
      const voice = triggerNote(frequency, { velocity, soundOverride });
      return voice ? { voice } : null;
    }

    const mono = monoRef.current;
    const handle = { id: ++mono.nextId, frequency };
    const sounding = mono.voice && !mono.voice.released ? mono.voice : null;

    if (sounding && voiceMode === "legato") {
      sounding.setPitch(frequency, audioContextRef.current.currentTime, glideTime);
      followLightning(sounding, frequency);
    } else {
      if (sounding) releaseVoice(sounding);
      const glideFrom = glideTime > 0 && mono.lastFrequency ? mono.lastFrequency : null;
      mono.voice = triggerNote(frequency, { glideFrom, velocity, soundOverride });
      if (!mono.voice) return null;
    }

    mono.held.push(handle);
    mono.lastFrequency = frequency;
    return handle;
  }

  function noteOff(handle) {
    if (!handle) return;
    if (handle.voice) {
      releaseVoice(handle.voice);
      return;
    }

    const mono = monoRef.current;
    const wasSounding = mono.held[mono.held.length - 1]?.id === handle.id;
    mono.held = mono.held.filter((held) => held.id !== handle.id);
    if (!wasSounding) return;

    const previous = mono.held[mono.held.length - 1];
    if (previous && mono.voice && !mono.voice.released) {
      mono.voice.setPitch(previous.frequency, audioContextRef.current.currentTime, glideTime);
      followLightning(mono.voice, previous.frequency);
      mono.lastFrequency = previous.frequency;
    } else if (!previous) {
      releaseVoice(mono.voice);
      mono.voice = null;
    }
  }


  // --- Sampler -----------------------------------------------------------------
  function updateSample(changes) {
    if (isLocked("group-sample")) return;
    setSample((current) => ({ ...current, ...changes }));
  }

  // Uses a kept recording: switched on, with the region fitted to where it
  // is audible (at most the longest region allowed).
  function adoptSample(id) {
    const recording = getSample(id);
    if (!recording) return;
    const region = findAudibleRegion(recording);
    checkpoint();
    setSample((current) => ({
      ...current,
      enabled: true,
      sampleId: id,
      sampleName: recording.name,
      sampleSeconds: recording.seconds,
      start: region.start,
      end: Math.min(region.end, region.start + maxRegionSeconds),
      channel: recording.channels.length > 1 ? current.channel : "mono",
      position: 0,
    }));
  }

  async function loadSampleFromFile(file) {
    adoptSample(await loadSampleFile(file, getAudioContext()));
  }

  // Records the synth (without the sampler) playing the Key at its Oct,
  // and uses that recording.
  async function resampleSynth() {
    setResampling(true);
    try {
      const note = `${keyboardRoot}${keyboardOctave}`;
      const rendered = await renderSound(
        { ...sound, sample: { ...sound.sample, enabled: false } },
        { baseFrequency: midiToFrequency(noteNameToMidi(note)), durationSeconds: 2.5, master: { ottEnabled: ottEnabled && effectsEnabled, ottDepth } }
      );
      const channels = Array.from({ length: rendered.numberOfChannels }, (_, c) => rendered.getChannelData(c));
      // Nothing else sounding (sources off) renders silence: keep the
      // current recording rather than replacing it with nothing.
      if (!channels.some((channel) => channel.some((value) => Math.abs(value) > 1e-4))) return;
      adoptSample(addSample({ channels, sampleRate: rendered.sampleRate, name: `${patchName} ${note}` }));
    } finally {
      setResampling(false);
    }
  }

  function autoTrimSample() {
    const recording = getSample(sample.sampleId);
    if (!recording) return;
    const region = findAudibleRegion(recording);
    updateSample({ start: region.start, end: Math.min(region.end, region.start + maxRegionSeconds) });
  }

  function updateModal(changes) {
    if (isLocked("group-object")) return;
    setModal((current) => ({ ...current, ...changes }));
  }

  // Clicking the 3D object moves the strike point there and plays the
  // keyboard's first note with it (turning the object on if it was off).
  // Only the object sounds: oscillators and noise are left out of this hit,
  // while the filter, envelope and effects still apply.
  function strikeObject(strikeU, strikeV) {
    // A locked object still sounds when struck, but the patch doesn't change.
    // Otherwise only real changes are saved, so repeat strikes on the same
    // spot don't leave empty undo steps.
    const frozen = isLocked("group-object");
    const struck = frozen ? { ...modal, enabled: true } : { ...modal, enabled: true, strikeU, strikeV };
    if (!frozen && (!modal.enabled || modal.strikeU !== strikeU || modal.strikeV !== strikeV)) setModal(struck);
    const objectOnly = {
      ...sound,
      modal: struck,
      oscillators: sound.oscillators.map((osc) => ({ ...osc, enabled: false })),
      noiseEnabled: false,
      noiseSnap: "off",
      sample: { ...sound.sample, enabled: false },
    };
    // Its own voice in every voice mode, so it never takes over a held
    // mono or legato note.
    const voice = triggerNote(keyboardNotes[0].frequency, { soundOverride: objectOnly });
    if (voice) setTimeout(() => releaseVoice(voice), 240);
  }

  // Number keys play at full velocity; on-screen keys pass one from where
  // they were pressed.
  function startKeyboardNote(noteIndex, velocity = 1) {
    const note = keyboardNotes[noteIndex];
    if (!note || keyboardVoicesRef.current[note.name]) return;

    const handle = noteOn(note.frequency, { velocity });
    if (handle) {
      keyboardVoicesRef.current[note.name] = handle;
      setActiveKeyboardNotes((current) => ({ ...current, [note.name]: true }));
    }
  }

  function stopKeyboardNote(noteIndex) {
    const note = keyboardNotes[noteIndex];
    if (!note) return;

    const voice = keyboardVoicesRef.current[note.name];
    if (!voice) {
      setActiveKeyboardNotes((current) => {
        const next = { ...current };
        delete next[note.name];
        return next;
      });
      return;
    }

    noteOff(voice);
    delete keyboardVoicesRef.current[note.name];
    setActiveKeyboardNotes((current) => {
      const next = { ...current };
      delete next[note.name];
      return next;
    });
  }

  function releaseAllKeyboardVoices() {
    Object.values(keyboardVoicesRef.current).forEach(noteOff);
    keyboardVoicesRef.current = {};
  }

  function stopAllKeyboardNotes() {
    releaseAllKeyboardVoices();
    setActiveKeyboardNotes({});
  }

  function focusKeyboardPanel(event) {
    const target = event.target;
    if (target instanceof HTMLElement && ["SELECT", "OPTION", "INPUT"].includes(target.tagName)) return;
    keyboardRef.current?.focus();
  }

  function isTypingTarget(target) {
    return isTextEntry(target);
  }

  function getKeyboardDigit(event) {
    if (event.code?.startsWith("Digit")) return Number(event.code.replace("Digit", ""));
    if (/^[1-8]$/.test(event.key)) return Number(event.key);
    return null;
  }

  function handleKeyboardKeyDown(event) {
    if (isTypingTarget(event.target)) return;
    if (event.repeat) return;

    const digit = getKeyboardDigit(event);
    const note = Number.isInteger(digit) ? keyboardNotes[digit - 1] : null;
    if (!note) return;

    event.preventDefault();
    startKeyboardNote(digit - 1);
  }

  function handleKeyboardKeyUp(event) {
    if (isTypingTarget(event.target)) return;

    const digit = getKeyboardDigit(event);
    const note = Number.isInteger(digit) ? keyboardNotes[digit - 1] : null;
    if (!note) return;

    event.preventDefault();
    stopKeyboardNote(digit - 1);
  }

  useEffect(() => {
    keyboardHandlersRef.current = {
      keyDown: handleKeyboardKeyDown,
      keyUp: handleKeyboardKeyUp,
      blur: stopAllKeyboardNotes,
    };
  });

  // Create audio (and load the worklet processors) as soon as the page opens,
  // then resume it on the first click or key press anywhere.
  const getAudioContextRef = useRef(null);
  useEffect(() => {
    getAudioContextRef.current = getAudioContext;
  });
  useEffect(() => {
    getAudioContextRef.current?.();
    function warmUp() {
      getAudioContextRef.current?.();
      window.removeEventListener("pointerdown", warmUp, true);
      window.removeEventListener("keydown", warmUp, true);
    }
    window.addEventListener("pointerdown", warmUp, true);
    window.addEventListener("keydown", warmUp, true);
    return () => {
      window.removeEventListener("pointerdown", warmUp, true);
      window.removeEventListener("keydown", warmUp, true);
    };
  }, []);

  useEffect(() => {
    function handleGlobalKeyDown(event) {
      keyboardHandlersRef.current.keyDown?.(event);
    }

    function handleGlobalKeyUp(event) {
      keyboardHandlersRef.current.keyUp?.(event);
    }

    window.addEventListener("keydown", handleGlobalKeyDown);
    window.addEventListener("keyup", handleGlobalKeyUp);

    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown);
      window.removeEventListener("keyup", handleGlobalKeyUp);
    };
  }, []);

  useEffect(() => {
    const cleanupTimer = window.setTimeout(stopAllKeyboardNotes, 0);

    return () => {
      window.clearTimeout(cleanupTimer);
      releaseAllKeyboardVoices();
    };
    // Keyboard note cleanup is intentionally tied only to keyboard note layout changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboardRoot, keyboardOctave, keyboardScale]);

  // Leaving the window (Cmd+Tab, another tab) loses key-up events, so held
  // number-key notes are released.
  useEffect(() => {
    function handleWindowBlur() {
      keyboardHandlersRef.current.blur?.();
    }
    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, []);

  function renderSampleOffline(baseFrequency, durationSeconds = 2.5, { measure = false, noteOff = 0.7 } = {}) {
    return renderSound(sound, { baseFrequency, durationSeconds, measure, noteOff, master: { ottEnabled: ottEnabled && effectsEnabled, ottDepth } });
  }

  function measureLevelCalibration() {
    return measureSoundCalibration(sound, { weighting: "k" });
  }

  // eslint-disable-next-line no-unused-vars
  const { name: _patchName, ...soundSettings } = getPatchJson();
  const soundKey = JSON.stringify(soundSettings);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const calibration = await measureLevelCalibration();
        if (!cancelled) levelCalibrationRef.current = calibration;
      } catch {
        // Keep the previous calibration if an offline render fails.
      }
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // soundKey captures every sound parameter the measurement depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soundKey]);

  function getPatchJson() {
    return {
      version: soundVersion,
      name: patchName,
      sections: {
        sources: sourcesEnabled,
        shaping: shapingEnabled,
        oscillators: oscillatorsEnabled,
        voice: voiceEnabled,
        filter: filterSectionEnabled,
        modulation: modulationEnabled,
        effects: effectsEnabled,
      },
      createdWith: "Foliage",
      randomizer: { type: synthType, character: synthCharacter, motion: synthMotion, space: synthSpace },
      oscillators,
      envelope: { attack, decay, sustain, release },
      filter: {
        enabled: filterEnabled,
        type: filterType,
        cutoff: filterCutoff,
        resonance: filterResonance,
        drive: filterDrive,
        vowel: filterVowel,
        filter2: { enabled: filter2Enabled, type: filter2Type, cutoff: filter2Cutoff, resonance: filter2Resonance, routing: filter2Routing },
      },
      voice: { mode: voiceMode, glide: glideTime },
      modulation: { version: 2, ...modulation },
      object: modal,
      // The sampler's settings; its audio goes beside the patch as a wav.
      sample,
      modifiers: {
        noiseLevel,
        noise: { filterType: noiseFilterType, color: noiseColor, resonance: noiseResonance, snap: noiseSnap, decay: noiseDecay },
        drive,
        distortionType,
        bitcrushBits,
        bitcrushAmount,
        ringModRatio,
        ringModMix,
        toneCutoff,
        toneResonance,
        chorusMix,
        chorusRate,
        chorusDepthMs,
        chorusSync,
        chorusDivision,
        delayTime,
        delayFeedback,
        delayMix,
        delaySync,
        delayDivision,
        reverbDecay,
        reverbMix,
        ott: { enabled: ottEnabled, depth: ottDepth },
        enabled: {
          drive: driveEnabled,
          noise: noiseEnabled,
          chorus: chorusEnabled,
          delay: delayEnabled,
          bitcrush: bitcrushEnabled,
          ringMod: ringModEnabled,
          reverb: reverbEnabled,
        },
      },
    };
  }

  const legacySpaceIds = { cavern: "wide" };

  function getValidOption(options, value, fallback) {
    return options.some((option) => option.id === value) ? value : fallback;
  }

  // Loads a saved patch of any version. Older ones go through upgradeSound,
  // which turns settings that used to be hidden into today's controls.
  // `sampleId` names audio that came with the patch (from its zip).
  function applyImportedPatch(json, { sampleId = null } = {}) {
    if (!json || typeof json !== "object") return;
    cutAllSound();
    checkpoint();

    const randomizer = json.randomizer || {};
    const envelope = json.envelope || {};
    const importedFilter = json.filter || {};
    const importedFilter2 = importedFilter.filter2 || {};
    const importedLfo = json.lfo || {};
    const importedVoice = json.voice || {};
    const modifiers = json.modifiers || {};
    const noise = modifiers.noise || {};
    const enabled = modifiers.enabled || {};
    const fallback = initialPatchState;
    const num = (value, defaultValue, min, max) => {
      const parsed = Number(value);
      return clamp(Number.isFinite(parsed) ? parsed : defaultValue, min, max);
    };
    const pickFrom = (list, value, defaultValue) => (list.includes(value) ? value : defaultValue);
    const version = Number(json.version);
    const isCurrent = version >= soundVersion;
    // Patches from before the separate filter envelope used the amp envelope's timing.
    const legacyFilterEnvelope = importedFilter.envelope || envelope;

    const sections = json.sections || {};
    const loaded = {
      // An older patch keeps its version so upgradeSound runs only the
      // steps it needs (a version 3 patch must not be converted from 2 again).
      version: isCurrent ? soundVersion : Number.isFinite(version) ? version : undefined,
      sourcesEnabled: sections.sources !== false,
      shapingEnabled: sections.shaping !== false,
      oscillatorsEnabled: sections.oscillators !== false,
      voiceEnabled: sections.voice !== false,
      filterSectionEnabled: sections.filter !== false,
      modulationEnabled: sections.modulation !== false,
      effectsEnabled: sections.effects !== false,
      patchName: typeof json.name === "string" && json.name.trim() ? json.name : "Imported Patch",
      synthType: getValidOption(synthTypeOptions, randomizer.type, "lead"),
      synthCharacter: getValidOption(characterOptions, randomizer.character, "neutral"),
      synthMotion: getValidOption(motionOptions, randomizer.motion, "subtle"),
      synthSpace: getValidOption(spaceOptions, legacySpaceIds[randomizer.space] ?? randomizer.space, "room"),
      oscillators: initialOscillators.map((fallbackOsc, index) => {
        const imported = (Array.isArray(json.oscillators) && json.oscillators[index]) || {};
        return {
          ...fallbackOsc,
          enabled: Boolean(imported.enabled ?? fallbackOsc.enabled),
          added: Boolean(imported.added ?? imported.enabled ?? fallbackOsc.added),
          type: pickFrom(waveTypes, imported.type, fallbackOsc.type),
          octave: num(imported.octave, fallbackOsc.octave, -2, 2),
          detune: num(imported.detune, fallbackOsc.detune, -50, 50),
          gain: num(imported.gain, fallbackOsc.gain, 0, 0.8),
          pan: num(imported.pan, 0, -1, 1),
          // No longer a control; older patches keep theirs so they sound the same.
          phase: num(imported.phase, 0, 0, 360),
          wave: sanitizeShape(imported.wave, fallbackOsc.wave),
          unison: Math.round(num(imported.unison, 1, 1, 7)),
          unisonSpread: num(imported.unisonSpread, 20, 0, 100),
          skew: num(imported.skew, 0, -0.9, 0.9),
          mod: pickFrom(["none", "fm", "sync"], imported.mod, "none"),
          modAmount: num(imported.modAmount, 2, 0, 16),
          modRatio: fmRatios.includes(Number(imported.modRatio)) ? Number(imported.modRatio) : 1,
          table: pickFrom([...builtInTables.map((table) => table.id), "pair"], imported.table, "harmonics"),
          tablePosition: num(imported.tablePosition, 0, 0, 1),
          tablePair: imported.tablePair ?? undefined,
          // Read only by upgradeSound, for patches from before wavetables.
          morph: num(imported.morph, 0, 0, 1),
          morphType: pickFrom(waveTypes, imported.morphType, "square"),
          morphWave: sanitizeShape(imported.morphWave, undefined),
        };
      }),
      attack: num(envelope.attack, fallback.attack, 0.001, 1),
      decay: num(envelope.decay, fallback.decay, 0.001, 4),
      sustain: num(envelope.sustain, fallback.sustain, 0, 1),
      release: num(envelope.release, fallback.release, 0.01, 2),
      filterEnabled: importedFilter.enabled !== false,
      filterType: pickFrom(filterTypes, importedFilter.type, "lowpass"),
      filterCutoff: num(importedFilter.cutoff, fallback.filterCutoff, 80, 12000),
      filterResonance: num(importedFilter.resonance, fallback.filterResonance, 0.1, 18),
      filterDrive: num(importedFilter.drive, 0, 0, 1),
      filterVowel: num(importedFilter.vowel, 0, 0, 4),
      filter2Enabled: Boolean(importedFilter2.enabled),
      filter2Type: pickFrom(filter2Types, importedFilter2.type, "highpass"),
      filter2Cutoff: num(importedFilter2.cutoff, 180, 20, 16000),
      filter2Resonance: num(importedFilter2.resonance, 0.7, 0.1, 18),
      filter2Routing: importedFilter2.routing === "parallel" ? "parallel" : "serial",
      voiceMode: pickFrom(voiceModes, importedVoice.mode, "poly"),
      glideTime: num(importedVoice.glide, 0.08, 0, 1),
      ottEnabled: Boolean(modifiers.ott?.enabled),
      ottDepth: num(modifiers.ott?.depth, 0.5, 0, 1),
      // Older patches (one LFO, three shapers, mod matrix) convert to modulators.
      modulation: readModulation({
        modulation: json.modulation,
        lfoTarget: importedLfo.target,
        lfoRate: importedLfo.rate,
        lfoDepth: importedLfo.depth,
        shapers: json.shapers,
        modMatrix: json.modulation?.matrix,
        lfo2Rate: json.modulation?.lfo2?.rate,
        lfo2Wave: json.modulation?.lfo2?.wave,
      }),
      modal: sanitizeModal(json.object),
      sample: withSampleAudio(sanitizeSample(json.sample), sampleId),
      noiseEnabled: Boolean(enabled.noise),
      noiseLevel: num(modifiers.noiseLevel, 0, 0, 0.3),
      noiseFilterType: pickFrom(noiseFilterTypes.map(([id]) => id), noise.filterType, "bandpass"),
      noiseColor: num(noise.color, 2500, 40, 16000),
      noiseResonance: num(noise.resonance, 0.8, 0.1, 18),
      noiseSnap: pickFrom(noiseSnaps.map(([id]) => id), noise.snap, "off"),
      noiseDecay: num(noise.decay, 0, 0, 4),
      driveEnabled: enabled.drive !== false,
      drive: num(modifiers.drive, 0, 0, 1),
      distortionType: pickFrom(distortionTypes, modifiers.distortionType, "softClip"),
      toneCutoff: num(modifiers.toneCutoff, 16000, 400, 16000),
      toneResonance: num(modifiers.toneResonance, 0.7, 0.1, 8),
      bitcrushEnabled: Boolean(enabled.bitcrush),
      bitcrushBits: num(modifiers.bitcrushBits, 16, 2, 16),
      bitcrushAmount: num(modifiers.bitcrushAmount, 0, 0, 1),
      ringModEnabled: Boolean(enabled.ringMod),
      ringModRatio: num(modifiers.ringModRatio, 1, 0.5, 8),
      ringModMix: num(modifiers.ringModMix, 0, 0, 1),
      chorusEnabled: Boolean(enabled.chorus),
      chorusMix: num(modifiers.chorusMix, 0, 0, 1),
      chorusRate: num(modifiers.chorusRate, 0.8, 0.05, 8),
      chorusDepthMs: num(modifiers.chorusDepthMs, 4, 0, 18),
      // Older patches could run free in Hz or seconds: those become the
      // nearest note length at 120 BPM.
      chorusSync: true,
      chorusDivision: modifiers.chorusSync && shaperDivisions[modifiers.chorusDivision] ? modifiers.chorusDivision : nearestDivision(1 / num(modifiers.chorusRate, 0.8, 0.05, 8)),
      delayEnabled: Boolean(enabled.delay),
      delayTime: num(modifiers.delayTime, 0.25, 0.04, 1.2),
      delayFeedback: num(modifiers.delayFeedback, 0, 0, 0.85),
      delayMix: num(modifiers.delayMix, 0, 0, 0.75),
      delaySync: true,
      delayDivision: modifiers.delaySync && delayDivisions.includes(modifiers.delayDivision)
        ? modifiers.delayDivision
        : nearestDivision(modifiers.delaySync && shaperDivisions[modifiers.delayDivision] ? divisionSeconds(modifiers.delayDivision, 120) : num(modifiers.delayTime, 0.25, 0.04, 1.2), 120, delayDivisions),
      reverbEnabled: Boolean(enabled.reverb),
      reverbDecay: num(modifiers.reverbDecay, 1.2, 0.2, 6),
      reverbMix: num(modifiers.reverbMix, 0, 0, 0.75),
      // Read only by upgradeSound, for patches from before version 3.
      filterEnvelopeAmount: num(importedFilter.envelopeAmount, 0, -5000, 8000),
      filterAttack: num(legacyFilterEnvelope.attack, 0.005, 0.001, 2),
      filterDecay: num(legacyFilterEnvelope.decay, 0.25, 0.001, 2),
      filterSustain: num(legacyFilterEnvelope.sustain, 0.4, 0, 1),
      filterRelease: num(legacyFilterEnvelope.release, 0.3, 0.01, 3),
      ringModRate: num(modifiers.ringModRate, 48, 1, 600),
    };

    const upgraded = isCurrent ? loaded : upgradeSound(loaded);
    setPatch({
      ...Object.fromEntries(Object.keys(initialPatchState).map((key) => [key, upgraded[key]])),
      // Morph fields only matter to upgradeSound.
      oscillators: upgraded.oscillators.map(({ morph, morphType, morphWave, ...osc }) => osc), // eslint-disable-line no-unused-vars
      modulation: sanitizeModulation(upgraded.modulation),
    });
  }

  // The sampler's recording as a wav, if one is loaded and used.
  function getSampleWav() {
    const audio = getSampleAudio(sample.sampleId);
    if (!audio) return null;
    const buffer = new AudioBuffer({ length: audio.channels[0].length, numberOfChannels: audio.channels.length, sampleRate: audio.sampleRate });
    audio.channels.forEach((channel, c) => buffer.copyToChannel(channel, c));
    return audioBufferToWav(buffer);
  }

  function downloadFile(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Safari reads the file after the click returns; releasing it at once
    // can cancel the download.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // A patch file, or a zip of the patch and its sample's audio when the
  // sampler has a recording (Import reads either).
  async function downloadPatchJson() {
    const safeName = sanitizeFileName(patchName);
    const json = JSON.stringify(getPatchJson(), null, 2);
    const sampleWav = getSampleWav();
    if (!sampleWav) {
      downloadFile(new Blob([json], { type: "application/json" }), `${safeName}.json`);
      return;
    }
    const zip = new JSZip();
    zip.file(`${safeName}_patch.json`, json);
    zip.file(`${safeName}_sample.wav`, sampleWav);
    downloadFile(await zip.generateAsync({ type: "blob" }), `${safeName}.zip`);
  }

  // Reads a patch file, or a zip with one (and maybe its sample). A file
  // that can't be read leaves the sound as it was and says so in the File menu.
  async function handleImportPatchFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileError("");

    try {
      const isZip = file.name.toLowerCase().endsWith(".zip");
      let zip;
      try {
        zip = isZip ? await JSZip.loadAsync(await file.arrayBuffer()) : null;
      } catch {
        throw new Error("That zip couldn't be opened.");
      }
      const entries = zip ? Object.values(zip.files).filter((entry) => !entry.dir) : [];
      const patchFile = zip
        ? entries.find((entry) => entry.name.toLowerCase().endsWith("_patch.json")) ??
          entries.find((entry) => entry.name.toLowerCase().endsWith(".json"))
        : null;
      if (zip && !patchFile) throw new Error("That zip has no patch in it.");
      const patchText = patchFile ? await patchFile.async("string") : await file.text();

      let json;
      try {
        json = JSON.parse(patchText);
      } catch {
        throw new Error("That file isn't a Foliage patch.");
      }
      if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("That file isn't a Foliage patch.");

      // The sample loads only once the patch is known to be good.
      let sampleId = null;
      const sampleFile = entries.find((entry) => entry.name.toLowerCase().endsWith("_sample.wav"));
      if (sampleFile) {
        const name = sampleFile.name.split("/").pop().replace(/_sample\.wav$/i, "");
        const blob = new File([await sampleFile.async("arraybuffer")], `${name}.wav`);
        sampleId = await loadSampleFile(blob, getAudioContext()).catch(() => null);
      }

      applyImportedPatch(json, { sampleId });
    } catch (error) {
      setFileError(error instanceof Error && error.message.startsWith("That ") ? error.message : "That file couldn't be imported.");
      setFileMenuOpen(true);
    } finally {
      event.target.value = "";
    }
  }

  // Mappings of the pack's WAVs for other samplers (SFZ) and for reading
  // (CSV): each recording, the keys it covers, and its loop.
  function getSamplerMapping(zones, safeName) {
    const fileOf = (zone) => `${safeName}_samples/${safeName}_${midiToNoteName(zone.root)}.wav`;
    const sfzRegions = zones
      .map((zone) => {
        const { lo, hi } = zoneKeyRange(zone.root);
        const loop = zone.loop ? ` loop_mode=loop_continuous loop_start=${zone.loop.start} loop_end=${zone.loop.end - 1}` : " loop_mode=no_loop";
        return `<region> sample=${fileOf(zone)} pitch_keycenter=${zone.root} lokey=${lo} hikey=${hi}${loop}`;
      })
      .join("\n");

    const csvRows = [
      "file,root note,root midi,lowest key,highest key,loop start,loop end",
      ...zones.map((zone) => {
        const { lo, hi } = zoneKeyRange(zone.root);
        return `${fileOf(zone)},${midiToNoteName(zone.root)},${zone.root},${lo},${hi},${zone.loop?.start ?? ""},${zone.loop ? zone.loop.end - 1 : ""}`;
      }),
    ].join("\n");

    return {
      sfz: [`// ${patchName}`, "// For samplers that read SFZ (Logic doesn't: use the .sf2 or the WAV folder).", `<control> default_path=./`, `<global> ampeg_release=${release.toFixed(3)}`, sfzRegions].join("\n"),
      csv: csvRows,
    };
  }

  // The sound as a playable instrument for Logic (and other samplers): a
  // recording every third key (lib: audio/multisample.js), held notes
  // looped, packed as one SoundFont plus a folder of WAVs.
  async function exportLogicSamplerPack() {
    if (isExporting) return;
    setFileError("");
    setIsExporting(true);
    setExportProgress(0);

    try {
      const safeName = sanitizeFileName(patchName);
      const zones = [];
      for (const root of exportRootNotes) {
        const zone = await recordZone(sound, root, (frequency, seconds, noteOff) => renderSampleOffline(frequency, seconds, { noteOff }));
        zones.push({ ...zone, ...zoneKeyRange(root) });
        setExportProgress(zones.length / exportRootNotes.length);
      }

      const zip = new JSZip();
      zip.file(`${safeName}.sf2`, writeSoundFont({ name: patchName, zones, release: clamp(release, 0.01, 2) }));

      const samplesFolder = zip.folder(`${safeName}_samples`);
      zones.forEach((zone) => {
        const buffer = new AudioBuffer({ length: zone.channels[0].length, numberOfChannels: zone.channels.length, sampleRate: zone.sampleRate });
        zone.channels.forEach((channel, c) => buffer.copyToChannel(channel, c));
        samplesFolder.file(`${safeName}_${midiToNoteName(zone.root)}.wav`, audioBufferToWav(buffer, zone.root, zone.loop));
      });

      const samplerMapping = getSamplerMapping(zones, safeName);
      zip.file(`${safeName}_patch.json`, JSON.stringify(getPatchJson(), null, 2));
      const sampleWav = getSampleWav();
      if (sampleWav) zip.file(`${safeName}_sample.wav`, sampleWav);
      zip.file(`${safeName}.sfz`, samplerMapping.sfz);
      zip.file(`${safeName}_sample_map.csv`, samplerMapping.csv);

      const held = sustains(sound);
      zip.file(
        "README_IMPORT_INTO_LOGIC.txt",
        [
          `${patchName}`,
          "",
          "A sampled version of your Foliage sound: a recording every third key",
          "across the piano (A0 to C8, 30 in all), each playing its own key and",
          "the ones either side, so the whole keyboard plays.",
          held
            ? "Each note loops while you hold the key, so it lasts as long as you do."
            : "This sound dies away by itself, so each note plays once, tail and all.",
          "",
          "THE QUICK WAY (the .sf2 file)",
          "1. Unzip this file.",
          `2. In Finder, choose Go > Go to Folder and paste:`,
          "      ~/Music/Audio Music Apps/Sampler Instruments",
          "   (make the folder if it isn't there).",
          `3. Copy ${safeName}.sf2 into it.`,
          "4. In Logic, add a Software Instrument track with Sampler on it, open",
          "   Sampler's instrument menu at the top of its window, and pick",
          `   ${patchName}. Logic converts the SoundFont the first time.`,
          "",
          "THE MANUAL WAY (the WAV folder)",
          "1. Add a Software Instrument track with Sampler on it.",
          `2. Select every WAV in ${safeName}_samples/ in Finder.`,
          "3. Drag them onto Sampler and drop them on \"Chromatic\" > \"Zone per",
          "   File\". Each WAV carries its root key and loop, which Sampler reads.",
          `4. If any land on the wrong keys, ${safeName}_sample_map.csv lists`,
          "   where each one belongs.",
          "",
          "Don't drag the files onto the Tracks area: that makes audio regions,",
          "not an instrument.",
          "",
          "Included files:",
          `- ${safeName}.sf2: the whole instrument in one file`,
          `- ${safeName}_samples/: the same 30 recordings as WAVs, with root keys${held ? " and loops" : ""}`,
          `- ${safeName}.sfz: a mapping for SFZ samplers (not Logic)`,
          `- ${safeName}_sample_map.csv: each recording's keys and loop`,
          `- ${safeName}_patch.json: the Foliage patch; import it to edit the sound`,
        ].join("\n")
      );

      downloadFile(await zip.generateAsync({ type: "blob" }), `${safeName}_Logic_Sampler_Pack.zip`);
    } catch (error) {
      console.error(error);
      setFileError("The Logic export failed, so nothing was downloaded. Try again.");
      setFileMenuOpen(true);
    } finally {
      setIsExporting(false);
    }
  }

  const allCategoryLocksActive = randomizeAxisLocks.every((axis) => isLocked(axis.key));
  const synthTypeMeta =
    synthTypeOptions.find((option) => option.id === synthType) || synthTypeOptions[0];
  const synthCharacterMeta =
    characterOptions.find((option) => option.id === synthCharacter) || characterOptions[0];
  const synthMotionMeta =
    motionOptions.find((option) => option.id === synthMotion) || motionOptions[0];
  const synthSpaceMeta =
    spaceOptions.find((option) => option.id === synthSpace) || spaceOptions[0];
  const macroFields = [
    { axis: "type", label: "Type", value: synthType, setValue: setSynthType, options: synthTypeOptions, meta: synthTypeMeta },
    { axis: "character", label: "Character", value: synthCharacter, setValue: setSynthCharacter, options: characterOptions, meta: synthCharacterMeta },
    { axis: "motion", label: "Motion", value: synthMotion, setValue: setSynthMotion, options: motionOptions, meta: synthMotionMeta },
    { axis: "space", label: "Space", value: synthSpace, setValue: setSynthSpace, options: spaceOptions, meta: synthSpaceMeta },
  ];
  const filterVisualSettings = {
    stage1: { type: filterType, cutoff: filterCutoff, resonance: filterResonance, vowel: filterVowel },
    stage2: filter2Enabled ? { type: filter2Type, cutoff: filter2Cutoff, resonance: filter2Resonance, vowel: 0 } : null,
    routing: filter2Routing,
  };
  const fxSettings = {
    drive,
    distortionType,
    noiseEnabled,
    noiseLevel,
    bitcrushEnabled,
    bitcrushBits,
    bitcrushAmount,
    ringModEnabled,
    ringModMix,
    chorusEnabled,
    chorusMix,
    chorusDepthMs,
    delayEnabled,
    // The gap the delay really plays: its note length at the BPM.
    delayTime: getDelaySeconds({ delaySync: true, delayDivision, tempo: autoTempo }),
    delayFeedback,
    delayMix,
    reverbEnabled,
    reverbDecay,
    reverbMix,
  };
  const allEffectsFrozen = effectLockKeys.every((key) => isLocked(key));
  const allSourcesFrozen = sourceLockKeys.every((key) => isLocked(key));
  const allShapingFrozen = shapingLockKeys.every((key) => isLocked(key));
  const voiceFrozen = voiceLockKeys.every((key) => isLocked(key));
  const modulationFrozen = modulationLockKeys.every((key) => isLocked(key));
  // The envelope sweeping the cutoff, if there is one.
  const filterEnvelopeRoute = modulation.routes.find(
    (route) => route.target === "filterHz" && modulation.modulators.some((item) => item.id === route.source && item.kind === "env")
  );

  // The six categories, in signal order down the left column.
  const oscillatorsSection = (
    <Section
      info="oscillators"
      title="Oscillators"
      icon={<Layers size={15} />}
      preview={<WavePreview values={oscillatorMixSamples(oscillators)} />}
      summary={`${oscillators.filter((osc) => osc.added && osc.enabled).length} of ${oscillators.filter((osc) => osc.added).length} on`}
      open={isSectionOpen("oscillators")}
      onToggle={() => toggleSection("oscillators")}
      enabled={oscillatorsEnabled}
      className={isLocked("group-oscillators") ? "frozen" : ""}
      power={{ on: oscillatorsEnabled, onToggle: () => setOscillatorsEnabled((v) => !v), disabled: isLocked("group-oscillators") }}
      actions={
        <>
          <GroupLockButton locked={isLocked("group-oscillators")} label="Oscillators" onToggle={() => toggleLock("group-oscillators")} />
        </>
      }
    >
      {oscillators.filter((osc) => osc.added).map((osc) => {
        const sectionId = `osc-${osc.id}`;
        const isOpen = isSectionOpen(sectionId);
        const oscLocked = isLocked(`osc-${osc.id}`) || isLocked("group-oscillators");

        return (
          <Section
            info="osc"
            key={osc.id}
            level={2}
            title={oscLabel(oscillators, osc)}
            preview={<WavePreview values={oscillatorWaveSamples(osc)} />}
            summary={`${osc.type === "table" ? `table: ${tableLabel(osc)} @ ${Math.round((osc.tablePosition ?? 0) * 100)}%` : osc.type} · ${osc.octave > 0 ? "+" : ""}${osc.octave} oct · ${osc.detune > 0 ? "+" : ""}${osc.detune}¢ · ${osc.gain.toFixed(2)}${(osc.unison ?? 1) > 1 ? ` · ×${osc.unison}` : ""}${osc.mod === "fm" ? " · FM" : osc.mod === "sync" ? " · sync" : ""}`}
            open={isOpen}
            onToggle={() => toggleSection(sectionId)}
            enabled={osc.enabled}
            className={isLocked(`osc-${osc.id}`) ? "frozen" : ""}
            power={{ on: osc.enabled, onToggle: () => updateOscillator(osc.id, "enabled", !osc.enabled), disabled: oscLocked }}
            actions={
              <>
                <GroupLockButton locked={isLocked(`osc-${osc.id}`)} label={oscLabel(oscillators, osc)} onToggle={() => toggleLock(`osc-${osc.id}`)} />
                <button
                  type="button"
                  className="mod-slot-remove"
                  onClick={() => removeOscillator(osc.id)}
                  disabled={oscLocked}
                  title={`Remove ${oscLabel(oscillators, osc)}`}
                  aria-label={`Remove ${oscLabel(oscillators, osc)}`}
                >
                  <X size={12} />
                </button>
              </>
            }
          >
            <ChoiceLabel id="oscWave" choice={osc.type} />
            <div className="wave-buttons compact five">
              {waveTypes.map((type) => (
                <button key={type} className={osc.type === type ? "active" : ""} onClick={() => selectOscillatorWave(osc.id, type)} disabled={oscLocked}>
                  {type}
                </button>
              ))}
            </div>

            {osc.type === "draw" ? (
              <ShapeEditor
                shape={osc.wave || createDefaultWave()}
                bipolar
                disabled={oscLocked}
                presets={["sine", "triangle", "rampDown", "square", "random"]}
                onChange={(wave) => updateOscillator(osc.id, "wave", wave)}
              />
            ) : osc.type === "table" ? (
              <ViewBoundary name="Wavetable view">
              <Suspense fallback={<div className="wavetable-view is-loading">Loading 3D view…</div>}>
                <WavetableView
                  frames={getTablePreview(getOscillatorTableSpec(osc))}
                  position={osc.tablePosition ?? 0}
                  disabled={oscLocked}
                  onPosition={(position) => updateOscillator(osc.id, "tablePosition", position)}
                />
              </Suspense>
              </ViewBoundary>
            ) : (
              <WavePreview className="wave-preview large" width={320} height={80} values={oscillatorWaveSamples(osc, 160)} />
            )}
            {osc.type === "table" && (
              <>
                <p className="section-note">Each line is one frame of the table, front to back. The bright one is the wave at Position: drag up or down on it to move through the stack.</p>
                <ChoiceLabel id="tableKind" choice={osc.table}>Table</ChoiceLabel>
                <div className="segmented wrap">
                  {[...builtInTables, ...(osc.tablePair ? [{ id: "pair", label: "Morph pair", note: "the two waves this oscillator morphed between" }] : [])].map((table) => (
                    <button key={table.id} type="button" title={table.note} className={osc.table === table.id ? "active" : ""} onClick={() => updateOscillator(osc.id, "table", table.id)} disabled={oscLocked}>
                      {table.label}
                    </button>
                  ))}
                </div>
                <SliderControl info="tablePosition" label="Position" value={osc.tablePosition ?? 0} min={0} max={1} step={0.01} decimals={2} disabled={oscLocked} onChange={(value) => updateOscillator(osc.id, "tablePosition", value)} />
              </>
            )}

            <div className="param-grid">
              <NumberControl info="octave" label="Octave" value={osc.octave} min={-2} max={2} step={1} decimals={0} locked={oscLocked} onChange={(value) => updateOscillator(osc.id, "octave", value)} />
              <NumberControl info="detune" label="Detune" value={osc.detune} min={-50} max={50} step={1} unit="c" decimals={0} locked={oscLocked} onChange={(value) => updateOscillator(osc.id, "detune", value)} />
              <NumberControl info="gain" label="Gain" value={osc.gain} min={0} max={0.8} step={0.01} decimals={2} locked={oscLocked} onChange={(value) => updateOscillator(osc.id, "gain", value)} />
              <NumberControl info="pan" label="Pan" value={osc.pan ?? 0} min={-1} max={1} step={0.01} decimals={2} locked={oscLocked} onChange={(value) => updateOscillator(osc.id, "pan", value)} />
            </div>
            <SliderControl
              info="skew"
              label="Shape"
              value={osc.skew ?? 0}
              min={-0.9}
              max={0.9}
              step={0.01}
              decimals={2}
              disabled={oscLocked}
              onChange={(value) => updateOscillator(osc.id, "skew", value)}
            />

            <div className="osc-subhead">Unison</div>
            <div className="param-grid">
              <SliderControl info="unison" label="Voices" value={osc.unison ?? 1} min={1} max={7} step={1} decimals={0} disabled={oscLocked} onChange={(value) => updateOscillator(osc.id, "unison", value)} />
              <SliderControl info="unisonSpread" label="Spread" value={osc.unisonSpread ?? 20} min={0} max={100} step={1} unit="c" decimals={0} disabled={oscLocked || (osc.unison ?? 1) < 2} onChange={(value) => updateOscillator(osc.id, "unisonSpread", value)} />
            </div>

            <ChoiceLabel id="oscMod" choice={osc.mod ?? "none"}>Modulation</ChoiceLabel>
            <div className="segmented">
              {[["none", "None"], ["fm", "FM"], ["sync", "Hard sync"]].map(([mod, label]) => (
                <button key={mod} type="button" className={(osc.mod ?? "none") === mod ? "active" : ""} onClick={() => updateOscillator(osc.id, "mod", mod)} disabled={oscLocked}>
                  {label}
                </button>
              ))}
            </div>
            {osc.mod === "fm" && (
              <div className="param-grid">
                <SliderControl info="fmIndex" label="FM index" value={osc.modAmount ?? 2} min={0} max={10} step={0.05} decimals={2} disabled={oscLocked} onChange={(value) => updateOscillator(osc.id, "modAmount", value)} />
                <label className="select-label stacked">
                  <span className="control-label"><InfoTip id="fmRatio" value={osc.modRatio ?? 1}>Ratio</InfoTip></span>
                  <select value={osc.modRatio ?? 1} disabled={oscLocked} onChange={(e) => updateOscillator(osc.id, "modRatio", Number(e.target.value))}>
                    {fmRatios.map((ratio) => (
                      <option key={ratio} value={ratio}>
                        {ratio}:1
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {osc.mod === "sync" && (
              <SliderControl info="syncRatio" label="Sync ratio" value={Math.max(1, osc.modAmount ?? 2)} min={1} max={8} step={0.01} decimals={2} disabled={oscLocked} onChange={(value) => updateOscillator(osc.id, "modAmount", value)} />
            )}
          </Section>
        );
      })}

      <button
        type="button"
        className="patch-button mod-add"
        onClick={addOscillator}
        disabled={isLocked("group-oscillators") || oscillators.every((osc) => osc.added || isLocked(`osc-${osc.id}`))}
      >
        <Plus size={13} />
        Oscillator <span className="modulator-count">{oscillators.filter((osc) => osc.added).length}/{oscillators.length}</span>
      </button>
    </Section>
  );

  const noiseSection = (
    <Section
      info="noise"
      icon={<Wind size={15} />}
      preview={<WavePreview values={noisePreviewSamples({ noiseColor, noiseFilterType, noiseLevel })} />}
      title="Noise"
      enabled={noiseEnabled}
      summary={noiseEnabled ? `${noiseFilterTypes.find(([id]) => id === noiseFilterType)?.[1].toLowerCase()} ${Math.round(noiseColor)} Hz · level ${noiseLevel.toFixed(3)}${noiseSnap !== "off" ? ` · ${noiseSnap} snap` : ""}` : noiseSnap !== "off" ? `${noiseSnap} snap` : ""}
      open={isSectionOpen("noise")}
      onToggle={() => toggleSection("noise")}
      className={`${isLocked("group-noise") ? "frozen" : ""} ${noiseEnabled ? "" : "disabled"}`}
      power={{ on: noiseEnabled, onToggle: () => setNoiseEnabled((v) => !v), disabled: isLocked("group-noise") }}
      actions={
        <>
          <GroupLockButton locked={isLocked("group-noise")} label="Noise" onToggle={() => toggleLock("group-noise")} />
        </>
      }
    >
      <NumberControl info="noiseLevel" label="Level" value={noiseLevel} min={0} max={0.3} step={0.001} decimals={3} locked={isLocked("group-noise")} onChange={setNoiseLevel} />
      <ChoiceLabel id="noiseFilter" choice={noiseFilterType} />
      <div className="segmented">
        {noiseFilterTypes.map(([id, label]) => (
          <button key={id} type="button" className={noiseFilterType === id ? "active" : ""} onClick={() => setNoiseFilterType(id)} disabled={isLocked("group-noise")}>
            {label}
          </button>
        ))}
      </div>
      <div className="param-grid">
        <SliderControl info="noiseColor" label="Color" value={noiseColor} min={100} max={12000} unit="Hz" decimals={0} log disabled={isLocked("group-noise")} onChange={setNoiseColor} />
        <SliderControl info="noiseRes" label="Res" value={noiseResonance} min={0.1} max={10} step={0.1} decimals={1} disabled={isLocked("group-noise")} onChange={setNoiseResonance} />
        <SliderControl info="noiseDecay" label="Decay" value={noiseDecay} min={0} max={4} step={0.005} unit="s" decimals={3} disabled={isLocked("group-noise")} onChange={setNoiseDecay} />
      </div>
      <ChoiceLabel id="noiseSnap" choice={noiseSnap}>Snap</ChoiceLabel>
      <div className="segmented" title="A short burst at the start of each note, even with the noise off">
        {noiseSnaps.map(([id, label]) => (
          <button key={id} type="button" className={noiseSnap === id ? "active" : ""} onClick={() => setNoiseSnap(id)} disabled={isLocked("group-noise")}>
            {label}
          </button>
        ))}
      </div>
    </Section>
  );

  const sampleLoaded = Boolean(getSample(sample.sampleId));
  const sampleLocked = isLocked("group-sample");
  const samplePreviewFrames = sampleTableIds[0] ? getTablePreview({ kind: "custom", id: sampleTableIds[0] }, 48) : [];
  const samplePreview = samplePreviewFrames.length
    ? Array.from(samplePreviewFrames[Math.min(samplePreviewFrames.length - 1, Math.round(sample.position * (samplePreviewFrames.length - 1)))], (value) => 0.5 + value * 0.45)
    : new Array(48).fill(0.5);
  const sampleSection = (
    <Section
      info="sample"
      title="Sample"
      enabled={sample.enabled || !sampleLoaded}
      icon={<AudioLines size={15} />}
      preview={<WavePreview values={samplePreview} />}
      summary={
        sampleLoaded
          ? `${sample.sampleName} · ${sample.frames} frames · ${cutMethods.find(([id]) => id === sample.method)?.[1].toLowerCase()} cut`
          : sample.sampleId
            ? `"${sample.sampleName}" isn't loaded`
            : "load a sound or resample the synth"
      }
      open={isSectionOpen("sample")}
      onToggle={() => toggleSection("sample")}
      className={`${sampleLocked ? "frozen" : ""} ${sample.enabled && sampleLoaded ? "" : "disabled"}`}
      power={{ on: sample.enabled, onToggle: () => updateSample({ enabled: !sample.enabled }), disabled: sampleLocked || !sampleLoaded }}
      actions={
        <>
          <GroupLockButton locked={sampleLocked} label="Sample" onToggle={() => toggleLock("group-sample")} />
        </>
      }
    >
      <SamplerPanel
        settings={sample}
        tableIds={sampleTableIds}
        onChange={updateSample}
        onLoadFile={loadSampleFromFile}
        onResample={resampleSynth}
        onAutoTrim={autoTrimSample}
        resampling={resampling}
        resampleNote={`${keyboardRoot}${keyboardOctave}`}
        disabled={sampleLocked}
      />
    </Section>
  );

  const objectSection = (
    <Section
      info="object"
      title="Object"
      enabled={modal.enabled}
      icon={<Box size={15} />}
      preview={<WavePreview values={objectRingSamples(modal)} />}
      summary={
        modal.enabled
          ? `${modalMaterials.find((item) => item.id === modal.material)?.label} ${modalShapes.find((item) => item.id === modal.shape)?.label.toLowerCase()} · ${modal.hardness > 0.66 ? "hard" : modal.hardness < 0.33 ? "soft" : "medium"} mallet`
          : "click the object to strike it"
      }
      open={isSectionOpen("object")}
      onToggle={() => toggleSection("object")}
      className={`${isLocked("group-object") ? "frozen" : ""} ${modal.enabled ? "" : "disabled"}`}
      power={{ on: modal.enabled, onToggle: () => updateModal({ enabled: !modal.enabled }), disabled: isLocked("group-object") }}
      actions={
        <>
          <GroupLockButton locked={isLocked("group-object")} label="Object" onToggle={() => toggleLock("group-object")} />
        </>
      }
    >
      <ViewBoundary name="3D object view">
        <Suspense fallback={<div className="object-viewer is-loading">Loading 3D view…</div>}>
          <ObjectViewer modal={modal} getHit={() => modalHitRef.current} onStrike={strikeObject} motion={objectMotion} />
        </Suspense>
      </ViewBoundary>
      <div className="object-legend" aria-hidden="true">
        <span>still</span>
        <i className="object-legend-bar" />
        <span>swings most</span>
      </div>
      <p className="section-note">
        Drag the ball to aim, then let go to strike there. Colors show how far each point swings when struck at the ball. Dark lines stay still: a
        strike on one leaves the modes that bend there silent.
      </p>
      <SliderControl info="objMotion" label="Motion (view only)" value={objectMotion} min={0} max={3} step={0.05} decimals={2} onChange={setObjectMotion} />
      <ChoiceLabel id="objShape" choice={modal.shape} />
      <div className="segmented">
        {modalShapes.map((shape) => (
          <button
            key={shape.id}
            type="button"
            title={shape.note}
            className={modal.shape === shape.id ? "active" : ""}
            onClick={() => updateModal({ shape: shape.id, strikeU: shape.strike[0], strikeV: shape.strike[1] })}
            disabled={isLocked("group-object")}
          >
            {shape.label}
          </button>
        ))}
      </div>
      <ChoiceLabel id="objMaterial" choice={modal.material} />
      <div className="segmented">
        {modalMaterials.map((material) => (
          <button
            key={material.id}
            type="button"
            title={material.note}
            className={modal.material === material.id ? "active" : ""}
            onClick={() => updateModal({ material: material.id })}
            disabled={isLocked("group-object")}
          >
            {material.label}
          </button>
        ))}
      </div>
      <div className="param-grid">
        <SliderControl info="hardness" label="Hardness" value={modal.hardness} min={0} max={1} step={0.01} decimals={2} disabled={isLocked("group-object")} onChange={(hardness) => updateModal({ hardness })} />
        <SliderControl info="objDecay" label="Decay" value={modal.decay} min={0.1} max={4} unit="×" decimals={2} log disabled={isLocked("group-object")} onChange={(decay) => updateModal({ decay })} />
        <SliderControl info="stretch" label="Stretch" value={modal.stretch} min={-0.5} max={0.5} step={0.01} decimals={2} disabled={isLocked("group-object")} onChange={(stretch) => updateModal({ stretch })} />
        <SliderControl info="objLevel" label="Level" value={modal.level} min={0} max={1} step={0.01} decimals={2} disabled={isLocked("group-object")} onChange={(level) => updateModal({ level })} />
        <SliderControl
          info="strikeX"
          label={{ membrane: "Strike radius", bell: "Strike angle" }[modal.shape] ?? "Strike X"}
          value={modal.strikeU}
          min={0}
          max={1}
          step={0.01}
          decimals={2}
          disabled={isLocked("group-object")}
          onChange={(strikeU) => updateModal({ strikeU })}
        />
        {modal.shape !== "bar" && modal.shape !== "string" && (
          <SliderControl
            info="strikeY"
            label={{ membrane: "Strike angle", bell: "Strike height" }[modal.shape] ?? "Strike Y"}
            value={modal.strikeV}
            min={0}
            max={1}
            step={0.01}
            decimals={2}
            disabled={isLocked("group-object")}
            onChange={(strikeV) => updateModal({ strikeV })}
          />
        )}
      </div>
    </Section>
  );

  // The Modulation header shows the first routed modulator's shape (or the
  // first one, or a flat line when there are none).
  const previewModulator =
    modulation.modulators.find((item) => item.enabled !== false && modulation.routes.some((route) => route.source === item.id)) ?? modulation.modulators[0];
  const modulationPreview = previewModulator ? modulatorPreviewValues(previewModulator) : new Array(48).fill(0.5);
  const modulationSection = (
    <Section
      info="modulation"
      title="Modulation"
      icon={<Activity size={15} />}
      preview={<WavePreview values={modulationPreview} />}
      summary={
        modulation.routes.length === 0
          ? "No routes"
          : modulation.routes.map((route) => `${getSourceInfo(route.source, modulation.modulators)?.label} → ${getModTarget(route.target)?.label}`).join(" · ")
      }
      open={isSectionOpen("modulation")}
      onToggle={() => toggleSection("modulation")}
      enabled={modulationEnabled}
      className={modulationFrozen ? "frozen" : ""}
      power={{ on: modulationEnabled, onToggle: () => setModulationEnabled((v) => !v), disabled: modulationFrozen }}
      actions={
        <>
          <GroupLockButton locked={modulationFrozen} label="Modulation" onToggle={() => setLockGroup(modulationLockKeys, !modulationFrozen)} />
        </>
      }
    >
      <ModulatorsPanel
        modulation={modulation}
        onChange={setModulation}
        getPlayhead={getModulatorPlayhead}
        disabled={isLocked("group-modulators")}
        routingDisabled={isLocked("group-routing")}
      />
      <ChoiceLabel id="routes">Routes</ChoiceLabel>
      <RoutingPanel modulation={modulation} onChange={setModulation} disabled={isLocked("group-routing")} />
    </Section>
  );

  const voiceSection = (
    <Section
      info="voice"
      title="Voice"
      icon={<Music size={15} />}
      preview={<WavePreview values={envelopeDisplaySamples(Math.max(attack, 0.006), decay, sustain, release)} />}
      summary={`A ${formatSeconds(attack)} · D ${formatSeconds(decay)} · S ${sustain.toFixed(2)} · R ${formatSeconds(release)} · ${voiceMode === "poly" ? "poly" : `${voiceMode}, glide ${formatSeconds(glideTime)}`}`}
      open={isSectionOpen("voice")}
      onToggle={() => toggleSection("voice")}
      enabled={voiceEnabled}
      className={voiceFrozen ? "frozen" : ""}
      power={{ on: voiceEnabled, onToggle: () => setVoiceEnabled((v) => !v), disabled: voiceFrozen }}
      actions={
        <>
          <GroupLockButton locked={voiceFrozen} label="Voice" onToggle={() => setLockGroup(voiceLockKeys, !voiceFrozen)} />
        </>
      }
    >
      <WavePreview className="wave-preview large" width={320} height={70} values={envelopeDisplaySamples(Math.max(attack, 0.006), decay, sustain, release, 160)} />
      <div className="param-grid">
        <NumberControl info="attack" label="Attack" value={attack} min={0.001} max={1} step={0.001} unit="s" decimals={3} locked={isLocked("group-envelope")} onChange={setAttack} />
        <NumberControl info="decay" label="Decay" value={decay} min={0.001} max={4} step={0.001} unit="s" decimals={3} locked={isLocked("group-envelope")} onChange={setDecay} />
        <NumberControl info="sustain" label="Sustain" value={sustain} min={0} max={1} step={0.01} decimals={2} locked={isLocked("group-envelope")} onChange={setSustain} />
        <NumberControl info="release" label="Release" value={release} min={0.01} max={2} step={0.01} unit="s" decimals={2} locked={isLocked("group-envelope")} onChange={setRelease} />
      </div>
      <ChoiceLabel id="voiceMode" choice={voiceMode} />
      <div className="segmented">
        {[["poly", "Poly"], ["mono", "Mono"], ["legato", "Legato"]].map(([mode, label]) => (
          <button key={mode} type="button" className={voiceMode === mode ? "active" : ""} onClick={() => setVoiceMode(mode)} disabled={isLocked("group-voice")}>
            {label}
          </button>
        ))}
      </div>
      <p className="section-note">
        {voiceMode === "poly" && "Every note gets its own voice. Glide applies in mono and legato."}
        {voiceMode === "mono" && "One note at a time; each new note restarts and glides from the last."}
        {voiceMode === "legato" && "One note at a time; overlapping notes slide without restarting (808 slides)."}
      </p>
      <SliderControl info="glide" label="Glide" value={glideTime} min={0} max={1} step={0.005} unit="s" decimals={3} disabled={isLocked("group-voice") || voiceMode === "poly"} onChange={setGlideTime} />
    </Section>
  );

  const filterSection = (
    <Section
      info="filter"
      title="Filter"
      icon={<Filter size={15} />}
      preview={<WavePreview values={filterResponseSamples(filterVisualSettings)} />}
      summary={`${filterEnabled ? `${filterType}${filterType === "formant" ? ` ${vowelLabels[Math.round(filterVowel)]}` : ` · ${Math.round(filterCutoff)} Hz`} · Q ${filterResonance.toFixed(1)}` : ""}${filter2Enabled ? ` · + ${filter2Type}` : ""}`}
      open={isSectionOpen("filter")}
      onToggle={() => toggleSection("filter")}
      enabled={filterSectionEnabled}
      className={isLocked("group-filter") ? "frozen" : ""}
      power={{ on: filterSectionEnabled, onToggle: () => setFilterSectionEnabled((v) => !v), disabled: isLocked("group-filter") }}
      actions={
        <>
          <GroupLockButton locked={isLocked("group-filter")} label="Filter" onToggle={() => toggleLock("group-filter")} />
        </>
      }
    >
      <div className="osc-subhead filter-1-head">
        <span className="control-label">
          <InfoTip id="filter1">Filter 1</InfoTip>
        </span>
        <PowerToggle on={filterEnabled} onToggle={() => setFilterEnabled((v) => !v)} disabled={isLocked("group-filter")} label="Filter 1" />
      </div>
      <ChoiceLabel id="filterType" choice={filterType} />
      <div className="segmented">
        {filterTypes.map((type) => (
          <button key={type} type="button" className={filterType === type ? "active" : ""} onClick={() => setFilterType(type)} disabled={isLocked("group-filter")}>
            {type}
          </button>
        ))}
      </div>
      <WavePreview className="wave-preview large" width={320} height={70} values={filterResponseSamples(filterVisualSettings, 160)} />
      <div className="param-grid">
        {filterType === "formant" ? (
          <SliderControl
            info="vowel"
            label={`Vowel ${vowelLabels[Math.round(filterVowel)]}`}
            value={filterVowel}
            min={0}
            max={4}
            step={0.01}
            decimals={2}
            disabled={isLocked("group-filter")}
            onChange={setFilterVowel}
          />
        ) : (
          <NumberControl info="cutoff" label={filterType === "comb" ? "Tune" : "Cutoff"} value={filterCutoff} min={80} max={12000} step={1} unit="Hz" decimals={0} locked={isLocked("group-filter")} onChange={setFilterCutoff} />
        )}
        <NumberControl info="resonance" label={filterType === "comb" ? "Feedback" : "Res"} value={filterResonance} min={0.1} max={18} step={0.1} decimals={1} locked={isLocked("group-filter")} onChange={setFilterResonance} />
      </div>

      {filterEnvelopeRoute ? (
        <p className="section-note">
          Filter envelope: {getModulatorLabel(filterEnvelopeRoute.source)} moves the cutoff by {Math.round(filterEnvelopeRoute.amount)} Hz (edit it in Modulation).
        </p>
      ) : (
        <button
          type="button"
          className="patch-button mod-add"
          onClick={addFilterEnvelopeModulator}
          disabled={modulationFrozen || filterType === "formant" || filterType === "comb" || modulation.routes.length >= maxRoutes || modulation.modulators.filter((item) => item.kind === "env").length >= maxEnvelopes}
          title={filterType === "formant" || filterType === "comb" ? `${filterType} filters have no cutoff to sweep` : "Adds an envelope in Modulation, routed to the cutoff"}
        >
          <Plus size={13} />
          Filter envelope
        </button>
      )}

      <Section
        info="filter2"
        level={2}
        title="Filter 2"
        enabled={filter2Enabled}
        preview={<WavePreview values={filter2Enabled ? filterResponseSamples({ stage1: { type: filter2Type, cutoff: filter2Cutoff, resonance: filter2Resonance, vowel: 0 } }) : filterResponseSamples({ stage1: { type: "lowpass", cutoff: 20000, resonance: 0, vowel: 0 } })} />}
        summary={filter2Enabled ? `${filter2Type} · ${Math.round(filter2Cutoff)} Hz · ${filter2Routing}` : ""}
        open={isSectionOpen("filter-2")}
        onToggle={() => toggleSection("filter-2")}
        className={filter2Enabled ? "" : "disabled"}
        power={{ on: filter2Enabled, onToggle: () => setFilter2Enabled((v) => !v), disabled: isLocked("group-filter") }}
      >
        <ChoiceLabel id="filter2Type" choice={filter2Type} />
        <div className="segmented">
          {filter2Types.map((type) => (
            <button key={type} type="button" className={filter2Type === type ? "active" : ""} onClick={() => setFilter2Type(type)} disabled={isLocked("group-filter")}>
              {type}
            </button>
          ))}
        </div>
        <ChoiceLabel id="filter2Routing" choice={filter2Routing} />
        <div className="segmented">
          {[["serial", "Series"], ["parallel", "Parallel"]].map(([routing, label]) => (
            <button key={routing} type="button" className={filter2Routing === routing ? "active" : ""} onClick={() => setFilter2Routing(routing)} disabled={isLocked("group-filter")}>
              {label}
            </button>
          ))}
        </div>
        <div className="param-grid">
          <SliderControl info="cutoff2" label="Cutoff" value={filter2Cutoff} min={20} max={16000} unit="Hz" decimals={0} log disabled={isLocked("group-filter")} onChange={setFilter2Cutoff} />
          <SliderControl info="resonance2" label="Res" value={filter2Resonance} min={0.1} max={18} step={0.1} decimals={1} disabled={isLocked("group-filter")} onChange={setFilter2Resonance} />
        </div>
      </Section>
    </Section>
  );

  const effectsSection = (
    <>
      <Section
        info="ott"
        icon={<Gauge size={15} />}
        title="Dynamics"
        enabled={ottEnabled}
        preview={<WavePreview values={ottSamples({ ottEnabled, ottDepth })} />}
        summary={ottEnabled ? `OTT · depth ${Math.round(ottDepth * 100)}%` : ""}
        open={isSectionOpen("fx-dynamics")}
        onToggle={() => toggleSection("fx-dynamics")}
        className={isLocked("group-ott") ? "frozen" : ""}
        power={{ on: ottEnabled, onToggle: () => setOttEnabled((v) => !v), disabled: isLocked("group-ott") }}
        actions={
          <>
            <GroupLockButton locked={isLocked("group-ott")} label="Dynamics" onToggle={() => toggleLock("group-ott")} />
          </>
        }
      >
        <p className="section-note">Multiband squash on the whole mix: lifts quiet detail and flattens peaks for that loud, bright sound.</p>
        <SliderControl info="ottDepth" label="Depth" value={ottDepth} min={0} max={1} step={0.01} decimals={2} disabled={isLocked("group-ott")} onChange={setOttDepth} />
      </Section>

      <Section
        info="drive"
        icon={<Flame size={15} />}
        title="Drive"
        preview={<WavePreview values={textureSamples(fxSettings)} />}
        summary={driveEnabled ? `${getDistortionLabel(distortionType)} ${drive.toFixed(2)}${filterDrive > 0 ? ` · pre ${filterDrive.toFixed(2)}` : ""} · tone ${Math.round(toneCutoff)} Hz` : ""}
        open={isSectionOpen("fx-texture")}
        onToggle={() => toggleSection("fx-texture")}
        enabled={driveEnabled}
        className={isLocked("group-texture") ? "frozen" : ""}
        power={{ on: driveEnabled, onToggle: () => setDriveEnabled((v) => !v), disabled: isLocked("group-texture") }}
        actions={
          <>
            <GroupLockButton locked={isLocked("group-texture")} label="Drive" onToggle={() => toggleLock("group-texture")} />
          </>
        }
      >
        <ChoiceLabel id="distortion" choice={distortionType} />
        <div className="segmented">
          {distortionTypes.map((type) => (
            <button key={type} type="button" className={distortionType === type ? "active" : ""} onClick={() => setDistortionType(type)} disabled={isLocked("group-texture")}>
              {getDistortionLabel(type)}
            </button>
          ))}
        </div>
        <div className="param-grid">
          <NumberControl info="driveAmount" label="Drive" value={drive} min={0} max={1} step={0.01} decimals={2} locked={isLocked("group-texture")} onChange={setDrive} />
          <NumberControl info="preFilter" label="Pre-filter" value={filterDrive} min={0} max={1} step={0.01} decimals={2} locked={isLocked("group-texture")} onChange={setFilterDrive} />
          <NumberControl info="tone" label="Tone" value={toneCutoff} min={400} max={16000} step={1} unit="Hz" decimals={0} locked={isLocked("group-texture")} onChange={setToneCutoff} />
          <NumberControl info="toneRes" label="Tone res" value={toneResonance} min={0.1} max={8} step={0.1} decimals={1} locked={isLocked("group-texture")} onChange={setToneResonance} />
        </div>
        <p className="section-note">Pre-filter saturates before the filter; Drive distorts after it. Tone is a lowpass after the distortion that tames fizz.</p>
      </Section>

      <Section
        info="crush"
        icon={<Grid3x3 size={15} />}
        title="Crush"
        enabled={bitcrushEnabled}
        preview={<WavePreview values={industrialSamples({ ...fxSettings, ringModEnabled: false })} />}
        summary={bitcrushEnabled ? `${bitcrushBits}-bit · ${bitcrushAmount.toFixed(2)}` : ""}
        open={isSectionOpen("fx-crush")}
        onToggle={() => toggleSection("fx-crush")}
        className={isLocked("group-crush") ? "frozen" : ""}
        power={{ on: bitcrushEnabled, onToggle: () => setBitcrushEnabled((v) => !v), disabled: isLocked("group-crush") }}
        actions={
          <>
            <GroupLockButton locked={isLocked("group-crush")} label="Crush" onToggle={() => toggleLock("group-crush")} />
          </>
        }
      >
        <div className="param-grid">
          <NumberControl info="bits" label="Bit depth" value={bitcrushBits} min={2} max={16} step={1} decimals={0} locked={isLocked("group-crush")} onChange={setBitcrushBits} />
          <NumberControl info="rateDrop" label="Rate drop" value={bitcrushAmount} min={0} max={1} step={0.01} decimals={2} locked={isLocked("group-crush")} onChange={setBitcrushAmount} />
        </div>
      </Section>

      <Section
        info="ring"
        icon={<CircleDot size={15} />}
        title="Ring mod"
        enabled={ringModEnabled}
        preview={<WavePreview values={industrialSamples({ ...fxSettings, bitcrushEnabled: false })} />}
        summary={ringModEnabled ? `×${ringModRatio} · mix ${ringModMix.toFixed(2)}` : ""}
        open={isSectionOpen("fx-ring")}
        onToggle={() => toggleSection("fx-ring")}
        className={isLocked("group-ring") ? "frozen" : ""}
        power={{ on: ringModEnabled, onToggle: () => setRingModEnabled((v) => !v), disabled: isLocked("group-ring") }}
        actions={
          <>
            <GroupLockButton locked={isLocked("group-ring")} label="Ring mod" onToggle={() => toggleLock("group-ring")} />
          </>
        }
      >
        <div className="param-grid">
          <label className="select-label stacked">
            <span className="control-label"><InfoTip id="ringRatio" value={ringModRatio}>Ratio</InfoTip></span>
            <select value={ringModRatio} disabled={isLocked("group-ring")} onChange={(e) => setRingModRatio(Number(e.target.value))}>
              {ringRatios.map((ratio) => (
                <option key={ratio} value={ratio}>
                  ×{ratio}
                </option>
              ))}
            </select>
          </label>
          <NumberControl info="ringMix" label="Mix" value={ringModMix} min={0} max={1} step={0.01} decimals={2} locked={isLocked("group-ring")} onChange={setRingModMix} />
        </div>
        <p className="section-note">Multiplies the sound by a sine at a multiple of the note, adding metallic sidebands. For tremolo, route an LFO to Volume.</p>
      </Section>

      <Section
        info="chorus"
        icon={<Copy size={15} />}
        title="Chorus"
        enabled={chorusEnabled}
        preview={<WavePreview values={chorusSamples(fxSettings)} />}
        summary={chorusEnabled ? `mix ${chorusMix.toFixed(2)} · every ${shaperDivisions[chorusDivision]?.label} · ${chorusDepthMs.toFixed(1)} ms` : ""}
        open={isSectionOpen("fx-chorus")}
        onToggle={() => toggleSection("fx-chorus")}
        className={isLocked("group-chorus") ? "frozen" : ""}
        power={{ on: chorusEnabled, onToggle: () => setChorusEnabled((v) => !v), disabled: isLocked("group-chorus") }}
        actions={
          <>
            <GroupLockButton locked={isLocked("group-chorus")} label="Chorus" onToggle={() => toggleLock("group-chorus")} />
          </>
        }
      >
        <div className="param-grid">
          <NumberControl info="chorusMix" label="Mix" value={chorusMix} min={0} max={1} step={0.01} decimals={2} locked={isLocked("group-chorus")} onChange={setChorusMix} />
          <RateControl
            info="chorusRate"
            label="Rate"
            division={chorusDivision}
            disabled={isLocked("group-chorus")}
            onChange={({ division }) => setChorusDivision(division)}
          />
          <NumberControl info="chorusDepth" label="Depth" value={chorusDepthMs} min={0} max={18} step={0.1} unit="ms" decimals={1} locked={isLocked("group-chorus")} onChange={setChorusDepthMs} />
        </div>
      </Section>

      <Section
        info="delay"
        icon={<Repeat size={15} />}
        title="Delay"
        enabled={delayEnabled}
        preview={<WavePreview values={delaySamples(fxSettings)} />}
        summary={delayEnabled ? `${shaperDivisions[delayDivision]?.label} · fb ${delayFeedback.toFixed(2)} · mix ${delayMix.toFixed(2)}` : ""}
        open={isSectionOpen("fx-delay")}
        onToggle={() => toggleSection("fx-delay")}
        className={isLocked("group-delay") ? "frozen" : ""}
        power={{ on: delayEnabled, onToggle: () => setDelayEnabled((v) => !v), disabled: isLocked("group-delay") }}
        actions={
          <>
            <GroupLockButton locked={isLocked("group-delay")} label="Delay" onToggle={() => toggleLock("group-delay")} />
          </>
        }
      >
        <div className="param-grid">
          <RateControl
            info="delayTime"
            kind="time"
            label="Time"
            division={delayDivision}
            disabled={isLocked("group-delay")}
            choices={delayDivisions}
            onChange={({ division }) => setDelayDivision(division)}
          />
          <NumberControl info="delayFeedback" label="Feedback" value={delayFeedback} min={0} max={0.85} step={0.01} decimals={2} locked={isLocked("group-delay")} onChange={setDelayFeedback} />
          <NumberControl info="delayMix" label="Mix" value={delayMix} min={0} max={0.75} step={0.01} decimals={2} locked={isLocked("group-delay")} onChange={setDelayMix} />
        </div>
      </Section>

      <Section
        info="reverb"
        icon={<Mountain size={15} />}
        title="Reverb"
        enabled={reverbEnabled}
        preview={<WavePreview values={reverbSamples(fxSettings)} />}
        summary={reverbEnabled ? `${reverbDecay.toFixed(2)} s · mix ${reverbMix.toFixed(2)}` : ""}
        open={isSectionOpen("fx-reverb")}
        onToggle={() => toggleSection("fx-reverb")}
        className={isLocked("group-reverb") ? "frozen" : ""}
        power={{ on: reverbEnabled, onToggle: () => setReverbEnabled((v) => !v), disabled: isLocked("group-reverb") }}
        actions={
          <>
            <GroupLockButton locked={isLocked("group-reverb")} label="Reverb" onToggle={() => toggleLock("group-reverb")} />
          </>
        }
      >
        <div className="param-grid">
          <NumberControl info="reverbDecay" label="Decay" value={reverbDecay} min={0.2} max={6} step={0.01} unit="s" decimals={2} locked={isLocked("group-reverb")} onChange={setReverbDecay} />
          <NumberControl info="reverbMix" label="Mix" value={reverbMix} min={0} max={0.75} step={0.01} decimals={2} locked={isLocked("group-reverb")} onChange={setReverbMix} />
        </div>
      </Section>
    </>
  );

  return (
    <>
      {!skyGone && <div className={`title-sky ${returning ? "is-arriving" : revealing ? "is-leaving" : ""}`} aria-hidden="true" />}
      {!entered && <TitleScreen returning={returning} onStart={startFromTitle} onEnter={setEntered} onLeave={() => setTreesUp(true)} />}
      {!leavesFallen && <FallingLeaves stopping={revealing} onDone={() => setLeavesFallen(true)} />}
      <LeafDrops ref={leafDropsRef} />
      <main className={`app ${revealing || entered ? "" : "is-waiting"} ${entered ? "" : "title-flying"} ${revealing && !returning ? "" : "has-sky"}`} ref={appRef}>
        <header
          className={`topbar ${topbarMenuOpen ? "menu-open" : ""}`}
          onPointerDown={(event) => {
            // Touching the bush (not a control) shakes three leaves loose.
            if (event.target.closest("button, input, select, label, a, [role='button'], .file-menu-panel, .categories-panel")) return;
            leafDropsRef.current?.drop(event.clientX, event.clientY);
          }}
        >
          <div className="topbar-backdrop" aria-hidden="true">
            <LeafyWaves grown={treesUp} leaves={appliedLook.leaves}>
              <Lightning ref={lightningRef} />
            </LeafyWaves>
          </div>
          <div className="brand-hero">
          <div
            className="brand-home"
            role="button"
            tabIndex={0}
            title="Back to the title screen"
            aria-label="Foliage: back to the title screen"
            onClick={returnToTitle}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                returnToTitle();
              }
            }}
          >
            <StencilMark />
          </div>
          </div>
          <div className="topbar-row">

            <button className="patch-button randomize-button" onClick={() => randomizeParameters()} title={explanations.randomize.short}>
              <Shuffle size={15} />
              Randomize
            </button>

            <button
              type="button"
              className={`patch-button chaos-button topbar-secondary ${chaosRolling ? "is-rolling" : ""}`}
              onClick={() => {
                // The roll lasts 0.7 s (see dice-roll in App.css).
                setChaosRolling(true);
                window.setTimeout(() => setChaosRolling(false), 750);
                chaosParameters();
              }}
              title={explanations.chaos.short}
            >
              <Dices size={14} />
              Chaos
            </button>

            <button
              type="button"
              className="patch-button icon-only topbar-menu-toggle"
              onClick={() => setTopbarMenuOpen((open) => !open)}
              aria-expanded={topbarMenuOpen}
              aria-label="More actions"
              title="More actions"
            >
              <MoreHorizontal size={16} />
            </button>

            <button
              className="patch-button reset-button topbar-secondary"
              onClick={() => {
                // Keeps the sampler's recording loaded (switched off), so
                // Reset never throws away your audio.
                const kept = sample;
                applyImportedPatch(initPatch);
                if (getSample(kept.sampleId)) setSample({ ...kept, enabled: false });
              }}
              title="Back to a single sine oscillator with everything else off"
            >
              <RotateCcw size={14} />
              Reset
            </button>

            <div className="history-buttons">
              <button type="button" className="patch-button icon-only" onClick={undoPatch} disabled={!canUndo} title="Undo (⌘Z)" aria-label="Undo">
                <Undo2 size={14} />
              </button>
              <button type="button" className="patch-button icon-only" onClick={redoPatch} disabled={!canRedo} title="Redo (⇧⌘Z)" aria-label="Redo">
                <Redo2 size={14} />
              </button>
            </div>

            <div className="categories-group topbar-secondary">
              <button
                type="button"
                className={`categories-toggle ${isSectionOpen("categories") ? "open" : ""}`}
                onClick={() => toggleSection("categories")}
                aria-expanded={isSectionOpen("categories")}
                title="Randomizer categories"
              >
                <ChevronRight size={14} className="section-chevron" />
                <span>{macroFields.map((field) => field.meta.label).join(" · ")}</span>
              </button>
              {/* Locks Type, Character, Motion and Space together, without
                  opening the categories. */}
              <button
                type="button"
                className={`categories-lock ${allCategoryLocksActive ? "is-locked" : ""}`}
                onClick={() => setAllCategoryLocks(!allCategoryLocksActive)}
                aria-pressed={allCategoryLocksActive}
                aria-label={allCategoryLocksActive ? "Unlock the categories" : "Lock the categories"}
                title={allCategoryLocksActive ? "Type, character, motion and space are locked: Randomize keeps them" : "Lock type, character, motion and space so Randomize keeps them"}
              >
                {allCategoryLocksActive ? <Lock size={13} /> : <Unlock size={13} />}
              </button>
            </div>

            <button
              type="button"
              className={`patch-button math-button topbar-secondary explain-toggle ${mathOpen ? "active" : ""}`}
              onClick={() => setMathOpen((open) => !open)}
              aria-pressed={mathOpen}
              title={explanations.math.short}
            >
              <Sigma size={14} />
              Math mode
            </button>

            <span className="topbar-spacer" />

            {/* Name, Save, Import and Export live in one menu. */}
            <FaqPanel />
            <div className="file-menu topbar-secondary" ref={fileMenuRef}>
              <button
                type="button"
                className={`patch-button file-menu-toggle ${fileMenuOpen ? "active" : ""}`}
                onClick={() => setFileMenuOpen((open) => !open)}
                aria-expanded={fileMenuOpen}
                aria-haspopup="true"
                title="Name, save, import and export this sound"
              >
                <FolderOpen size={14} />
                File
                <ChevronDown size={13} className="file-menu-chevron" />
              </button>
              {fileMenuOpen && (
                <div className="file-menu-panel">
                  <label className="file-menu-name">
                    <span>Name</span>
                    <input
                      className="patch-name-input"
                      value={patchName}
                      onChange={(e) => setPatchName(e.target.value)}
                      placeholder="Synth name"
                      aria-label="Patch name"
                    />
                  </label>
                  <label className="file-menu-name">
                    <span>Look</span>
                    <select className="look-select" value={lookId} onChange={(e) => setLookId(e.target.value)} aria-label="Look">
                      {lookOptions.map((look) => (
                        <option key={look.id} value={look.id}>
                          {look.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="patch-button" onClick={downloadPatchJson} title="Save this sound as a patch file you can import later">
                    <Download size={14} />
                    Save patch
                  </button>
                  <button className="patch-button" onClick={() => importInputRef.current?.click()} title="Open a patch JSON or zip">
                    <Upload size={14} />
                    Import patch
                  </button>
                  {fileError && (
                    <p className="sample-error" role="alert">
                      {fileError}
                    </p>
                  )}
                  <button className="export-button" onClick={exportLogicSamplerPack} disabled={isExporting} title="Export a playable sampler instrument for Logic">
                    <Download size={14} />
                    {isExporting ? `Exporting… ${Math.round(exportProgress * 100)}%` : "Export for Logic"}
                  </button>
                </div>
              )}
              <input
                ref={importInputRef}
                className="hidden-file-input"
                type="file"
                accept=".json,.zip,application/json,application/zip"
                onChange={handleImportPatchFile}
              />
            </div>
          </div>

          {isSectionOpen("categories") && (
            <div className="categories-panel">
              <div className="macro-strip">
                {macroFields.map(({ axis, label, value, setValue, options, meta }) => {
                  const lockKey = `macro-${axis}`;
                  const locked = isLocked(lockKey);

                  return (
                    <div key={axis} className={`macro-field ${locked ? "locked" : ""}`}>
                      <span className="macro-field-label">{label}</span>
                      <select
                        value={value}
                        onChange={(e) => {
                          // Choosing a category rolls a new sound for it right away.
                          setValue(e.target.value);
                          randomizeParameters({ categories: { type: synthType, character: synthCharacter, motion: synthMotion, space: synthSpace, [axis]: e.target.value } });
                        }}
                        title={meta.note}
                      >
                        {options.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className={`axis-lock ${locked ? "is-locked" : ""}`}
                        onClick={() => toggleLock(lockKey)}
                        title={locked ? `${label} is kept when randomizing` : `Keep ${label} when randomizing`}
                        aria-pressed={locked}
                      >
                        {locked ? <Lock size={12} /> : <Unlock size={12} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </header>

        <div className="workspace">
          <div className="workspace-column" ref={groupColumnRef}>
            <SectionGroup
              id="sources"
              title="Sources"
              open={isGroupOpen("sources")}
              onToggle={() => toggleGroup("sources")}
              enabled={sourcesEnabled}
              className={allSourcesFrozen ? "frozen" : ""}
              power={{ on: sourcesEnabled, onToggle: () => setSourcesEnabled((v) => !v), disabled: allSourcesFrozen }}
              actions={<GroupLockButton locked={allSourcesFrozen} label="Sources" onToggle={() => setLockGroup(sourceLockKeys, !allSourcesFrozen)} />}
            >
              {oscillatorsSection}
              {noiseSection}
              {objectSection}
              {sampleSection}
            </SectionGroup>
            <SectionGroup
              id="shaping"
              title="Shaping"
              open={isGroupOpen("shaping")}
              onToggle={() => toggleGroup("shaping")}
              enabled={shapingEnabled}
              className={allShapingFrozen ? "frozen" : ""}
              power={{ on: shapingEnabled, onToggle: () => setShapingEnabled((v) => !v), disabled: allShapingFrozen }}
              actions={<GroupLockButton locked={allShapingFrozen} label="Shaping" onToggle={() => setLockGroup(shapingLockKeys, !allShapingFrozen)} />}
            >
              {voiceSection}
              {filterSection}
              {modulationSection}
            </SectionGroup>
            <SectionGroup
              id="effects"
              title="Effects"
              open={isGroupOpen("effects")}
              onToggle={() => toggleGroup("effects")}
              enabled={effectsEnabled}
              className={allEffectsFrozen ? "frozen" : ""}
              power={{ on: effectsEnabled, onToggle: () => setEffectsEnabled((v) => !v), disabled: allEffectsFrozen }}
              actions={
  <GroupLockButton locked={allEffectsFrozen} label="Effects" onToggle={() => setLockGroup(effectLockKeys, !allEffectsFrozen)} />
              }
            >
              {effectsSection}
            </SectionGroup>
          </div>
          <div className={`workspace-scope ${mathOpen ? "has-math" : ""}`}>
            {/* The scope stays mounted while hidden: it also drives the
                header's leaves (--level, --pitch). */}
            <div className="scope-holder" hidden={mathOpen}>
              <Oscilloscope analyserRef={outputAnalyserRef} on={scopeOn} onToggle={() => setScopeOn((value) => !value)} />
            </div>
            {mathOpen && (
              <ViewBoundary name="Math mode">
              <Suspense fallback={<div className="math-panel">Loading the math…</div>}>
                <MathPanel
                  sound={sound}
                  name={patchName}
                  noteName={`${keyboardRoot}${keyboardOctave}`}
                  frequency={midiToFrequency(noteNameToMidi(`${keyboardRoot}${keyboardOctave}`))}
                  ottDepth={ottEnabled && effectsEnabled ? ottDepth : 0}
                  playNote={(frequency, velocity) => noteOn(frequency, { velocity })}
                  releaseNote={noteOff}
                  onClose={() => setMathOpen(false)}
                />
              </Suspense>
              </ViewBoundary>
            )}
          </div>
        </div>

        <footer
          ref={keyboardRef}
          className="keyboard-dock"
          tabIndex={0}
          onPointerDown={focusKeyboardPanel}
          onBlur={stopAllKeyboardNotes}
          aria-label="Playable keyboard. Press number keys 1 through 8 unless typing in a field."
        >
          <div className="keyboard-dock-controls">
            <span className="keyboard-dock-title">
              <Keyboard size={15} />
              Keys 1–8
            </span>
            <div className="keyboard-dock-selects">
              <label className="select-label">
                <span className="dock-label-text">
                  <InfoTip id="key">Key</InfoTip>
                </span>
                <select value={keyboardRoot} onChange={(e) => setKeyboardRoot(e.target.value)} aria-label="Key">
                  {rootOptions.map(([root, label]) => (
                    <option key={root} value={root}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="select-label">
                <span className="dock-label-text">
                  <InfoTip id="kbOctave" value={keyboardOctave}>Oct</InfoTip>
                </span>
                <select value={keyboardOctave} onChange={(e) => setKeyboardOctave(Number(e.target.value))} aria-label="Octave">
                  {[1, 2, 3, 4, 5, 6].map((octave) => (
                    <option key={octave} value={octave}>
                      {octave}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="select-label">
              <span className="dock-label-text">
                  <InfoTip id="scale" value={chordsLine(Math.max(0, chromaticNotes.indexOf(keyboardRoot)), keyboardScale)}>Scale</InfoTip>
                </span>
              <select value={keyboardScale} onChange={(e) => setKeyboardScale(e.target.value)} aria-label="Scale">
                {Object.entries(scales).map(([id, scale]) => (
                  <option key={id} value={id}>
                    {scale.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="select-label tempo-label" title="Tempo for anything synced to the beat (LFOs, envelopes, delay, chorus)">
              <span className="dock-label-text">
                  <InfoTip id="bpm" value={autoTempo}>BPM</InfoTip>
                </span>
              <NumberField value={autoTempo} min={20} max={300} step={1} decimals={0} onChange={setAutoTempo} ariaLabel="Tempo in BPM" />
            </label>
          </div>

          <div className="keyboard">
            {keyboardNotes.map((note, index) => (
              <button
                key={note.name}
                className={`key ${activeKeyboardNotes[note.name] ? "is-playing" : ""}`}
                title="Press lower on the key to play louder"
                onPointerDown={(event) => {
                  event.preventDefault();
                  keyboardRef.current?.focus();
                  // Like a real key: pressed near the bottom plays loud, near the top soft.
                  const rect = event.currentTarget.getBoundingClientRect();
                  const depth = clamp((event.clientY - rect.top) / Math.max(rect.height, 1), 0, 1);
                  startKeyboardNote(index, 0.3 + 0.7 * depth);
                }}
                onPointerUp={() => stopKeyboardNote(index)}
                onPointerLeave={() => stopKeyboardNote(index)}
                onPointerCancel={() => stopKeyboardNote(index)}
              >
                <span>{note.name}</span>
                <small>{index + 1}</small>
                {note.name === "C4" && <i className="middle-c" title="Middle C (called C3 in Logic and Ableton)" />}
              </button>
            ))}
          </div>
        </footer>
      </main>
    </>
  );
}

export default App;
