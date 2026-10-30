import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import {
  Waves,
  Keyboard,
  Sparkles,
  Layers,
  Filter,
  Orbit,
  SlidersHorizontal,
  Shuffle,
  Download,
  Upload,
  Lock,
  Unlock,
  Activity,
  ChevronRight,
  Play,
  Square,
  Music,
  RotateCcw,
  Undo2,
  Redo2,
  Grid3x3,
  Cable,
  Box,
} from "lucide-react";
import "./App.css";
import { usePatchHistory } from "./state/usePatchHistory.js";
import { createDefaultModMatrix, getModSource, getModTarget, sanitizeModMatrix, lfo2Waves } from "./lib/modMatrix.js";
import { ModMatrixPanel } from "./components/ModMatrixPanel.jsx";
import { connectMidi, createControllerBus, isMidiSupported, pitchBendRangeCents } from "./audio/midi.js";
import { createDefaultModal, modalMaterials, modalShapes, sanitizeModal } from "./lib/modal.js";

// three.js is large, so the 3D object view loads only once its section opens.
const ObjectViewer = lazy(() => import("./components/ObjectViewer.jsx"));
import { NumberControl, SliderControl } from "./components/Controls.jsx";
import { Section } from "./components/Section.jsx";
import { audioBufferToWav } from "./audio/wav.js";
import { measureSoundCalibration, renderSound } from "./audio/render.js";
import { Oscilloscope } from "./components/Oscilloscope.jsx";
import {
  buildVoice,
  createMasterBus,
  getCalibratedGain,
  getDistortionLabel,
  getSyncedPhase,
  loadBitcrusherModule,
  noiseRequiredTypes,
  releaseVoiceAt,
  voiceOutputGain,
} from "./audio/engine.js";
import { generateMelodyPhrase, generateRepeatPhrase, keyboardPattern, scales } from "./lib/melody.js";
import {
  chorusSamples,
  delaySamples,
  effectsChainSamples,
  filterResponseSamples,
  glideSamples,
  industrialSamples,
  morphedWaveSamples,
  ottSamples,
  lfoSamples,
  oscillatorMixSamples,
  reverbSamples,
  shapersSamples,
  textureSamples,
} from "./lib/visuals.js";
import { ShapeEditor, WavePreview } from "./components/ShapeEditor.jsx";
import {
  createDefaultShapers,
  createDefaultWave,
  getShaperTiming,
  shaperDivisions,
  randomWaveShape,
  rollShaper,
  envelopeDisplaySamples,
  sampleShape,
  sanitizeShape,
  sanitizeShapers,
  shaperTargets,
  waveValueAt,
} from "./lib/shapes.js";

const waveTypes = ["sine", "saw", "square", "triangle", "draw"];
const filterTypes = ["lowpass", "highpass", "bandpass", "formant", "comb"];
const filter2Types = ["lowpass", "highpass", "bandpass", "notch"];
const vowelLabels = ["A", "E", "I", "O", "U"];
const fmRatios = [0.5, 1, 1.5, 2, 3, 4];
const voiceModes = ["poly", "mono", "legato"];
const lfoTargets = ["off", "pitch", "filter"];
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
  { key: "macro-quality", label: "Quality" },
  { key: "macro-type", label: "Type" },
  { key: "macro-character", label: "Character" },
  { key: "macro-motion", label: "Motion" },
  { key: "macro-space", label: "Space" },
  { key: "macro-transient", label: "Transient" },
  { key: "macro-density", label: "Density" },
  { key: "macro-register", label: "Register" },
];
const effectLockKeys = ["group-ott", "group-texture", "group-industrial", "group-chorus", "group-delay", "group-reverb"];
const presetModules = import.meta.glob("../synth-jsons/*.json", { eager: true });

const chromaticNotes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const rootOptions = ["C", "D", "E", "F", "G", "A", "B"];
const maxLiveVoices = 10;
// The Reset button's starting point: a single plain sine and nothing else.
const initPatch = {
  name: "Init",
  oscillators: Array.from({ length: 8 }, (_, index) => ({
    enabled: index === 0,
    type: "sine",
    octave: 0,
    detune: 0,
    gain: index === 0 ? 0.5 : 0.2,
    phase: 0,
    unison: 1,
    unisonSpread: 20,
    mod: "none",
    modAmount: 2,
    modRatio: 1,
    morph: 0,
    morphType: "square",
  })),
  envelope: { attack: 0.01, decay: 0.2, sustain: 0.8, release: 0.3 },
  filter: {
    type: "lowpass",
    cutoff: 12000,
    resonance: 0.7,
    envelopeAmount: 0,
    envelope: { attack: 0.005, decay: 0.25, sustain: 0.4, release: 0.3 },
    drive: 0,
    vowel: 0,
    filter2: { enabled: false, type: "highpass", cutoff: 180, resonance: 0.7, routing: "serial" },
  },
  voice: { mode: "poly", glide: 0.08 },
  lfo: { target: "off", rate: 1, depth: 0 },
  modifiers: {
    noiseLevel: 0,
    drive: 0,
    distortionType: "softClip",
    bitcrushBits: 16,
    bitcrushAmount: 0,
    ringModRate: 48,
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

// Unison copies, FM/sync modulation, and the morph partner wave.
const oscillatorDefaults = { unison: 1, unisonSpread: 20, mod: "none", modAmount: 2, modRatio: 1, morph: 0, morphType: "square" };

const initialOscillators = [
  { id: 1, enabled: true, type: "saw", octave: 0, detune: -8, gain: 0.26, phase: 0, ...oscillatorDefaults },
  { id: 2, enabled: true, type: "saw", octave: 0, detune: 8, gain: 0.26, phase: 18, ...oscillatorDefaults },
  { id: 3, enabled: true, type: "square", octave: -1, detune: 0, gain: 0.14, phase: 0, ...oscillatorDefaults },
  { id: 4, enabled: false, type: "triangle", octave: 1, detune: -4, gain: 0.08, phase: 90, ...oscillatorDefaults },
  { id: 5, enabled: false, type: "saw", octave: 1, detune: 14, gain: 0.07, phase: 180, ...oscillatorDefaults },
  { id: 6, enabled: false, type: "sine", octave: 2, detune: -18, gain: 0.05, phase: 270, ...oscillatorDefaults },
  { id: 7, enabled: false, type: "triangle", octave: -2, detune: 5, gain: 0.05, phase: 45, ...oscillatorDefaults },
  { id: 8, enabled: false, type: "square", octave: 1, detune: 22, gain: 0.04, phase: 135, ...oscillatorDefaults },
];

// Everything the patch store tracks (and undo/redo restores). UI state such as
// open sections, locks and keyboard settings stays outside it.
const initialPatchState = {
  oscillators: initialOscillators,
  shapers: createDefaultShapers(),
  attack: 0.015,
  decay: 0.16,
  sustain: 0.62,
  release: 0.42,
  filterType: "lowpass",
  filterCutoff: 3400,
  filterResonance: 2.2,
  filterEnvelopeAmount: 2800,
  filterAttack: 0.005,
  filterDecay: 0.25,
  filterSustain: 0.4,
  filterRelease: 0.3,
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
  lfoTarget: "filter",
  lfoRate: 0.85,
  lfoDepth: 350,
  noiseLevel: 0.025,
  drive: 0.08,
  chorusMix: 0.18,
  chorusRate: 0.65,
  chorusDepthMs: 4,
  delayTime: 0.22,
  delayFeedback: 0.18,
  delayMix: 0.14,
  distortionType: "softClip",
  bitcrushBits: 12,
  bitcrushAmount: 0,
  ringModRate: 48,
  ringModMix: 0,
  toneCutoff: 7200,
  toneResonance: 0.8,
  reverbDecay: 1.6,
  reverbMix: 0.08,
  noiseEnabled: true,
  chorusEnabled: true,
  delayEnabled: true,
  bitcrushEnabled: false,
  ringModEnabled: false,
  reverbEnabled: true,
  randomizeMode: "balanced",
  synthType: "lead",
  synthCharacter: "neutral",
  synthMotion: "subtle",
  synthSpace: "room",
  synthTransient: "punch",
  synthDensity: "layered",
  synthRegister: "mid",
  patchName: "Synthpop Lead",
  modMatrix: createDefaultModMatrix(),
  modal: createDefaultModal(),
  lfo2Rate: 2,
  lfo2Wave: "triangle",
};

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

function labelFromPresetPath(path) {
  return path
    .split("/")
    .pop()
    .replace(/\.json$/i, "")
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const builtInPresets = Object.entries(presetModules)
  .map(([path, module]) => {
    const patch = module.default || module;

    return {
      id: path,
      label: labelFromPresetPath(path),
      patch,
    };
  })
  .sort((a, b) => a.label.localeCompare(b.label));

function sanitizeFileName(name) {
  return (
    name
      .trim()
      .replace(/[^a-z0-9-_ ]/gi, "")
      .replace(/\s+/g, "_")
      .slice(0, 48) || "Fourier_Foundry_Synth"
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

function GroupLockButton({ locked, label, onToggle }) {
  return (
    <button
      type="button"
      className={`group-lock-button ${locked ? "is-locked" : ""}`}
      onClick={onToggle}
      title={locked ? `Unfreeze ${label}` : `Freeze ${label}`}
    >
      {locked ? <Lock size={12} /> : <Unlock size={12} />}
      {locked ? "Frozen" : "Freeze"}
    </button>
  );
}

function App() {
  const { patch, setters, checkpoint, undo, redo, canUndo, canRedo } = usePatchHistory(initialPatchState);
  const {
    oscillators, shapers, attack, decay, sustain, release, filterType, filterCutoff, filterResonance,
    filterEnvelopeAmount, filterAttack, filterDecay, filterSustain, filterRelease, filterDrive, filterVowel,
    filter2Enabled, filter2Type, filter2Cutoff, filter2Resonance, filter2Routing, voiceMode, glideTime,
    ottEnabled, ottDepth, lfoTarget, lfoRate, lfoDepth, noiseLevel, drive, chorusMix, chorusRate,
    chorusDepthMs, delayTime, delayFeedback, delayMix, distortionType, bitcrushBits, bitcrushAmount,
    ringModRate, ringModMix, toneCutoff, toneResonance, reverbDecay, reverbMix, noiseEnabled, chorusEnabled,
    delayEnabled, bitcrushEnabled, ringModEnabled, reverbEnabled, randomizeMode, synthType, synthCharacter,
    synthMotion, synthSpace, synthTransient, synthDensity, synthRegister, patchName, modMatrix, lfo2Rate, lfo2Wave, modal,
  } = patch;
  const {
    setOscillators, setShapers, setAttack, setDecay, setSustain, setRelease, setFilterType, setFilterCutoff,
    setFilterResonance, setFilterEnvelopeAmount, setFilterAttack, setFilterDecay, setFilterSustain,
    setFilterRelease, setFilterDrive, setFilterVowel, setFilter2Enabled, setFilter2Type, setFilter2Cutoff,
    setFilter2Resonance, setFilter2Routing, setVoiceMode, setGlideTime, setOttEnabled, setOttDepth,
    setLfoTarget, setLfoRate, setLfoDepth, setNoiseLevel, setDrive, setChorusMix, setChorusRate,
    setChorusDepthMs, setDelayTime, setDelayFeedback, setDelayMix, setDistortionType, setBitcrushBits,
    setBitcrushAmount, setRingModRate, setRingModMix, setToneCutoff, setToneResonance, setReverbDecay,
    setReverbMix, setNoiseEnabled, setChorusEnabled, setDelayEnabled, setBitcrushEnabled, setRingModEnabled,
    setReverbEnabled, setRandomizeMode, setSynthType, setSynthCharacter, setSynthMotion, setSynthSpace,
    setSynthTransient, setSynthDensity, setSynthRegister, setPatchName, setModMatrix, setLfo2Rate, setLfo2Wave, setModal,
  } = setters;
  const [openSections, setOpenSections] = useState(["oscillators", "object", "shapers", "effects"]);
  const shapersRef = useRef(shapers);
  const noteStartRef = useRef(0);


  const [tempoEpoch, setTempoEpoch] = useState(0);






  const [keyboardRoot, setKeyboardRoot] = useState("C");
  const [keyboardOctave, setKeyboardOctave] = useState(4);
  const [keyboardScale, setKeyboardScale] = useState("major");
  const [autoPlayMode, setAutoPlayMode] = useState(null);
  const [autoTempo, setAutoTempo] = useState(112);
  const [autoSwapBars, setAutoSwapBars] = useState(4);
  const [autoNote, setAutoNote] = useState(null);
  const autoPlayRef = useRef({ running: false, bars: 0, timers: new Set(), voices: new Set() });
  const autoPlayLatestRef = useRef(null);
  const [activeKeyboardNotes, setActiveKeyboardNotes] = useState({});
  const [activeMidiNotes, setActiveMidiNotes] = useState({});
  const [midiStatus, setMidiStatus] = useState(() => (isMidiSupported() ? "off" : "unsupported"));
  const [midiDevices, setMidiDevices] = useState([]);
  const [locks, setLocks] = useState({});

  const [isExporting, setIsExporting] = useState(false);
  const [selectedPresetId, setSelectedPresetId] = useState("");

  const keyboardRef = useRef(null);
  const appRef = useRef(null);
  const importInputRef = useRef(null);

  const audioContextRef = useRef(null);
  const outputAnalyserRef = useRef(null);
  const masterBusRef = useRef(null);
  const levelCalibrationRef = useRef(null);
  const activeVoicesRef = useRef([]);
  const keyboardVoicesRef = useRef({});
  const monoRef = useRef({ voice: null, held: [], lastFrequency: null, nextId: 0 });
  const playheadTimingRef = useRef({ tempo: 112, epoch: 0 });
  const keyboardHandlersRef = useRef({ keyDown: null, keyUp: null });
  const controllersRef = useRef(null);
  // Live MIDI: held notes by MIDI number, plus notes the sustain pedal is holding.
  const midiRef = useRef({ connection: null, notes: new Map(), sustain: false, sustained: new Set() });
  const midiLatestRef = useRef(null);
  // When the struck object last rang, for the 3D view's animation.
  const modalHitRef = useRef(null);

  useEffect(() => {
    shapersRef.current = shapers;
  }, [shapers]);

  useEffect(() => {
    playheadTimingRef.current = { tempo: autoTempo, epoch: tempoEpoch };
  }, [autoTempo, tempoEpoch]);

  // Stable playhead getters (created once) that read the latest shapers and
  // tempo from refs, so the editors' animation loops never restart.
  const [shaperPlayheads] = useState(() =>
    Object.fromEntries(
      createDefaultShapers().map(({ id }) => [
        id,
        () => {
          const shaper = shapersRef.current.find((item) => item.id === id);
          const isPlaying = activeVoicesRef.current.some((voice) => !voice.released);
          if (!shaper || !isPlaying) return null;

          const { tempo, epoch } = playheadTimingRef.current;
          const { rate, length } = getShaperTiming(shaper, tempo);
          if (shaper.mode === "once") return Math.min(1, (performance.now() - noteStartRef.current) / 1000 / length);
          return getSyncedPhase((audioContextRef.current?.currentTime ?? 0) - epoch, rate);
        },
      ])
    )
  );

  const keyboardNotes = useMemo(() => getScaleKeyboard(keyboardRoot, keyboardOctave, keyboardScale), [keyboardRoot, keyboardOctave, keyboardScale]);

  // Undo/redo move through whole patch states; the preset menu no longer
  // describes the result, so it resets to None.
  function undoPatch() {
    if (!canUndo) return;
    undo();
    setSelectedPresetId("");
  }

  function redoPatch() {
    if (!canRedo) return;
    redo();
    setSelectedPresetId("");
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
      const target = event.target;
      if (target instanceof HTMLElement && (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) || target.isContentEditable)) return;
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
    const key = `osc-${id}-${field}`;
    if (isLocked(key) || isLocked(`osc-${id}`) || isLocked("group-oscillators")) return;

    setOscillators((current) =>
      current.map((osc) => (osc.id === id ? { ...osc, [field]: value } : osc))
    );
  }

  function selectOscillatorWave(id, type) {
    if (isLocked(`osc-${id}`) || isLocked("group-oscillators")) return;

    setOscillators((current) =>
      current.map((osc) => (osc.id === id ? { ...osc, type, wave: osc.wave || createDefaultWave() } : osc))
    );
  }

  function isSectionOpen(id) {
    return openSections.includes(id);
  }

  function selectMorphWave(id, morphType) {
    if (isLocked(`osc-${id}`) || isLocked("group-oscillators")) return;

    setOscillators((current) =>
      current.map((osc) => (osc.id === id ? { ...osc, morphType, morphWave: osc.morphWave || createDefaultWave() } : osc))
    );
  }

  function toggleSection(id) {
    setOpenSections((current) => (current.includes(id) ? current.filter((openId) => openId !== id) : [...current, id]));
  }

  function updateShaper(id, changes) {
    setShapers((current) => current.map((shaper) => (shaper.id === id ? { ...shaper, ...changes } : shaper)));
  }

  function setIfUnlocked(key, setter, value, groupKey) {
    if (!isLocked(key) && (!groupKey || !isLocked(groupKey))) setter(value);
  }

  function randomizeParameters() {
    checkpoint();
    setSelectedPresetId("");
    const app = appRef.current;
    if (app) {
      app.classList.remove("is-randomizing");
      void app.offsetWidth;
      app.classList.add("is-randomizing");
    }

    const shouldRollAxis = (axis) => !isLocked(`macro-${axis}`);
    const mode = shouldRollAxis("quality") ? pick(randomizeModes).id : randomizeMode;
    const type = shouldRollAxis("type") ? pick(synthTypeOptions).id : synthType;
    const character = shouldRollAxis("character") ? pick(characterOptions).id : synthCharacter;
    const motion = shouldRollAxis("motion") ? pick(motionOptions).id : synthMotion;
    const space = shouldRollAxis("space") ? pick(spaceOptions).id : synthSpace;
    const transient = shouldRollAxis("transient") ? pick(transientOptions).id : synthTransient;
    const density = shouldRollAxis("density") ? pick(densityOptions).id : synthDensity;
    const register = shouldRollAxis("register") ? pick(registerOptions).id : synthRegister;
    const chance = (p) => Math.random() < p;

    if (!isLocked("macro-quality")) setRandomizeMode(mode);
    if (!isLocked("macro-type")) setSynthType(type);
    if (!isLocked("macro-character")) setSynthCharacter(character);
    if (!isLocked("macro-motion")) setSynthMotion(motion);
    if (!isLocked("macro-space")) setSynthSpace(space);
    if (!isLocked("macro-transient")) setSynthTransient(transient);
    if (!isLocked("macro-density")) setSynthDensity(density);
    if (!isLocked("macro-register")) setSynthRegister(register);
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
      const noiseRequired = noiseRequiredTypes.includes(type);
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

    if (noiseRequiredTypes.includes(type)) {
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

    // Unison follows density; FM, sync and morph appear by character and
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
      const morphOn = !isPercussiveType && chance(0.15 * wildness);

      return {
        unison: unison ? randInt(unison[0], unison[1]) : 1,
        unisonSpread: unison ? randInt(unison[2], unison[3]) : 20,
        mod,
        modAmount: mod === "fm" ? rand(0.5, 2 + 2 * wildness, 2) : mod === "sync" ? rand(1.5, 2.5 + wildness * 1.5, 2) : 2,
        modRatio: mod === "fm" ? pick([1, 1, 2, 3, 0.5, 1.5]) : 1,
        morph: morphOn ? rand(0.2, 0.8, 2) : 0,
        morphType: pick(wavePool),
      };
    };

    // Every patch needs a sound source: if no oscillator ends up on and noise
    // is off, turn on noise for noise-driven types or the first oscillator.
    const oscillatorLocked = (osc) => isLocked("group-oscillators") || isLocked(`osc-${osc.id}`);
    const layerOn = oscillators.map((osc, index) => (oscillatorLocked(osc) ? osc.enabled : shouldEnableLayer(index)));
    if (!layerOn.some(Boolean) && !effectOn.noise) {
      if (noiseRequiredTypes.includes(type) || isLocked("group-oscillators")) effectOn.noise = true;
      else layerOn[oscillators.findIndex((osc) => !oscillatorLocked(osc))] = true;
    }

    if (!isLocked("group-oscillators")) {
      setOscillators((current) =>
        current.map((osc, index) => {
          if (isLocked(`osc-${osc.id}`)) return osc;
          const drawn = chance(drawWaveChance);
          const detuneRange = type === "kick" ? 8 : Math.round(14 * densityProfile.detuneScale * (register === "spread" ? 1.15 : 1));
          const nextGain = clamp(typeProfile.gain(index) * densityProfile.gainScale, 0, 0.8);
          const baseOctave = densityProfile.unison && !isPercussiveType ? typeProfile.octave(index > 1 ? 1 : index) : typeProfile.octave(index);

          return {
            ...osc,
            enabled: layerOn[index],
            type: drawn ? "draw" : pick(wavePool),
            wave: drawn ? randomWaveShape({ jagged: jaggedWaves }) : osc.wave,
            octave: isLocked(`osc-${osc.id}-octave`) ? osc.octave : applyRegisterOctave(baseOctave, index),
            detune: isLocked(`osc-${osc.id}-detune`) ? osc.detune : randInt(-detuneRange, detuneRange),
            gain: isLocked(`osc-${osc.id}-gain`) ? osc.gain : Number(nextGain.toFixed(2)),
            phase: isLocked(`osc-${osc.id}-phase`) ? osc.phase : randInt(0, 360),
            ...rollOscillatorExtras(index),
          };
        })
      );
    }

    if (!isLocked("group-filter")) {
      const formantChance = ["hollow", "dreamy", "glassy"].includes(character) ? 0.18 : 0.04;
      const combChance = character === "metallic" ? 0.2 : 0.03;
      const filterRoll = Math.random();
      const specialFilter = isPercussiveType && type !== "perc" ? null : filterRoll < formantChance ? "formant" : filterRoll < formantChance + combChance ? "comb" : null;
      setFilterType(specialFilter || pick(characterProfile.forceFilter || typeProfile.filter));
      setFilterVowel(rand(0, 4, 2));

      // The filter envelope gets its own timing, shaped by the transient.
      setFilterAttack(clamp(rand(...typeProfile.attack, 3) * transientProfile.attack, 0.001, 1.5));
      setFilterDecay(clamp(rand(...typeProfile.decay, 3) * transientProfile.decay * rand(0.6, 1.6), 0.005, 2));
      setFilterSustain(clamp(type === "pluck" || isPercussiveType ? rand(0, 0.25) : rand(0.15, 0.8), 0, 1));
      setFilterRelease(clamp(rand(...typeProfile.release, 2) * transientProfile.release, 0.02, 3));

      const filterDriveChance = ["gritty", "buzzy"].includes(character) || mode === "industrial" ? 0.5 : 0.15;
      setFilterDrive(chance(filterDriveChance) ? rand(0.1, 0.4 + 0.3 * (wildness - 1), 2) : 0);

      const secondFilter = chance(mode === "industrial" ? 0.45 : 0.25);
      setFilter2Enabled(secondFilter);
      if (secondFilter) {
        const cleanup = chance(0.6);
        setFilter2Type(cleanup ? "highpass" : pick(["bandpass", "notch", "lowpass"]));
        setFilter2Cutoff(cleanup ? randInt(60, type === "bass" || type === "kick" ? 120 : 400) : randInt(400, 6000));
        setFilter2Resonance(rand(0.5, cleanup ? 2 : 8, 1));
        setFilter2Routing(chance(0.75) ? "serial" : "parallel");
      }
    }

    setIfUnlocked("attack", setAttack, clamp(rand(...typeProfile.attack) * transientProfile.attack, 0.001, 1), "group-envelope");
    setIfUnlocked("decay", setDecay, clamp(rand(...typeProfile.decay) * transientProfile.decay, 0.001, 1), "group-envelope");
    setIfUnlocked("sustain", setSustain, clamp(rand(...typeProfile.sustain) * transientProfile.sustain, 0, 1), "group-envelope");
    setIfUnlocked("release", setRelease, clamp(rand(...typeProfile.release) * transientProfile.release, 0.01, 2), "group-envelope");

    setIfUnlocked("filterCutoff", setFilterCutoff, randInt(Math.min(...scaledCutoff), Math.max(...scaledCutoff)), "group-filter");
    setIfUnlocked("filterResonance", setFilterResonance, clamp(rand(typeProfile.resonance[0], mode === "clean" ? Math.min(typeProfile.resonance[1], 4.8) : typeProfile.resonance[1], 1) + characterProfile.resonanceAdd, 0.1, 18), "group-filter");
    setIfUnlocked("filterEnvelopeAmount", setFilterEnvelopeAmount, randInt(...typeProfile.envelope), "group-filter");

    const allowedMotionTargets = motionProfile.targets.filter((target) => typeProfile.lfoTargets.includes(target) || target === "off");
    const nextTarget = pick(allowedMotionTargets.length > 0 ? allowedMotionTargets : ["off"]);
    if (!isLocked("group-lfo")) {
      setLfoTarget(nextTarget);
    }
    setIfUnlocked("lfoRate", setLfoRate, rand(Math.max(typeProfile.lfoRate[0], motionProfile.rate[0]), motionProfile.rate[1], 2), "group-lfo");
    setIfUnlocked("lfoDepth", setLfoDepth, nextTarget === "pitch" ? randInt(...motionProfile.pitchDepth) : randInt(...motionProfile.filterDepth), "group-lfo");

    if (!isLocked("group-texture")) setNoiseEnabled(effectOn.noise);
    if (!isLocked("group-chorus")) setChorusEnabled(effectOn.chorus);
    if (!isLocked("group-delay")) setDelayEnabled(effectOn.delay);
    if (!isLocked("group-industrial")) {
      setBitcrushEnabled(effectOn.bitcrush);
      setRingModEnabled(effectOn.ring);
    }
    if (!isLocked("group-reverb")) setReverbEnabled(effectOn.reverb);

    const noiseHeavyType = noiseRequiredTypes.includes(type);
    const noiseMin = type === "snare" || type === "clap" ? 0.012 : noiseHeavyType ? 0.05 : 0.002;
    const noiseMax = type === "snare" || type === "clap" ? 0.052 : noiseHeavyType ? 0.16 : mode === "industrial" || character === "gritty" ? 0.032 : 0.018;
    setIfUnlocked("noiseLevel", setNoiseLevel, effectOn.noise ? rand(noiseMin * transientProfile.noiseScale, noiseMax * transientProfile.noiseScale, 3) : 0, "group-texture");
    setIfUnlocked("drive", setDrive, clamp(rand(type === "kick" ? 0.08 : mode === "industrial" ? 0.18 : 0, profile.driveMax, 2) + characterProfile.driveAdd, 0, 1), "group-texture");
    if (!isLocked("group-texture")) {
      setDistortionType(characterProfile.distortion ? pick(characterProfile.distortion) : mode === "clean" ? pick(["softClip", "asymmetric"]) : pick(distortionTypes));
    }

    setIfUnlocked("chorusMix", setChorusMix, effectOn.chorus ? rand(...spaceProfile.chorusMix, 2) : 0, "group-chorus");
    setIfUnlocked("chorusRate", setChorusRate, rand(0.1, 2.4, 2), "group-chorus");
    setIfUnlocked("chorusDepthMs", setChorusDepthMs, rand(0, type === "pad" ? 18 : mode === "clean" ? 10 : 16, 1), "group-chorus");

    setIfUnlocked("delayTime", setDelayTime, spaceProfile.delayTime ? rand(...spaceProfile.delayTime, 2) : rand(type === "kick" ? 0.04 : 0.05, type === "pluck" ? 0.42 : 0.65, 2), "group-delay");
    setIfUnlocked("delayFeedback", setDelayFeedback, effectOn.delay ? rand(...spaceProfile.delayFeedback, 2) : 0, "group-delay");
    setIfUnlocked("delayMix", setDelayMix, effectOn.delay ? rand(...spaceProfile.delayMix, 2) : 0, "group-delay");

    setIfUnlocked("bitcrushBits", setBitcrushBits, effectOn.bitcrush ? randInt(4, 14) : 16, "group-industrial");
    setIfUnlocked("bitcrushAmount", setBitcrushAmount, effectOn.bitcrush ? rand(0.08, profile.crushMax, 2) : 0, "group-industrial");
    setIfUnlocked("ringModRate", setRingModRate, randInt(mode === "clean" ? 12 : 18, 360), "group-industrial");
    setIfUnlocked("ringModMix", setRingModMix, effectOn.ring ? rand(0.04, profile.ringMax, 2) : 0, "group-industrial");
    setIfUnlocked("toneCutoff", setToneCutoff, clamp(Math.round(randInt(type === "bass" || type === "kick" ? 800 : mode === "industrial" ? 1200 : 2800, 12000) * characterProfile.toneScale), 400, 16000), "group-industrial");
    setIfUnlocked("toneResonance", setToneResonance, rand(0.2, mode === "industrial" ? 6.5 : 4.2, 1), "group-industrial");

    setIfUnlocked("reverbDecay", setReverbDecay, rand(...spaceProfile.reverbDecay, 2), "group-reverb");
    setIfUnlocked("reverbMix", setReverbMix, effectOn.reverb ? rand(...spaceProfile.reverbMix, 2) : 0, "group-reverb");

    if (!isLocked("group-voice")) {
      const monoRoll = Math.random();
      const monoChance = type === "bass" ? 0.4 : type === "lead" ? 0.3 : type === "pluck" ? 0.1 : 0;
      setVoiceMode(monoRoll < monoChance * 0.6 ? "legato" : monoRoll < monoChance ? "mono" : "poly");
      setGlideTime(rand(0.03, mode === "industrial" ? 0.35 : 0.22, 3));
    }

    if (!isLocked("group-ott")) {
      const ottChance = { clean: 0.08, balanced: 0.3, industrial: 0.55 }[mode] ?? 0.3;
      setOttEnabled(chance(ottChance));
      setOttDepth(rand(0.3, mode === "clean" ? 0.5 : 0.9, 2));
    }

    // Shapers follow the categories: motion sets how often they appear and how
    // fast loops run, transient stretches one-shots, quality sets intensity.
    if (!isLocked("group-shapers")) {
      const motionBonus = { still: -0.1, subtle: 0, pulse: 0.12, wobble: 0.15, vibrato: 0.05, chaotic: 0.2 }[motion] ?? 0;
      const baseChance = clamp(({ clean: 0.12, balanced: 0.25, industrial: 0.4 }[mode] ?? 0.25) + motionBonus, 0, 0.8);

      setShapers((current) =>
        current.map((slot, index) =>
          isLocked(`shaper-${slot.id}`)
            ? slot
            : rollShaper(slot, {
                type,
                quality: mode,
                motionId: motion,
                motionRate: motionProfile.rate,
                transientScale: transientProfile.decay,
                activeChance: baseChance * [1, 0.7, 0.5][index],
              })
        )
      );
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
      controllersRef.current = createControllerBus(audioContextRef.current);
      loadBitcrusherModule(audioContextRef.current).catch(() => {});
    }
    return audioContextRef.current;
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
    rebalanceHeldVoices();

    const now = audioContext.currentTime;
    const releaseTime = clamp(release, 0.045, 2.5);
    releaseVoiceAt(voice, now, releaseTime);

    setTimeout(() => {
      try {
        voice.sources.forEach((source) => source.disconnect());
        voice.lfos.forEach((lfo) => lfo.disconnect());
        voice.lfoGains.forEach((gain) => gain.disconnect());
        voice.nodes.forEach((node) => node.disconnect());
        // Unhook from the shared MIDI controller signals so they don't keep
        // the finished voice alive.
        voice.controllerLinks?.forEach(([controller, node]) => controller.disconnect(node));
      } catch {
        // Disconnect is best-effort cleanup for expired voices.
      }
      removeVoice(voice);
    }, (releaseTime + delayTime + reverbDecay + 1.3) * 1000);
  }

  useEffect(() => {
    masterBusRef.current?.setOtt(ottEnabled, ottDepth);
  }, [ottEnabled, ottDepth]);

  useEffect(() => {
    const mono = monoRef.current;
    if (mono.voice) releaseVoice(mono.voice);
    monoRef.current = { voice: null, held: [], lastFrequency: null, nextId: mono.nextId };
    // Only a mode change should reset the mono voice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceMode]);

  // Every setting the voice engine reads, gathered for buildVoice.
  const sound = {
    filterAttack,
    filterDecay,
    filterSustain,
    filterRelease,
    filterDrive,
    filterVowel,
    filter2Enabled,
    filter2Type,
    filter2Cutoff,
    filter2Resonance,
    filter2Routing,
    tempo: autoTempo,
    tempoEpoch,
    attack,
    bitcrushAmount,
    bitcrushBits,
    bitcrushEnabled,
    chorusDepthMs,
    chorusEnabled,
    chorusMix,
    chorusRate,
    decay,
    delayEnabled,
    delayFeedback,
    delayMix,
    delayTime,
    distortionType,
    drive,
    filterCutoff,
    filterEnvelopeAmount,
    filterResonance,
    filterType,
    lfoDepth,
    lfoRate,
    lfoTarget,
    noiseEnabled,
    noiseLevel,
    oscillators,
    reverbDecay,
    reverbEnabled,
    reverbMix,
    ringModEnabled,
    ringModMix,
    ringModRate,
    shapers,
    sustain,
    synthSpace,
    synthType,
    toneCutoff,
    toneResonance,
    modMatrix,
    lfo2Rate,
    lfo2Wave,
    modal,
  };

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

  // `soundOverride` plays settings that haven't reached state yet (striking
  // the 3D object moves the strike point and plays it in the same click).
  function triggerNote(baseFrequency, { glideFrom = null, velocity = 1, soundOverride = null } = {}) {
    const voiceSound = soundOverride ?? sound;
    const hasSource =
      voiceSound.oscillators.some((osc) => osc.enabled) || (voiceSound.noiseEnabled && voiceSound.noiseLevel > 0) || voiceSound.modal?.enabled;
    if (!hasSource) return null;

    const audioContext = getAudioContext();
    enforceVoiceLimit();

    const baseGain = voiceOutputGain * getCalibratedGain(levelCalibrationRef.current, baseFrequency);
    const heldAfterThisNote = activeVoicesRef.current.filter((item) => !item.released).length + 1;
    const voice = {
      ...buildVoice(audioContext, voiceSound, {
        baseFrequency,
        now: audioContext.currentTime,
        destination: masterBusRef.current.input,
        outputGain: baseGain * getPolyphonyScale(heldAfterThisNote),
        glideFrom,
        glideTime: glideFrom ? glideTime : 0,
        velocity,
        controllers: controllersRef.current?.nodes,
      }),
      baseGain,
      released: false,
    };

    activeVoicesRef.current.push(voice);
    noteStartRef.current = performance.now();
    if (voiceSound.modal?.enabled) modalHitRef.current = { time: performance.now(), velocity };
    rebalanceHeldVoices();

    return voice;
  }

  // Notes go through noteOn/noteOff so poly, mono and legato all work the same
  // for the keyboard and auto-play. Mono keeps one voice and glides from the
  // last note; legato also slides an already-sounding voice instead of
  // retriggering it. Held notes stack, so releasing one returns to the last.
  function noteOn(frequency, { velocity = 1, sound: soundOverride = null } = {}) {
    if (voiceMode === "poly") {
      const voice = triggerNote(frequency, { velocity, soundOverride });
      return voice ? { voice } : null;
    }

    const mono = monoRef.current;
    const handle = { id: ++mono.nextId, frequency };
    const sounding = mono.voice && !mono.voice.released ? mono.voice : null;

    if (sounding && voiceMode === "legato") {
      sounding.setPitch(frequency, audioContextRef.current.currentTime, glideTime);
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
      mono.lastFrequency = previous.frequency;
    } else if (!previous) {
      releaseVoice(mono.voice);
      mono.voice = null;
    }
  }

  // MIDI callbacks fire outside React renders, so they read the newest note
  // functions from this ref.
  useEffect(() => {
    midiLatestRef.current = { noteOn, noteOff };
  });

  function setMidiNoteActive(midi, active) {
    const name = midiToNoteName(midi);
    setActiveMidiNotes((current) => {
      if (Boolean(current[name]) === active) return current;
      const next = { ...current };
      if (active) next[name] = true;
      else delete next[name];
      return next;
    });
  }

  function releaseMidiNote(midi) {
    const state = midiRef.current;
    const handle = state.notes.get(midi);
    if (handle) midiLatestRef.current?.noteOff(handle);
    state.notes.delete(midi);
    state.sustained.delete(midi);
  }

  function setMidiSustain(down) {
    const state = midiRef.current;
    state.sustain = down;
    if (!down) [...state.sustained].forEach(releaseMidiNote);
  }

  function releaseAllMidiNotes() {
    [...midiRef.current.notes.keys()].forEach(releaseMidiNote);
    setActiveMidiNotes({});
  }

  async function toggleMidi() {
    const state = midiRef.current;
    if (state.connection) {
      state.connection.disconnect();
      state.connection = null;
      releaseAllMidiNotes();
      setMidiDevices([]);
      setMidiStatus("off");
      return;
    }

    // Connecting is a click, so this is also where the audio context may start.
    getAudioContext().resume?.();
    setMidiStatus("connecting");

    try {
      state.connection = await connectMidi({
        onNoteOn: (midi, velocity) => {
          releaseMidiNote(midi);
          const handle = midiLatestRef.current?.noteOn(midiToFrequency(midi), { velocity });
          if (handle) state.notes.set(midi, handle);
          setMidiNoteActive(midi, true);
        },
        onNoteOff: (midi) => {
          setMidiNoteActive(midi, false);
          if (!state.notes.has(midi)) return;
          if (state.sustain) state.sustained.add(midi);
          else releaseMidiNote(midi);
        },
        onControlChange: (controller, value) => {
          if (controller === 1) controllersRef.current?.set("modwheel", value);
          else if (controller === 64) setMidiSustain(value >= 0.5);
          else if (controller === 120 || controller === 123) releaseAllMidiNotes();
        },
        onPitchBend: (bend) => controllersRef.current?.set("pitchBend", bend * pitchBendRangeCents),
        onChannelPressure: (pressure) => controllersRef.current?.set("aftertouch", pressure),
        onDevicesChange: setMidiDevices,
      });
      setMidiStatus("on");
    } catch {
      state.connection = null;
      setMidiStatus("denied");
    }
  }

  useEffect(() => () => midiRef.current.connection?.disconnect(), []);

  const midiLabel = {
    unsupported: "No MIDI",
    off: "MIDI",
    connecting: "MIDI…",
    denied: "MIDI blocked",
    on: midiDevices.length === 0 ? "MIDI · no device" : `${midiDevices[0]}${midiDevices.length > 1 ? ` +${midiDevices.length - 1}` : ""}`,
  }[midiStatus];
  const midiTitle = {
    unsupported: "This browser has no Web MIDI. Chrome, Edge and Firefox support it.",
    off: "Play from a MIDI keyboard: notes, velocity, sustain, mod wheel, aftertouch and pitch bend",
    connecting: "Waiting for MIDI permission",
    denied: "MIDI access was blocked. Allow it in the browser's site settings, then try again.",
    on: midiDevices.length === 0 ? "Connected. Plug in a MIDI device and it will be picked up. Click to disconnect." : `Listening to ${midiDevices.join(", ")}. Click to disconnect.`,
  }[midiStatus];

  function updateModal(changes) {
    if (isLocked("group-object")) return;
    setModal((current) => ({ ...current, ...changes }));
  }

  // Clicking the 3D object moves the strike point there and plays the
  // keyboard's first note with it (turning the object on if it was off).
  // Only the object sounds: oscillators and noise are left out of this hit,
  // while the filter, envelope and effects still apply.
  function strikeObject(strikeU, strikeV) {
    const nextModal = isLocked("group-object") ? { ...modal, enabled: true } : { ...modal, enabled: true, strikeU, strikeV };
    setModal(nextModal);
    const objectOnly = {
      ...sound,
      modal: nextModal,
      oscillators: sound.oscillators.map((osc) => ({ ...osc, enabled: false })),
      noiseEnabled: false,
    };
    const handle = noteOn(keyboardNotes[0].frequency, { sound: objectOnly });
    if (handle) setTimeout(() => noteOff(handle), 240);
  }

  function startKeyboardNote(noteIndex) {
    const note = keyboardNotes[noteIndex];
    if (!note || keyboardVoicesRef.current[note.name]) return;

    const handle = noteOn(note.frequency);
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
    return (
      target instanceof HTMLElement &&
      (["INPUT", "TEXTAREA", "SELECT", "OPTION"].includes(target.tagName) || target.isContentEditable)
    );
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
    };
  });

  // Auto-play: timers fire long after the render that scheduled them, so they
  // read the newest note/patch functions and settings from this ref.
  useEffect(() => {
    autoPlayLatestRef.current = { noteOn, noteOff, randomizeParameters, keyboardRoot, keyboardOctave, keyboardScale, autoTempo, autoSwapBars, voiceMode };
  });

  function scheduleAutoPlay(callback, delayMs) {
    const state = autoPlayRef.current;
    const id = setTimeout(() => {
      state.timers.delete(id);
      if (state.running) callback();
    }, delayMs);
    state.timers.add(id);
  }

  function clearAutoPlay() {
    const state = autoPlayRef.current;
    state.running = false;
    state.timers.forEach(clearTimeout);
    state.timers.clear();
    state.voices.forEach((handle) => autoPlayLatestRef.current?.noteOff(handle));
    state.voices.clear();
  }

  // Plays one 4-bar phrase, swaps the sound on the chosen bar boundaries, and
  // queues the next phrase.
  function playAutoPhrase(mode) {
    const state = autoPlayRef.current;
    const latest = autoPlayLatestRef.current;
    const rootMidi = noteNameToMidi(`${latest.keyboardRoot}${latest.keyboardOctave}`);
    const notes = mode === "melody" ? generateMelodyPhrase({ rootMidi, scaleId: latest.keyboardScale }) : generateRepeatPhrase({ rootMidi });
    const beatMs = 60000 / latest.autoTempo;

    notes.forEach((note) => {
      scheduleAutoPlay(() => {
        const handle = autoPlayLatestRef.current.noteOn(midiToFrequency(note.midi));
        if (!handle) return;
        state.voices.add(handle);
        setAutoNote(midiToNoteName(note.midi));
        const gate = autoPlayLatestRef.current.voiceMode === "legato" ? 1.04 : 0.85;
        scheduleAutoPlay(() => {
          autoPlayLatestRef.current.noteOff(handle);
          state.voices.delete(handle);
        }, note.length * beatMs * gate);
      }, note.start * beatMs);
    });

    // New sound a moment before each chosen bar line, so it has rendered by
    // the time the next note plays.
    for (let bar = 1; bar <= 4; bar++) {
      const barNumber = state.bars + bar;
      if (latest.autoSwapBars && barNumber % latest.autoSwapBars === 0) {
        scheduleAutoPlay(() => autoPlayLatestRef.current.randomizeParameters(), Math.max(0, bar * 4 * beatMs - 80));
      }
    }

    scheduleAutoPlay(() => {
      state.bars += 4;
      playAutoPhrase(mode);
    }, 16 * beatMs);
  }

  function toggleAutoPlay(mode) {
    const wasPlaying = autoPlayMode === mode;
    clearAutoPlay();
    setAutoNote(null);

    if (wasPlaying) {
      setAutoPlayMode(null);
      return;
    }

    autoPlayRef.current.running = true;
    autoPlayRef.current.bars = 0;
    setTempoEpoch(getAudioContext().currentTime);
    setAutoPlayMode(mode);
    playAutoPhrase(mode);
  }

  useEffect(() => clearAutoPlay, []);

  // Start audio (and load the worklet processors) on the first click or key
  // press anywhere, so the first note played doesn't wait on them.
  const getAudioContextRef = useRef(null);
  useEffect(() => {
    getAudioContextRef.current = getAudioContext;
  });
  useEffect(() => {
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
  }, [keyboardRoot, keyboardOctave]);

  function renderSampleOffline(baseFrequency, durationSeconds = 2.5, { measure = false } = {}) {
    return renderSound(sound, { baseFrequency, durationSeconds, measure, master: { ottEnabled, ottDepth } });
  }

  function measureLevelCalibration() {
    return measureSoundCalibration(sound);
  }

  function getExportNotes() {
    // Full 88-key piano range (A0-C8, MIDI 21-108): one rendered sample per
    // key so Sampler never has to pitch-shift between zones.
    const notes = [];
    for (let midi = 21; midi <= 108; midi++) {
      notes.push({ name: midiToNoteName(midi), frequency: midiToFrequency(midi) });
    }
    return notes;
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
      name: patchName,
      createdWith: "Fourier Foundry",
      randomizer: {
        quality: randomizeMode,
        type: synthType,
        character: synthCharacter,
        motion: synthMotion,
        space: synthSpace,
        transient: synthTransient,
        density: synthDensity,
        register: synthRegister,
      },
      oscillators,
      shapers,
      envelope: { attack, decay, sustain, release },
      filter: {
        type: filterType,
        cutoff: filterCutoff,
        resonance: filterResonance,
        envelopeAmount: filterEnvelopeAmount,
        envelope: { attack: filterAttack, decay: filterDecay, sustain: filterSustain, release: filterRelease },
        drive: filterDrive,
        vowel: filterVowel,
        filter2: { enabled: filter2Enabled, type: filter2Type, cutoff: filter2Cutoff, resonance: filter2Resonance, routing: filter2Routing },
      },
      voice: { mode: voiceMode, glide: glideTime },
      lfo: {
        target: lfoTarget,
        rate: lfoRate,
        depth: lfoDepth,
      },
      modulation: {
        matrix: modMatrix,
        lfo2: { rate: lfo2Rate, wave: lfo2Wave },
      },
      object: modal,
      modifiers: {
        noiseLevel,
        drive,
        distortionType,
        bitcrushBits,
        bitcrushAmount,
        ringModRate,
        ringModMix,
        toneCutoff,
        toneResonance,
        chorusMix,
        chorusRate,
        chorusDepthMs,
        delayTime,
        delayFeedback,
        delayMix,
        reverbDecay,
        reverbMix,
        ott: { enabled: ottEnabled, depth: ottDepth },
        enabled: {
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

  const legacyOptionIds = {
    quality: { chaos: "industrial" },
    space: { cavern: "wide" },
    transient: { pluck: "pick" },
    register: { sub: "low", wide: "spread" },
  };

  function getValidOption(options, value, fallback) {
    return options.some((option) => option.id === value) ? value : fallback;
  }

  function applyImportedPatch(patch) {
    if (!patch || typeof patch !== "object") return;
    checkpoint();

    const randomizer = patch.randomizer || {};
    const envelope = patch.envelope || {};
    const importedFilter = patch.filter || {};
    const importedLfo = patch.lfo || {};
    const modifiers = patch.modifiers || {};
    const enabled = modifiers.enabled || {};

    setPatchName(typeof patch.name === "string" && patch.name.trim() ? patch.name : "Imported Patch");

    if (Array.isArray(patch.oscillators)) {
      setOscillators((current) =>
        current.map((fallbackOsc, index) => {
          const imported = patch.oscillators[index] || {};

          return {
            ...fallbackOsc,
            enabled: Boolean(imported.enabled ?? fallbackOsc.enabled),
            type: waveTypes.includes(imported.type) ? imported.type : fallbackOsc.type,
            octave: clamp(Number(imported.octave ?? fallbackOsc.octave), -2, 2),
            detune: clamp(Number(imported.detune ?? fallbackOsc.detune), -50, 50),
            gain: clamp(Number(imported.gain ?? fallbackOsc.gain), 0, 0.8),
            phase: clamp(Number(imported.phase ?? fallbackOsc.phase), 0, 360),
            wave: sanitizeShape(imported.wave, fallbackOsc.wave),
            unison: clamp(Math.round(Number(imported.unison ?? oscillatorDefaults.unison)), 1, 7),
            unisonSpread: clamp(Number(imported.unisonSpread ?? oscillatorDefaults.unisonSpread), 0, 100),
            mod: ["none", "fm", "sync"].includes(imported.mod) ? imported.mod : "none",
            modAmount: clamp(Number(imported.modAmount ?? oscillatorDefaults.modAmount), 0, 16),
            modRatio: fmRatios.includes(Number(imported.modRatio)) ? Number(imported.modRatio) : 1,
            morph: clamp(Number(imported.morph ?? 0), 0, 1),
            morphType: waveTypes.includes(imported.morphType) ? imported.morphType : oscillatorDefaults.morphType,
            morphWave: sanitizeShape(imported.morphWave, undefined),
          };
        })
      );
    }

    setShapers(sanitizeShapers(patch.shapers, createDefaultShapers()));

    setRandomizeMode(getValidOption(randomizeModes, legacyOptionIds.quality[randomizer.quality] ?? randomizer.quality, "balanced"));
    setSynthType(getValidOption(synthTypeOptions, randomizer.type, "lead"));
    setSynthCharacter(getValidOption(characterOptions, randomizer.character, "neutral"));
    setSynthMotion(getValidOption(motionOptions, randomizer.motion, "subtle"));
    setSynthSpace(getValidOption(spaceOptions, legacyOptionIds.space[randomizer.space] ?? randomizer.space, "room"));
    setSynthTransient(getValidOption(transientOptions, legacyOptionIds.transient[randomizer.transient] ?? randomizer.transient, "punch"));
    setSynthDensity(getValidOption(densityOptions, randomizer.density, "layered"));
    setSynthRegister(getValidOption(registerOptions, legacyOptionIds.register[randomizer.register] ?? randomizer.register, "mid"));

    setAttack(clamp(Number(envelope.attack ?? attack), 0.001, 1));
    setDecay(clamp(Number(envelope.decay ?? decay), 0.001, 1));
    setSustain(clamp(Number(envelope.sustain ?? sustain), 0, 1));
    setRelease(clamp(Number(envelope.release ?? release), 0.01, 2));

    setFilterType(filterTypes.includes(importedFilter.type) ? importedFilter.type : "lowpass");
    setFilterCutoff(clamp(Number(importedFilter.cutoff ?? filterCutoff), 80, 12000));
    setFilterResonance(clamp(Number(importedFilter.resonance ?? filterResonance), 0.1, 18));
    setFilterEnvelopeAmount(clamp(Number(importedFilter.envelopeAmount ?? filterEnvelopeAmount), -5000, 8000));
    // Patches from before the separate filter envelope used the amp envelope's timing.
    const filterEnvelope = importedFilter.envelope || envelope;
    setFilterAttack(clamp(Number(filterEnvelope.attack ?? 0.005), 0.001, 2));
    setFilterDecay(clamp(Number(filterEnvelope.decay ?? 0.25), 0.001, 2));
    setFilterSustain(clamp(Number(filterEnvelope.sustain ?? 0.4), 0, 1));
    setFilterRelease(clamp(Number(filterEnvelope.release ?? 0.3), 0.01, 3));
    setFilterDrive(clamp(Number(importedFilter.drive ?? 0), 0, 1));
    setFilterVowel(clamp(Number(importedFilter.vowel ?? 0), 0, 4));
    const importedFilter2 = importedFilter.filter2 || {};
    setFilter2Enabled(Boolean(importedFilter2.enabled));
    setFilter2Type(filter2Types.includes(importedFilter2.type) ? importedFilter2.type : "highpass");
    setFilter2Cutoff(clamp(Number(importedFilter2.cutoff ?? 180), 20, 16000));
    setFilter2Resonance(clamp(Number(importedFilter2.resonance ?? 0.7), 0.1, 18));
    setFilter2Routing(importedFilter2.routing === "parallel" ? "parallel" : "serial");

    const importedVoice = patch.voice || {};
    setVoiceMode(voiceModes.includes(importedVoice.mode) ? importedVoice.mode : "poly");
    setGlideTime(clamp(Number(importedVoice.glide ?? 0.08), 0, 1));
    setOttEnabled(Boolean(modifiers.ott?.enabled));
    setOttDepth(clamp(Number(modifiers.ott?.depth ?? 0.5), 0, 1));

    setLfoTarget(lfoTargets.includes(importedLfo.target) ? importedLfo.target : "off");
    setLfoRate(clamp(Number(importedLfo.rate ?? lfoRate), 0.05, 12));
    setLfoDepth(clamp(Number(importedLfo.depth ?? lfoDepth), 0, 4000));

    const modulation = patch.modulation || {};
    setModMatrix(sanitizeModMatrix(modulation.matrix));
    setLfo2Rate(clamp(Number(modulation.lfo2?.rate ?? 2), 0.05, 20));
    setLfo2Wave(lfo2Waves.includes(modulation.lfo2?.wave) ? modulation.lfo2.wave : "triangle");
    setModal(sanitizeModal(patch.object));

    setNoiseLevel(clamp(Number(modifiers.noiseLevel ?? noiseLevel), 0, 0.3));
    setDrive(clamp(Number(modifiers.drive ?? drive), 0, 1));
    setDistortionType(distortionTypes.includes(modifiers.distortionType) ? modifiers.distortionType : "softClip");
    setBitcrushBits(clamp(Number(modifiers.bitcrushBits ?? bitcrushBits), 2, 16));
    setBitcrushAmount(clamp(Number(modifiers.bitcrushAmount ?? bitcrushAmount), 0, 1));
    setRingModRate(clamp(Number(modifiers.ringModRate ?? ringModRate), 1, 600));
    setRingModMix(clamp(Number(modifiers.ringModMix ?? ringModMix), 0, 1));
    setToneCutoff(clamp(Number(modifiers.toneCutoff ?? toneCutoff), 400, 16000));
    setToneResonance(clamp(Number(modifiers.toneResonance ?? toneResonance), 0.1, 8));
    setChorusMix(clamp(Number(modifiers.chorusMix ?? chorusMix), 0, 1));
    setChorusRate(clamp(Number(modifiers.chorusRate ?? chorusRate), 0.05, 8));
    setChorusDepthMs(clamp(Number(modifiers.chorusDepthMs ?? chorusDepthMs), 0, 18));
    setDelayTime(clamp(Number(modifiers.delayTime ?? delayTime), 0.04, 1.2));
    setDelayFeedback(clamp(Number(modifiers.delayFeedback ?? delayFeedback), 0, 0.85));
    setDelayMix(clamp(Number(modifiers.delayMix ?? delayMix), 0, 0.75));
    setReverbDecay(clamp(Number(modifiers.reverbDecay ?? reverbDecay), 0.2, 6));
    setReverbMix(clamp(Number(modifiers.reverbMix ?? reverbMix), 0, 0.75));

    setNoiseEnabled(Boolean(enabled.noise ?? noiseEnabled));
    setChorusEnabled(Boolean(enabled.chorus ?? chorusEnabled));
    setDelayEnabled(Boolean(enabled.delay ?? delayEnabled));
    setBitcrushEnabled(Boolean(enabled.bitcrush ?? bitcrushEnabled));
    setRingModEnabled(Boolean(enabled.ringMod ?? ringModEnabled));
    setReverbEnabled(Boolean(enabled.reverb ?? reverbEnabled));
  }

  function downloadPatchJson() {
    const safeName = sanitizeFileName(patchName);
    const blob = new Blob([JSON.stringify(getPatchJson(), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `${safeName}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleImportPatchFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      let patchText = "";

      if (file.name.toLowerCase().endsWith(".zip")) {
        const zip = await JSZip.loadAsync(await file.arrayBuffer());
        const patchFile = Object.values(zip.files).find(
          (entry) => !entry.dir && entry.name.toLowerCase().endsWith("_patch.json")
        );
        patchText = patchFile ? await patchFile.async("string") : "";
      } else {
        patchText = await file.text();
      }

      if (!patchText) return;
      applyImportedPatch(JSON.parse(patchText));
      setSelectedPresetId("");
    } finally {
      event.target.value = "";
    }
  }

  function handlePresetSelect(presetId) {
    setSelectedPresetId(presetId);
    if (!presetId) return;

    const preset = builtInPresets.find((item) => item.id === presetId);
    if (!preset) return;
    const presetName = typeof preset.patch.name === "string" ? preset.patch.name.trim() : "";

    applyImportedPatch({
      ...JSON.parse(JSON.stringify(preset.patch)),
      name: presetName || preset.label,
    });
  }

  function getSamplerMapping(notes, safeName) {
    const sfzRegions = notes
      .map((note) => {
        const midi = noteNameToMidi(note.name);
        return `<region> sample=${safeName}_samples/${safeName}_${note.name}.wav key=${midi} pitch_keycenter=${midi} lokey=${midi} hikey=${midi}`;
      })
      .join("\n");

    const csvRows = [
      "file,note,midi,frequency",
      ...notes.map((note) => `${safeName}_samples/${safeName}_${note.name}.wav,${note.name},${noteNameToMidi(note.name)},${note.frequency.toFixed(3)}`),
    ].join("\n");

    return {
      sfz: [`// ${patchName}`, "// Import this mapping in samplers that support SFZ, or use the WAV folder in Logic Sampler.", sfzRegions].join("\n"),
      csv: csvRows,
    };
  }

  async function exportLogicSamplerPack() {
    if (isExporting) return;

    setIsExporting(true);

    try {
      const safeName = sanitizeFileName(patchName);
      const zip = new JSZip();
      const samplesFolder = zip.folder(`${safeName}_samples`);
      const notes = getExportNotes();
      const samplerMapping = getSamplerMapping(notes, safeName);

      for (const note of notes) {
        const rendered = await renderSampleOffline(note.frequency);
        const wavBlob = audioBufferToWav(rendered, noteNameToMidi(note.name));
        samplesFolder.file(`${safeName}_${note.name}.wav`, wavBlob);
      }

      zip.file(`${safeName}_patch.json`, JSON.stringify(getPatchJson(), null, 2));
      zip.file(`${safeName}.sfz`, samplerMapping.sfz);
      zip.file(`${safeName}_sample_map.csv`, samplerMapping.csv);

      zip.file(
        "README_IMPORT_INTO_LOGIC.txt",
        [
          `${patchName}`,
          "",
          "Every one of the 88 piano keys (A0-C8) has its own true-pitched WAV --",
          "no pitch-shifting between zones. Each file also has its root key",
          "embedded (the \"smpl\" chunk's MIDI unity note) so Sampler auto-maps",
          "every sample to the right key with no manual work.",
          "",
          "Fastest Logic Pro import (do NOT drag onto the Tracks/Arrange area --",
          "that just imports separate audio regions, not an instrument):",
          "1. Unzip this file.",
          "2. Create a new Software Instrument track in Logic.",
          "3. Click that track's instrument slot and choose Sampler.",
          "4. In the Sampler window, open the Zone tab (the mapping/keyboard view).",
          `5. In Finder, select every WAV in ${safeName}_samples/ and drag them`,
          "   into that Zone/Mapping pane.",
          "6. Sampler reads each file's embedded root key and places it on the",
          "   matching key automatically.",
          "",
          "Once mapped, this plays like any instrument -- including from a",
          "Pattern region (Step Sequencer) on the same track.",
          "",
          "If a Logic version ever ignores the metadata, use",
          `${safeName}_sample_map.csv as a manual reference.`,
          "",
          "Included files:",
          `- ${safeName}_samples/: 88 WAV samples (one per key) with embedded root-key metadata`,
          `- ${safeName}_patch.json: reloadable Fourier Foundry synth patch`,
          `- ${safeName}.sfz: sampler mapping for SFZ-compatible tools (not Logic)`,
          `- ${safeName}_sample_map.csv: note/frequency/root-key map`,
          "",
          "To edit this synth again, import the JSON patch back into Fourier Foundry.",
          "This is a sampled version of your Fourier Foundry patch.",
        ].join("\n")
      );

      const zipBlob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(zipBlob);

      const link = document.createElement("a");
      link.href = url;
      link.download = `${safeName}_Logic_Sampler_Pack.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();

      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  }

  const allCategoryLocksActive = randomizeAxisLocks.every((axis) => isLocked(axis.key));
  const randomizeModeMeta =
    randomizeModes.find((mode) => mode.id === randomizeMode) || randomizeModes[0];
  const synthTypeMeta =
    synthTypeOptions.find((option) => option.id === synthType) || synthTypeOptions[0];
  const synthCharacterMeta =
    characterOptions.find((option) => option.id === synthCharacter) || characterOptions[0];
  const synthMotionMeta =
    motionOptions.find((option) => option.id === synthMotion) || motionOptions[0];
  const synthSpaceMeta =
    spaceOptions.find((option) => option.id === synthSpace) || spaceOptions[0];
  const synthTransientMeta =
    transientOptions.find((option) => option.id === synthTransient) || transientOptions[0];
  const synthDensityMeta =
    densityOptions.find((option) => option.id === synthDensity) || densityOptions[2];
  const synthRegisterMeta =
    registerOptions.find((option) => option.id === synthRegister) || registerOptions[2];
  const macroFields = [
    { axis: "quality", label: "Quality", value: randomizeMode, setValue: setRandomizeMode, options: randomizeModes, meta: randomizeModeMeta },
    { axis: "type", label: "Type", value: synthType, setValue: setSynthType, options: synthTypeOptions, meta: synthTypeMeta },
    { axis: "character", label: "Character", value: synthCharacter, setValue: setSynthCharacter, options: characterOptions, meta: synthCharacterMeta },
    { axis: "motion", label: "Motion", value: synthMotion, setValue: setSynthMotion, options: motionOptions, meta: synthMotionMeta },
    { axis: "space", label: "Space", value: synthSpace, setValue: setSynthSpace, options: spaceOptions, meta: synthSpaceMeta },
    { axis: "transient", label: "Transient", value: synthTransient, setValue: setSynthTransient, options: transientOptions, meta: synthTransientMeta },
    { axis: "density", label: "Density", value: synthDensity, setValue: setSynthDensity, options: densityOptions, meta: synthDensityMeta },
    { axis: "register", label: "Register", value: synthRegister, setValue: setSynthRegister, options: registerOptions, meta: synthRegisterMeta },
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
    delayTime,
    delayFeedback,
    delayMix,
    reverbEnabled,
    reverbDecay,
    reverbMix,
  };
  const allEffectsFrozen = effectLockKeys.every((key) => isLocked(key));
  const activeEffectNames = [
    [ottEnabled, "OTT"],
    [noiseEnabled, "Noise"],
    [bitcrushEnabled, "Crush"],
    [ringModEnabled, "Ring"],
    [chorusEnabled, "Chorus"],
    [delayEnabled, "Delay"],
    [reverbEnabled, "Reverb"],
  ]
    .filter(([enabled]) => enabled)
    .map(([, name]) => name);

  return (
    <main className="app" ref={appRef}>
      <header className="topbar">
        <div className="topbar-row">
          <div className="brand-inline">
            <Waves size={18} />
            <h1>Fourier Foundry</h1>
          </div>

          <button className="randomize-button" onClick={randomizeParameters}>
            <Shuffle size={15} />
            Randomize
          </button>

          <button
            className="patch-button"
            onClick={() => {
              setSelectedPresetId("");
              applyImportedPatch(initPatch);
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

          {builtInPresets.length > 0 && (
            <label className="preset-label">
              Preset
              <select value={selectedPresetId} onChange={(e) => handlePresetSelect(e.target.value)}>
                <option value="">None</option>
                {builtInPresets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </label>
          )}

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

          <a className="patch-button song-link" href="./song.html" title="Build a song blind from generated parts">
            <Music size={14} />
            Song mode
          </a>

          <span className="topbar-spacer" />

          <div className="patch-actions">
            <input
              className="patch-name-input"
              value={patchName}
              onChange={(e) => setPatchName(e.target.value)}
              placeholder="Synth name"
              aria-label="Patch name"
            />
            <button className="patch-button" onClick={downloadPatchJson} title="Save patch as JSON">
              <Download size={14} />
              Save
            </button>
            <button className="patch-button" onClick={() => importInputRef.current?.click()} title="Import a patch JSON or zip">
              <Upload size={14} />
              Import
            </button>
            <button className="export-button" onClick={exportLogicSamplerPack} disabled={isExporting}>
              <Download size={14} />
              {isExporting ? "Exporting..." : "Export"}
            </button>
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
                    <select value={value} onChange={(e) => setValue(e.target.value)} title={meta.note}>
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
            <button className="patch-button" onClick={() => setAllCategoryLocks(!allCategoryLocksActive)}>
              {allCategoryLocksActive ? <Lock size={14} /> : <Unlock size={14} />}
              {allCategoryLocksActive ? "Unlock all" : "Lock all"}
            </button>
          </div>
        )}
      </header>

      <div className="workspace">
        <div className="workspace-column">
          <Section
            title="Oscillators"
            icon={<Layers size={15} />}
            preview={<WavePreview values={oscillatorMixSamples(oscillators)} />}
            summary={`${oscillators.filter((osc) => osc.enabled).length} of ${oscillators.length} on`}
            open={isSectionOpen("oscillators")}
            onToggle={() => toggleSection("oscillators")}
            className={isLocked("group-oscillators") ? "frozen" : ""}
            actions={<GroupLockButton locked={isLocked("group-oscillators")} label="Oscillators" onToggle={() => toggleLock("group-oscillators")} />}
          >
            {oscillators.map((osc) => {
              const sectionId = `osc-${osc.id}`;
              const isOpen = isSectionOpen(sectionId);
              const oscLocked = isLocked(`osc-${osc.id}`) || isLocked("group-oscillators");

              return (
                <Section
                  key={osc.id}
                  level={2}
                  title={`Osc ${osc.id}`}
                  preview={<WavePreview values={morphedWaveSamples(osc, waveValueAt)} />}
                  summary={`${osc.type}${(osc.morph ?? 0) > 0 ? `→${osc.morphType}` : ""} · ${osc.octave > 0 ? "+" : ""}${osc.octave} oct · ${osc.detune > 0 ? "+" : ""}${osc.detune}¢ · ${osc.gain.toFixed(2)}${(osc.unison ?? 1) > 1 ? ` · ×${osc.unison}` : ""}${osc.mod === "fm" ? " · FM" : osc.mod === "sync" ? " · sync" : ""}`}
                  open={isOpen}
                  onToggle={() => toggleSection(sectionId)}
                  className={`${osc.enabled ? "" : "disabled"} ${isLocked(`osc-${osc.id}`) ? "frozen" : ""}`}
                  actions={
                    <>
                      <GroupLockButton locked={isLocked(`osc-${osc.id}`)} label={`Osc ${osc.id}`} onToggle={() => toggleLock(`osc-${osc.id}`)} />
                      <button className={osc.enabled ? "toggle active" : "toggle"} onClick={() => updateOscillator(osc.id, "enabled", !osc.enabled)} disabled={oscLocked}>
                        {osc.enabled ? "On" : "Off"}
                      </button>
                    </>
                  }
                >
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
                  ) : (
                    <WavePreview className="wave-preview large" width={320} height={80} values={morphedWaveSamples(osc, waveValueAt, 160)} />
                  )}

                  <div className="param-grid">
                    <NumberControl label="Octave" value={osc.octave} min={-2} max={2} step={1} decimals={0} locked={isLocked(`osc-${osc.id}-octave`) || oscLocked} onToggleLock={() => toggleLock(`osc-${osc.id}-octave`)} onChange={(value) => updateOscillator(osc.id, "octave", value)} />
                    <NumberControl label="Detune" value={osc.detune} min={-50} max={50} step={1} unit="c" decimals={0} locked={isLocked(`osc-${osc.id}-detune`) || oscLocked} onToggleLock={() => toggleLock(`osc-${osc.id}-detune`)} onChange={(value) => updateOscillator(osc.id, "detune", value)} />
                    <NumberControl label="Gain" value={osc.gain} min={0} max={0.8} step={0.01} decimals={2} locked={isLocked(`osc-${osc.id}-gain`) || oscLocked} onToggleLock={() => toggleLock(`osc-${osc.id}-gain`)} onChange={(value) => updateOscillator(osc.id, "gain", value)} />
                    <NumberControl label="Phase" value={osc.phase} min={0} max={360} step={1} unit="°" decimals={0} locked={isLocked(`osc-${osc.id}-phase`) || oscLocked} onToggleLock={() => toggleLock(`osc-${osc.id}-phase`)} onChange={(value) => updateOscillator(osc.id, "phase", value)} />
                  </div>

                  <div className="osc-subhead">Morph to</div>
                  <div className="wave-buttons compact five">
                    {waveTypes.map((type) => (
                      <button key={type} className={osc.morphType === type ? "active" : ""} onClick={() => selectMorphWave(osc.id, type)} disabled={oscLocked}>
                        {type}
                      </button>
                    ))}
                  </div>
                  {osc.morphType === "draw" && (
                    <ShapeEditor
                      shape={osc.morphWave || createDefaultWave()}
                      bipolar
                      disabled={oscLocked}
                      presets={["sine", "triangle", "rampDown", "square", "random"]}
                      onChange={(wave) => updateOscillator(osc.id, "morphWave", wave)}
                    />
                  )}
                  <SliderControl label="Morph" value={osc.morph ?? 0} min={0} max={1} step={0.01} decimals={2} disabled={oscLocked} onChange={(value) => updateOscillator(osc.id, "morph", value)} />

                  <div className="osc-subhead">Unison</div>
                  <div className="param-grid">
                    <SliderControl label="Voices" value={osc.unison ?? 1} min={1} max={7} step={1} decimals={0} disabled={oscLocked} onChange={(value) => updateOscillator(osc.id, "unison", value)} />
                    <SliderControl label="Spread" value={osc.unisonSpread ?? 20} min={0} max={100} step={1} unit="c" decimals={0} disabled={oscLocked || (osc.unison ?? 1) < 2} onChange={(value) => updateOscillator(osc.id, "unisonSpread", value)} />
                  </div>

                  <div className="osc-subhead">Modulation</div>
                  <div className="segmented">
                    {[["none", "None"], ["fm", "FM"], ["sync", "Hard sync"]].map(([mod, label]) => (
                      <button key={mod} type="button" className={(osc.mod ?? "none") === mod ? "active" : ""} onClick={() => updateOscillator(osc.id, "mod", mod)} disabled={oscLocked}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {osc.mod === "fm" && (
                    <div className="param-grid">
                      <SliderControl label="FM index" value={osc.modAmount ?? 2} min={0} max={10} step={0.05} decimals={2} disabled={oscLocked} onChange={(value) => updateOscillator(osc.id, "modAmount", value)} />
                      <label className="select-label stacked">
                        Ratio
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
                    <SliderControl label="Sync ratio" value={Math.max(1, osc.modAmount ?? 2)} min={1} max={8} step={0.01} decimals={2} disabled={oscLocked} onChange={(value) => updateOscillator(osc.id, "modAmount", value)} />
                  )}
                </Section>
              );
            })}
          </Section>
        </div>

        <div className="workspace-column">
          <div className="visual-panel">
            <Oscilloscope analyserRef={outputAnalyserRef} />
          </div>

          <Section
            title="Object"
            icon={<Box size={15} />}
            summary={
              modal.enabled
                ? `${modalMaterials.find((item) => item.id === modal.material)?.label} ${modalShapes.find((item) => item.id === modal.shape)?.label.toLowerCase()} · ${modal.hardness > 0.66 ? "hard" : modal.hardness < 0.33 ? "soft" : "medium"} mallet`
                : "off · click the object to strike it"
            }
            open={isSectionOpen("object")}
            onToggle={() => toggleSection("object")}
            className={`${isLocked("group-object") ? "frozen" : ""} ${modal.enabled ? "" : "disabled"}`}
            actions={
              <>
                <GroupLockButton locked={isLocked("group-object")} label="Object" onToggle={() => toggleLock("group-object")} />
                <button className={modal.enabled ? "toggle active" : "toggle"} onClick={() => updateModal({ enabled: !modal.enabled })} disabled={isLocked("group-object")}>
                  {modal.enabled ? "On" : "Off"}
                </button>
              </>
            }
          >
            <Suspense fallback={<div className="object-viewer is-loading">Loading 3D view…</div>}>
              <ObjectViewer modal={modal} getHit={() => modalHitRef.current} onStrike={strikeObject} />
            </Suspense>
            <p className="section-note">Click the object to strike it there. Dark areas are nodes: modes that don't move at the strike point stay silent.</p>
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
              <SliderControl label="Hardness" value={modal.hardness} min={0} max={1} step={0.01} decimals={2} disabled={isLocked("group-object")} onChange={(hardness) => updateModal({ hardness })} />
              <SliderControl label="Decay" value={modal.decay} min={0.1} max={4} unit="×" decimals={2} log disabled={isLocked("group-object")} onChange={(decay) => updateModal({ decay })} />
              <SliderControl label="Stretch" value={modal.stretch} min={-0.5} max={0.5} step={0.01} decimals={2} disabled={isLocked("group-object")} onChange={(stretch) => updateModal({ stretch })} />
              <SliderControl label="Level" value={modal.level} min={0} max={1} step={0.01} decimals={2} disabled={isLocked("group-object")} onChange={(level) => updateModal({ level })} />
              <SliderControl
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

          <Section
            title="Shapers"
            icon={<Activity size={15} />}
            preview={<WavePreview values={shapersSamples(shapers)} />}
            summary={`${shapers.filter((shaper) => shaper.enabled).length} active`}
            open={isSectionOpen("shapers")}
            onToggle={() => toggleSection("shapers")}
            className={isLocked("group-shapers") ? "frozen" : ""}
            actions={<GroupLockButton locked={isLocked("group-shapers")} label="Shapers" onToggle={() => toggleLock("group-shapers")} />}
          >
            {shapers.map((shaper) => {
              const target = shaperTargets[shaper.target];
              const sectionId = `shaper-${shaper.id}`;

              return (
                <Section
                  key={shaper.id}
                  level={2}
                  title={`Shape ${shaper.id}`}
                  preview={<WavePreview values={sampleShape(shaper.shape, 48, { inclusive: true })} />}
                  summary={`${target.label} · ${shaper.sync ? `${shaperDivisions[shaper.division]?.label}${shaper.mode === "once" ? " once" : ""}` : shaper.mode === "loop" ? `${shaper.rate} Hz` : `${shaper.length} s once`} · ${target.bipolar ? "±" : ""}${shaper.depth} ${target.unit}`}
                  open={isSectionOpen(sectionId)}
                  onToggle={() => toggleSection(sectionId)}
                  className={`shaper ${shaper.enabled ? "" : "disabled"} ${isLocked(`shaper-${shaper.id}`) ? "frozen" : ""}`}
                  actions={
                    <>
                      <GroupLockButton locked={isLocked(`shaper-${shaper.id}`)} label={`Shape ${shaper.id}`} onToggle={() => toggleLock(`shaper-${shaper.id}`)} />
                      <button className={shaper.enabled ? "toggle active" : "toggle"} onClick={() => updateShaper(shaper.id, { enabled: !shaper.enabled })}>
                        {shaper.enabled ? "On" : "Off"}
                      </button>
                    </>
                  }
                >
                  <div className="segmented">
                    {Object.entries(shaperTargets).map(([key, option]) => (
                      <button key={key} type="button" className={shaper.target === key ? "active" : ""} onClick={() => updateShaper(shaper.id, { target: key, depth: Math.min(shaper.depth, option.maxDepth) })}>
                        {option.label}
                      </button>
                    ))}
                  </div>

                  <ShapeEditor
                    shape={shaper.shape}
                    bipolar={target.bipolar}
                    getPlayhead={shaper.enabled ? shaperPlayheads[shaper.id] : undefined}
                    onChange={(shape) => updateShaper(shaper.id, { shape })}
                  />

                  <div className="segmented">
                    {[["loop", "Loop"], ["once", "Once per note"]].map(([mode, label]) => (
                      <button key={mode} type="button" className={shaper.mode === mode ? "active" : ""} onClick={() => updateShaper(shaper.id, { mode })}>
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="segmented">
                    {[[false, "Free (Hz / s)"], [true, "Sync to BPM"]].map(([sync, label]) => (
                      <button key={label} type="button" className={Boolean(shaper.sync) === sync ? "active" : ""} onClick={() => updateShaper(shaper.id, { sync })}>
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="param-grid">
                    {shaper.sync ? (
                      <label className="select-label stacked">
                        {shaper.mode === "loop" ? "Every" : "Length"}
                        <select value={shaper.division} onChange={(e) => updateShaper(shaper.id, { division: e.target.value })}>
                          {Object.entries(shaperDivisions).map(([id, division]) => (
                            <option key={id} value={id}>
                              {division.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : shaper.mode === "loop" ? (
                      <SliderControl label="Rate" value={shaper.rate} min={0.1} max={80} unit="Hz" decimals={2} log onChange={(rate) => updateShaper(shaper.id, { rate })} />
                    ) : (
                      <SliderControl label="Length" value={shaper.length} min={0.02} max={4} unit="s" decimals={3} log onChange={(length) => updateShaper(shaper.id, { length })} />
                    )}
                    <SliderControl
                      label={target.bipolar ? "Depth ±" : "Depth"}
                      value={shaper.depth}
                      min={0}
                      max={target.maxDepth}
                      step={target.step}
                      unit={target.unit}
                      decimals={target.step < 1 ? 1 : 0}
                      onChange={(depth) => updateShaper(shaper.id, { depth })}
                    />
                  </div>
                </Section>
              );
            })}
          </Section>
        </div>

        <div className="workspace-column">
          <Section
            title="Voice"
            icon={<Music size={15} />}
            preview={<WavePreview values={glideSamples(voiceMode, glideTime)} />}
            summary={voiceMode === "poly" ? "poly" : `${voiceMode} · glide ${formatSeconds(glideTime)}`}
            open={isSectionOpen("voice")}
            onToggle={() => toggleSection("voice")}
            className={isLocked("group-voice") ? "frozen" : ""}
            actions={<GroupLockButton locked={isLocked("group-voice")} label="Voice" onToggle={() => toggleLock("group-voice")} />}
          >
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
            <SliderControl label="Glide" value={glideTime} min={0} max={1} step={0.005} unit="s" decimals={3} disabled={isLocked("group-voice") || voiceMode === "poly"} onChange={setGlideTime} />
          </Section>

          <Section
            title="Envelope"
            icon={<Sparkles size={15} />}
            preview={<WavePreview values={envelopeDisplaySamples(Math.max(attack, 0.006), decay, sustain, release)} />}
            summary={`A ${formatSeconds(attack)} · D ${formatSeconds(decay)} · S ${sustain.toFixed(2)} · R ${formatSeconds(release)}`}
            open={isSectionOpen("envelope")}
            onToggle={() => toggleSection("envelope")}
            className={isLocked("group-envelope") ? "frozen" : ""}
            actions={<GroupLockButton locked={isLocked("group-envelope")} label="Envelope" onToggle={() => toggleLock("group-envelope")} />}
          >
            <div className="param-grid">
              <NumberControl label="Attack" value={attack} min={0.001} max={1} step={0.001} unit="s" decimals={3} locked={isLocked("attack") || isLocked("group-envelope")} onToggleLock={() => toggleLock("attack")} onChange={setAttack} />
              <NumberControl label="Decay" value={decay} min={0.001} max={1} step={0.001} unit="s" decimals={3} locked={isLocked("decay") || isLocked("group-envelope")} onToggleLock={() => toggleLock("decay")} onChange={setDecay} />
              <NumberControl label="Sustain" value={sustain} min={0} max={1} step={0.01} decimals={2} locked={isLocked("sustain") || isLocked("group-envelope")} onToggleLock={() => toggleLock("sustain")} onChange={setSustain} />
              <NumberControl label="Release" value={release} min={0.01} max={2} step={0.01} unit="s" decimals={2} locked={isLocked("release") || isLocked("group-envelope")} onToggleLock={() => toggleLock("release")} onChange={setRelease} />
            </div>
          </Section>

          <Section
            title="Filter"
            icon={<Filter size={15} />}
            preview={<WavePreview values={filterResponseSamples(filterVisualSettings)} />}
            summary={`${filterType}${filterType === "formant" ? ` ${vowelLabels[Math.round(filterVowel)]}` : ` · ${Math.round(filterCutoff)} Hz`} · Q ${filterResonance.toFixed(1)}${filter2Enabled ? ` · + ${filter2Type}` : ""}${filterDrive > 0 ? " · driven" : ""}`}
            open={isSectionOpen("filter")}
            onToggle={() => toggleSection("filter")}
            className={isLocked("group-filter") ? "frozen" : ""}
            actions={<GroupLockButton locked={isLocked("group-filter")} label="Filter" onToggle={() => toggleLock("group-filter")} />}
          >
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
                <NumberControl label={filterType === "comb" ? "Tune" : "Cutoff"} value={filterCutoff} min={80} max={12000} step={1} unit="Hz" decimals={0} locked={isLocked("filterCutoff") || isLocked("group-filter")} onToggleLock={() => toggleLock("filterCutoff")} onChange={setFilterCutoff} />
              )}
              <NumberControl label={filterType === "comb" ? "Feedback" : "Res"} value={filterResonance} min={0.1} max={18} step={0.1} decimals={1} locked={isLocked("filterResonance") || isLocked("group-filter")} onToggleLock={() => toggleLock("filterResonance")} onChange={setFilterResonance} />
              <SliderControl label="Drive" value={filterDrive} min={0} max={1} step={0.01} decimals={2} disabled={isLocked("group-filter")} onChange={setFilterDrive} />
            </div>

            <Section
              level={2}
              title="Filter envelope"
              preview={<WavePreview values={envelopeDisplaySamples(Math.max(filterAttack, 0.006), filterDecay, filterSustain, filterRelease)} />}
              summary={`${filterEnvelopeAmount >= 0 ? "+" : ""}${Math.round(filterEnvelopeAmount)} Hz · A ${formatSeconds(filterAttack)} · D ${formatSeconds(filterDecay)} · S ${filterSustain.toFixed(2)} · R ${formatSeconds(filterRelease)}`}
              open={isSectionOpen("filter-envelope")}
              onToggle={() => toggleSection("filter-envelope")}
            >
              {filterType === "formant" || filterType === "comb" ? (
                <p className="section-note">The envelope moves the cutoff, so it has no effect on {filterType} filters.</p>
              ) : null}
              <div className="param-grid">
                <NumberControl label="Amount" value={filterEnvelopeAmount} min={-5000} max={8000} step={1} unit="Hz" decimals={0} locked={isLocked("filterEnvelopeAmount") || isLocked("group-filter")} onToggleLock={() => toggleLock("filterEnvelopeAmount")} onChange={setFilterEnvelopeAmount} />
                <NumberControl label="Attack" value={filterAttack} min={0.001} max={2} step={0.001} unit="s" decimals={3} locked={isLocked("filterAttack") || isLocked("group-filter")} onToggleLock={() => toggleLock("filterAttack")} onChange={setFilterAttack} />
                <NumberControl label="Decay" value={filterDecay} min={0.001} max={2} step={0.001} unit="s" decimals={3} locked={isLocked("filterDecay") || isLocked("group-filter")} onToggleLock={() => toggleLock("filterDecay")} onChange={setFilterDecay} />
                <NumberControl label="Sustain" value={filterSustain} min={0} max={1} step={0.01} decimals={2} locked={isLocked("filterSustain") || isLocked("group-filter")} onToggleLock={() => toggleLock("filterSustain")} onChange={setFilterSustain} />
                <NumberControl label="Release" value={filterRelease} min={0.01} max={3} step={0.01} unit="s" decimals={2} locked={isLocked("filterRelease") || isLocked("group-filter")} onToggleLock={() => toggleLock("filterRelease")} onChange={setFilterRelease} />
              </div>
            </Section>

            <Section
              level={2}
              title="Filter 2"
              preview={<WavePreview values={filter2Enabled ? filterResponseSamples({ stage1: { type: filter2Type, cutoff: filter2Cutoff, resonance: filter2Resonance, vowel: 0 } }) : filterResponseSamples({ stage1: { type: "lowpass", cutoff: 20000, resonance: 0, vowel: 0 } })} />}
              summary={filter2Enabled ? `${filter2Type} · ${Math.round(filter2Cutoff)} Hz · ${filter2Routing}` : "off"}
              open={isSectionOpen("filter-2")}
              onToggle={() => toggleSection("filter-2")}
              className={filter2Enabled ? "" : "disabled"}
              actions={
                <button className={filter2Enabled ? "toggle active" : "toggle"} onClick={() => setFilter2Enabled((v) => !v)} disabled={isLocked("group-filter")}>
                  {filter2Enabled ? "On" : "Off"}
                </button>
              }
            >
              <div className="segmented">
                {filter2Types.map((type) => (
                  <button key={type} type="button" className={filter2Type === type ? "active" : ""} onClick={() => setFilter2Type(type)} disabled={isLocked("group-filter")}>
                    {type}
                  </button>
                ))}
              </div>
              <div className="segmented">
                {[["serial", "Series"], ["parallel", "Parallel"]].map(([routing, label]) => (
                  <button key={routing} type="button" className={filter2Routing === routing ? "active" : ""} onClick={() => setFilter2Routing(routing)} disabled={isLocked("group-filter")}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="param-grid">
                <SliderControl label="Cutoff" value={filter2Cutoff} min={20} max={16000} unit="Hz" decimals={0} log disabled={isLocked("group-filter")} onChange={setFilter2Cutoff} />
                <SliderControl label="Res" value={filter2Resonance} min={0.1} max={18} step={0.1} decimals={1} disabled={isLocked("group-filter")} onChange={setFilter2Resonance} />
              </div>
            </Section>
          </Section>

          <Section
            title="LFO"
            icon={<Orbit size={15} />}
            preview={<WavePreview values={lfoSamples(lfoTarget)} />}
            summary={lfoTarget === "off" ? "Off" : `${lfoTarget} · ${lfoRate.toFixed(2)} Hz · ${lfoDepth}`}
            open={isSectionOpen("lfo")}
            onToggle={() => toggleSection("lfo")}
            className={isLocked("group-lfo") ? "frozen" : ""}
            actions={<GroupLockButton locked={isLocked("group-lfo")} label="LFO" onToggle={() => toggleLock("group-lfo")} />}
          >
            <div className="segmented">
              {lfoTargets.map((target) => (
                <button key={target} type="button" className={lfoTarget === target ? "active" : ""} onClick={() => setLfoTarget(target)} disabled={isLocked("group-lfo")}>
                  {target}
                </button>
              ))}
            </div>
            <div className="param-grid">
              <NumberControl label="Rate" value={lfoRate} min={0.05} max={12} step={0.01} unit="Hz" decimals={2} locked={isLocked("lfoRate") || isLocked("group-lfo")} onToggleLock={() => toggleLock("lfoRate")} onChange={setLfoRate} />
              <NumberControl label="Depth" value={lfoDepth} min={0} max={lfoTarget === "pitch" ? 1200 : 4000} step={1} decimals={0} locked={isLocked("lfoDepth") || isLocked("group-lfo")} onToggleLock={() => toggleLock("lfoDepth")} onChange={setLfoDepth} />
            </div>
          </Section>

          <Section
            title="Mod matrix"
            icon={<Grid3x3 size={15} />}
            summary={
              modMatrix.length === 0
                ? "No routes"
                : modMatrix.map((slot) => `${getModSource(slot.source)?.label} → ${getModTarget(slot.target)?.label}`).join(" · ")
            }
            open={isSectionOpen("matrix")}
            onToggle={() => toggleSection("matrix")}
            className={isLocked("group-matrix") ? "frozen" : ""}
            actions={<GroupLockButton locked={isLocked("group-matrix")} label="Mod matrix" onToggle={() => toggleLock("group-matrix")} />}
          >
            <ModMatrixPanel
              slots={modMatrix}
              onChange={setModMatrix}
              lfo2Rate={lfo2Rate}
              lfo2Wave={lfo2Wave}
              onLfo2RateChange={setLfo2Rate}
              onLfo2WaveChange={setLfo2Wave}
              disabled={isLocked("group-matrix")}
            />
          </Section>

          <Section
            title="Effects"
            icon={<SlidersHorizontal size={15} />}
            preview={<WavePreview values={effectsChainSamples(fxSettings)} />}
            summary={activeEffectNames.length > 0 ? activeEffectNames.join(" · ") : "All off"}
            open={isSectionOpen("effects")}
            onToggle={() => toggleSection("effects")}
            className={allEffectsFrozen ? "frozen" : ""}
            actions={<GroupLockButton locked={allEffectsFrozen} label="Effects" onToggle={() => setLockGroup(effectLockKeys, !allEffectsFrozen)} />}
          >
            <Section
              level={2}
              title="Dynamics"
              preview={<WavePreview values={ottSamples({ ottEnabled, ottDepth })} />}
              summary={ottEnabled ? `OTT · depth ${Math.round(ottDepth * 100)}%` : "off"}
              open={isSectionOpen("fx-dynamics")}
              onToggle={() => toggleSection("fx-dynamics")}
              className={isLocked("group-ott") ? "frozen" : ""}
              actions={
                <>
                  <GroupLockButton locked={isLocked("group-ott")} label="Dynamics" onToggle={() => toggleLock("group-ott")} />
                  <button className={ottEnabled ? "toggle active" : "toggle"} onClick={() => setOttEnabled((v) => !v)} disabled={isLocked("group-ott")}>
                    OTT
                  </button>
                </>
              }
            >
              <p className="section-note">Multiband squash on the whole mix: lifts quiet detail and flattens peaks for that loud, bright sound.</p>
              <SliderControl label="Depth" value={ottDepth} min={0} max={1} step={0.01} decimals={2} disabled={isLocked("group-ott")} onChange={setOttDepth} />
            </Section>

            <Section
              level={2}
              title="Texture"
              preview={<WavePreview values={textureSamples(fxSettings)} />}
              summary={`noise ${noiseEnabled ? noiseLevel.toFixed(3) : "off"} · drive ${drive.toFixed(2)} · ${getDistortionLabel(distortionType)}`}
              open={isSectionOpen("fx-texture")}
              onToggle={() => toggleSection("fx-texture")}
              className={isLocked("group-texture") ? "frozen" : ""}
              actions={
                <>
                  <GroupLockButton locked={isLocked("group-texture")} label="Texture" onToggle={() => toggleLock("group-texture")} />
                  <button className={noiseEnabled ? "toggle active" : "toggle"} onClick={() => setNoiseEnabled((v) => !v)} disabled={isLocked("group-texture")}>
                    Noise
                  </button>
                </>
              }
            >
              <div className="param-grid">
                <NumberControl label="Noise" value={noiseLevel} min={0} max={0.3} step={0.001} decimals={3} locked={isLocked("noiseLevel") || isLocked("group-texture")} onToggleLock={() => toggleLock("noiseLevel")} onChange={setNoiseLevel} />
                <NumberControl label="Drive" value={drive} min={0} max={1} step={0.01} decimals={2} locked={isLocked("drive") || isLocked("group-texture")} onToggleLock={() => toggleLock("drive")} onChange={setDrive} />
              </div>
              <label className="select-label stacked">
                Clip mode
                <select value={distortionType} disabled={isLocked("group-texture")} onChange={(e) => setDistortionType(e.target.value)}>
                  {distortionTypes.map((type) => (
                    <option key={type} value={type}>
                      {getDistortionLabel(type)}
                    </option>
                  ))}
                </select>
              </label>
            </Section>

            <Section
              level={2}
              title="Industrial"
              preview={<WavePreview values={industrialSamples(fxSettings)} />}
              summary={`${bitcrushEnabled ? `${bitcrushBits}-bit` : "crush off"} · ${ringModEnabled ? `ring ${ringModRate} Hz` : "ring off"} · tone ${Math.round(toneCutoff)} Hz`}
              open={isSectionOpen("fx-industrial")}
              onToggle={() => toggleSection("fx-industrial")}
              className={isLocked("group-industrial") ? "frozen" : ""}
              actions={
                <>
                  <GroupLockButton locked={isLocked("group-industrial")} label="Industrial" onToggle={() => toggleLock("group-industrial")} />
                  <button className={bitcrushEnabled ? "toggle active" : "toggle"} onClick={() => setBitcrushEnabled((v) => !v)} disabled={isLocked("group-industrial")}>
                    Crush
                  </button>
                  <button className={ringModEnabled ? "toggle active" : "toggle"} onClick={() => setRingModEnabled((v) => !v)} disabled={isLocked("group-industrial")}>
                    Ring
                  </button>
                </>
              }
            >
              <div className="param-grid">
                <NumberControl label="Bit Depth" value={bitcrushBits} min={2} max={16} step={1} decimals={0} locked={isLocked("bitcrushBits") || isLocked("group-industrial")} onToggleLock={() => toggleLock("bitcrushBits")} onChange={setBitcrushBits} />
                <NumberControl label="Crush" value={bitcrushAmount} min={0} max={1} step={0.01} decimals={2} locked={isLocked("bitcrushAmount") || isLocked("group-industrial")} onToggleLock={() => toggleLock("bitcrushAmount")} onChange={setBitcrushAmount} />
                <NumberControl label="Ring Rate" value={ringModRate} min={1} max={600} step={1} unit="Hz" decimals={0} locked={isLocked("ringModRate") || isLocked("group-industrial")} onToggleLock={() => toggleLock("ringModRate")} onChange={setRingModRate} />
                <NumberControl label="Ring Mix" value={ringModMix} min={0} max={1} step={0.01} decimals={2} locked={isLocked("ringModMix") || isLocked("group-industrial")} onToggleLock={() => toggleLock("ringModMix")} onChange={setRingModMix} />
                <NumberControl label="Tone Cut" value={toneCutoff} min={400} max={16000} step={1} unit="Hz" decimals={0} locked={isLocked("toneCutoff") || isLocked("group-industrial")} onToggleLock={() => toggleLock("toneCutoff")} onChange={setToneCutoff} />
                <NumberControl label="Tone Res" value={toneResonance} min={0.1} max={8} step={0.1} decimals={1} locked={isLocked("toneResonance") || isLocked("group-industrial")} onToggleLock={() => toggleLock("toneResonance")} onChange={setToneResonance} />
              </div>
            </Section>

            <Section
              level={2}
              title="Chorus"
              preview={<WavePreview values={chorusSamples(fxSettings)} />}
              summary={chorusEnabled ? `mix ${chorusMix.toFixed(2)} · ${chorusRate.toFixed(2)} Hz · ${chorusDepthMs.toFixed(1)} ms` : "off"}
              open={isSectionOpen("fx-chorus")}
              onToggle={() => toggleSection("fx-chorus")}
              className={isLocked("group-chorus") ? "frozen" : ""}
              actions={
                <>
                  <GroupLockButton locked={isLocked("group-chorus")} label="Chorus" onToggle={() => toggleLock("group-chorus")} />
                  <button className={chorusEnabled ? "toggle active" : "toggle"} onClick={() => setChorusEnabled((v) => !v)} disabled={isLocked("group-chorus")}>
                    {chorusEnabled ? "On" : "Off"}
                  </button>
                </>
              }
            >
              <div className="param-grid">
                <NumberControl label="Mix" value={chorusMix} min={0} max={1} step={0.01} decimals={2} locked={isLocked("chorusMix") || isLocked("group-chorus")} onToggleLock={() => toggleLock("chorusMix")} onChange={setChorusMix} />
                <NumberControl label="Rate" value={chorusRate} min={0.05} max={8} step={0.01} unit="Hz" decimals={2} locked={isLocked("chorusRate") || isLocked("group-chorus")} onToggleLock={() => toggleLock("chorusRate")} onChange={setChorusRate} />
                <NumberControl label="Depth" value={chorusDepthMs} min={0} max={18} step={0.1} unit="ms" decimals={1} locked={isLocked("chorusDepthMs") || isLocked("group-chorus")} onToggleLock={() => toggleLock("chorusDepthMs")} onChange={setChorusDepthMs} />
              </div>
            </Section>

            <Section
              level={2}
              title="Delay"
              preview={<WavePreview values={delaySamples(fxSettings)} />}
              summary={delayEnabled ? `${delayTime.toFixed(2)} s · fb ${delayFeedback.toFixed(2)} · mix ${delayMix.toFixed(2)}` : "off"}
              open={isSectionOpen("fx-delay")}
              onToggle={() => toggleSection("fx-delay")}
              className={isLocked("group-delay") ? "frozen" : ""}
              actions={
                <>
                  <GroupLockButton locked={isLocked("group-delay")} label="Delay" onToggle={() => toggleLock("group-delay")} />
                  <button className={delayEnabled ? "toggle active" : "toggle"} onClick={() => setDelayEnabled((v) => !v)} disabled={isLocked("group-delay")}>
                    {delayEnabled ? "On" : "Off"}
                  </button>
                </>
              }
            >
              <div className="param-grid">
                <NumberControl label="Time" value={delayTime} min={0.04} max={1.2} step={0.01} unit="s" decimals={2} locked={isLocked("delayTime") || isLocked("group-delay")} onToggleLock={() => toggleLock("delayTime")} onChange={setDelayTime} />
                <NumberControl label="Feedback" value={delayFeedback} min={0} max={0.85} step={0.01} decimals={2} locked={isLocked("delayFeedback") || isLocked("group-delay")} onToggleLock={() => toggleLock("delayFeedback")} onChange={setDelayFeedback} />
                <NumberControl label="Mix" value={delayMix} min={0} max={0.75} step={0.01} decimals={2} locked={isLocked("delayMix") || isLocked("group-delay")} onToggleLock={() => toggleLock("delayMix")} onChange={setDelayMix} />
              </div>
            </Section>

            <Section
              level={2}
              title="Reverb"
              preview={<WavePreview values={reverbSamples(fxSettings)} />}
              summary={reverbEnabled ? `${reverbDecay.toFixed(2)} s · mix ${reverbMix.toFixed(2)}` : "off"}
              open={isSectionOpen("fx-reverb")}
              onToggle={() => toggleSection("fx-reverb")}
              className={isLocked("group-reverb") ? "frozen" : ""}
              actions={
                <>
                  <GroupLockButton locked={isLocked("group-reverb")} label="Reverb" onToggle={() => toggleLock("group-reverb")} />
                  <button className={reverbEnabled ? "toggle active" : "toggle"} onClick={() => setReverbEnabled((v) => !v)} disabled={isLocked("group-reverb")}>
                    {reverbEnabled ? "On" : "Off"}
                  </button>
                </>
              }
            >
              <div className="param-grid">
                <NumberControl label="Decay" value={reverbDecay} min={0.2} max={6} step={0.01} unit="s" decimals={2} locked={isLocked("reverbDecay") || isLocked("group-reverb")} onToggleLock={() => toggleLock("reverbDecay")} onChange={setReverbDecay} />
                <NumberControl label="Mix" value={reverbMix} min={0} max={0.75} step={0.01} decimals={2} locked={isLocked("reverbMix") || isLocked("group-reverb")} onToggleLock={() => toggleLock("reverbMix")} onChange={setReverbMix} />
              </div>
            </Section>
          </Section>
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
          <button
            type="button"
            className={`midi-button is-${midiStatus}`}
            onClick={toggleMidi}
            disabled={midiStatus === "unsupported" || midiStatus === "connecting"}
            title={midiTitle}
            aria-pressed={midiStatus === "on"}
          >
            <Cable size={13} />
            <span>{midiLabel}</span>
          </button>
          <div className="keyboard-dock-selects">
            <label className="select-label">
              Key
              <select value={keyboardRoot} onChange={(e) => setKeyboardRoot(e.target.value)}>
                {rootOptions.map((root) => (
                  <option key={root} value={root}>
                    {root}
                  </option>
                ))}
              </select>
            </label>
            <label className="select-label">
              Oct
              <select value={keyboardOctave} onChange={(e) => setKeyboardOctave(Number(e.target.value))}>
                {[1, 2, 3, 4, 5, 6].map((octave) => (
                  <option key={octave} value={octave}>
                    {octave}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="select-label">
            Scale
            <select value={keyboardScale} onChange={(e) => setKeyboardScale(e.target.value)}>
              {Object.entries(scales).map(([id, scale]) => (
                <option key={id} value={id}>
                  {scale.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="autoplay-controls">
          <div className="segmented">
            {[["melody", "Melody"], ["repeat", "Single note"]].map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={autoPlayMode === mode ? "active" : ""}
                onClick={() => toggleAutoPlay(mode)}
                title={autoPlayMode === mode ? "Stop" : `Auto-play: ${label.toLowerCase()}`}
              >
                {autoPlayMode === mode ? <Square size={11} /> : <Play size={11} />}
                {label}
              </button>
            ))}
          </div>
          <div className="autoplay-settings">
            <label className="select-label">
              BPM
              <input
                type="number"
                min={50}
                max={200}
                value={autoTempo}
                onChange={(e) => setAutoTempo(clamp(Number(e.target.value) || 112, 50, 200))}
              />
            </label>
            <label className="select-label">
              New sound
              <select value={autoSwapBars} onChange={(e) => setAutoSwapBars(Number(e.target.value))}>
                <option value={0}>Off</option>
                {[1, 2, 4, 8].map((bars) => (
                  <option key={bars} value={bars}>
                    every {bars} bar{bars > 1 ? "s" : ""}
                  </option>
                ))}
              </select>
            </label>
            <span className="autoplay-note">{autoPlayMode && autoNote ? `♪ ${autoNote}` : ""}</span>
          </div>
        </div>

        <div className="keyboard">
          {keyboardNotes.map((note, index) => (
            <button
              key={note.name}
              className={`key ${activeKeyboardNotes[note.name] || activeMidiNotes[note.name] || (autoPlayMode && autoNote === note.name) ? "is-playing" : ""}`}
              onPointerDown={(event) => {
                event.preventDefault();
                keyboardRef.current?.focus();
                startKeyboardNote(index);
              }}
              onPointerUp={() => stopKeyboardNote(index)}
              onPointerLeave={() => stopKeyboardNote(index)}
              onPointerCancel={() => stopKeyboardNote(index)}
            >
              <span>{note.name}</span>
              <small>{index + 1}</small>
            </button>
          ))}
        </div>
      </footer>
    </main>
  );
}

export default App;
