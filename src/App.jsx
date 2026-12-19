import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { control, ranges } from "./lib/ranges.js";
import {
  Keyboard,
  AudioWaveform,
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
  Sparkles,
  Sigma,
  Download,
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
  Heart,
  Play,
  Square,
} from "lucide-react";
import "./App.css";
import { usePatchHistory } from "./state/usePatchHistory.js";
import {
  divisionSeconds,
  getActiveRoutes,
  getCurveLength,
  getLfoRate,
  getModulatorLabel,
  getSourceInfo,
  maxEnvelopes,
  maxRoutes,
  sanitizeModulation,
  modTargetLabel,
} from "./lib/modulation.js";
import { ModulatorsPanel } from "./components/ModulatorsPanel.jsx";
import { RoutingPanel } from "./components/RoutingPanel.jsx";
import { RateControl } from "./components/RateControl.jsx";
import { modalMaterials, modalShapes } from "./lib/modal.js";
import { ViewBoundary } from "./components/ViewBoundary.jsx";

// three.js is large, so the 3D object view loads only once its section opens.
const ObjectViewer = lazy(() => import("./components/ObjectViewer.jsx"));
const MathPanel = lazy(() => import("./components/MathPanel.jsx"));
const WavetableView = lazy(() => import("./components/WavetableView.jsx"));
import { NumberControl, NumberField, SelectControl, SliderControl } from "./components/Controls.jsx";
import { ChoiceLabel, InfoTip } from "./components/Explain.jsx";
import { explanations } from "./lib/explanations.js";
import { StencilMark } from "./components/StencilMark.jsx";
import { LeafDrops } from "./components/LeafDrops.jsx";
import { TitleScreen } from "./components/TitleScreen.jsx";
import { FaqPanel } from "./components/FaqPanel.jsx";
import { FallingLeaves } from "./components/FallingLeaves.jsx";
import LeafyWaves from "./components/LeafyWaves.jsx";
import { Lightning } from "./components/Lightning.jsx";
import { lookOptions } from "./lib/looks.js";
import { useLook } from "./hooks/useLook.js";
import { useTitleSequence } from "./hooks/useTitleSequence.js";
import { Section, SectionGroup } from "./components/Section.jsx";
import { measureSoundCalibration, renderSound } from "./audio/render.js";
import { Oscilloscope } from "./components/Oscilloscope.jsx";
import {
  buildVoice,
  createEffectsBus,
  createMasterBus,
  getEffectsSettings,
  getDelaySeconds,
  getSyncedPhase,
  releaseVoiceAt,
  voiceOutputGain,
} from "./audio/engine.js";
import { loadWorklets } from "./audio/worklets.js";
import { getCalibratedGain } from "./audio/loudness.js";
import { chordsLine, scales } from "./lib/melody.js";
import { typePhrase } from "./lib/phrases.js";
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
  createDefaultWave,
  delayDivisions,
  shaperDivisions,
  envelopeDisplaySamples,
} from "./lib/shapes.js";
import { builtInTables, getOscillatorTableSpec, getTablePreview } from "./lib/wavetables.js";
import { addFilterEnvelope } from "./lib/soundHelpers.js";
import { patchPlayback, patchToSound } from "./lib/patchSound.js";
import { noteLengths, waveTypes, filterTypes, filter2Types, vowelLabels, fmRatios, distortionTypes, synthTypeOptions, characterOptions, motionOptions, qualityOptions, randomizeAxisLocks, effectLockKeys, voiceLockKeys, modulationLockKeys, sourceLockKeys, shapingLockKeys, noiseFilterTypes, noiseSnaps, ringRatios, chromaticNotes, rootOptions, maxLiveVoices, initialPatchState } from "./lib/patchDefaults.js";
import { isTextEntry } from "./lib/dom.js";
import { clamp, formatSeconds, sanitizeFileName } from "./lib/helpers.js";
import { noteNameToMidi, midiToFrequency, getScaleKeyboard } from "./lib/notes.js";
import { ChoiceButtons, GroupLockButton, LockScope, PowerToggle } from "./components/Toggles.jsx";
import { SettingLocksContext } from "./state/settingLocks.js";
import { objectSettingKey, oscSettingKey, settingLockKey } from "./lib/randomizer/settingLocks.js";
import { getDistortionLabel, oscLabel, tableLabel } from "./lib/labels.js";
import { buildPatchDownload, readPatch, readPatchFile, writePatch } from "./lib/patchFile.js";
import { downloadFile } from "./lib/download.js";
import { buildLogicPack } from "./audio/logicExport.js";
import { rollPatch } from "./lib/randomizer/rollPatch.js";
import { rollChaos } from "./lib/randomizer/rollChaos.js";
import { nudgePatch } from "./lib/randomizer/nudgePatch.js";
import { deleteKeptSound, getKeptSound, keepSound, listKeptSounds, soundFingerprint } from "./lib/keptSounds.js";
import { loadPresets } from "./lib/presets.js";

function App() {
  const { patch, setters, setPatch, checkpoint, undo, redo, canUndo, canRedo } = usePatchHistory(initialPatchState);
  const {
    oscillators, attack, decay, sustain, release, filterEnabled, driveEnabled, filterType, oscillatorsEnabled, sourcesEnabled,
    shapingEnabled, voiceEnabled, filterSectionEnabled, modulationEnabled, effectsEnabled, filterCutoff, filterResonance, filterDrive,
    filterVowel, filter2Enabled, filter2Type, filter2Cutoff, filter2Resonance, filter2Routing, voiceMode, glideTime, noteLength, ottEnabled,
    ottDepth, noiseLevel, noiseFilterType, noiseColor, noiseSnap, drive, chorusMix, chorusDepthMs, delayFeedback, delayMix, distortionType,
    bitcrushBits, bitcrushAmount, ringModRatio, ringModMix, toneCutoff, reverbDecay, reverbMix, noiseEnabled, chorusEnabled, delayEnabled,
    bitcrushEnabled, ringModEnabled, reverbEnabled, synthType, synthCharacter, synthMotion, synthQuality, patchName, modal, modulation,
    delayDivision, chorusDivision,
  } = patch;
  const {
    setOscillators, setFilterEnabled, setDriveEnabled, setFilterType, setSourcesEnabled, setShapingEnabled, setOscillatorsEnabled,
    setVoiceEnabled, setFilterSectionEnabled, setModulationEnabled, setEffectsEnabled, setFilterVowel, setFilter2Enabled, setFilter2Type,
    setFilter2Routing, setVoiceMode, setNoteLength, setOttEnabled, setNoiseFilterType, setNoiseSnap, setDistortionType, setRingModRatio,
    setNoiseEnabled, setChorusEnabled, setDelayEnabled, setBitcrushEnabled, setRingModEnabled, setReverbEnabled, setSynthType,
    setSynthCharacter, setSynthMotion, setSynthQuality, setPatchName, setModal, setModulation, setDelayDivision, setChorusDivision,
  } = setters;
  // Every section starts collapsed.
  const [openSections, setOpenSections] = useState([]);
  // True while the Chaos dice play their roll after a click.
  const [chaosRolling, setChaosRolling] = useState(false);
  const modulationRef = useRef(modulation);
  const noteStartRef = useRef(0);

  const [keyboardRoot, setKeyboardRoot] = useState("C");
  const [keyboardOctave, setKeyboardOctave] = useState(4);
  const [keyboardScale, setKeyboardScale] = useState("major");
  const [autoTempo, setAutoTempo] = useState(120);
  const [activeKeyboardNotes, setActiveKeyboardNotes] = useState({});
  const [locks, setLocks] = useState({});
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
  // Kept sounds (lib/keptSounds.js): saved in this browser with Keep, listed
  // in the File menu. `keptNotice` flashes on the Keep button; a delete
  // asks once (`deletingKeptId`) before it happens.
  const [keptSounds, setKeptSounds] = useState([]);
  const [keptNotice, setKeptNotice] = useState("");
  const [deletingKeptId, setDeletingKeptId] = useState(null);
  // Presets (lib/presets.js), grouped by Type: loaded when the File menu
  // first opens.
  const [presetGroups, setPresetGroups] = useState(null);
  // The page's look (hooks/useLook.js), picked in the File menu.
  const { lookId, setLookId, appliedLook } = useLook();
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
    const types = ["pointerdown", "keydown"];
    types.forEach((type) => window.addEventListener(type, close));
    return () => types.forEach((type) => window.removeEventListener(type, close));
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
  // Forgets the mono voice and held notes; ids keep counting so a stale
  // handle never matches a new note.
  const resetMono = () => {
    monoRef.current = { voice: null, held: [], lastFrequency: null, nextId: monoRef.current.nextId };
  };
  const tempoRef = useRef(autoTempo);
  const keyboardHandlersRef = useRef({ keyDown: null, keyUp: null });
  // When the struck object last rang, for the 3D view's animation.
  const modalHitRef = useRef(null);

  useEffect(() => {
    modulationRef.current = modulation;
  }, [modulation]);

  useEffect(() => {
    tempoRef.current = autoTempo;
  }, [autoTempo]);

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

        const tempo = tempoRef.current;
        if (modulator.kind === "env") return Math.min(1, (performance.now() - noteStartRef.current) / 1000 / getCurveLength(modulator, tempo));
        // A restarting LFO counts from the latest note; others run on the song
        // clock, which counts beats from the audio clock's start.
        if (modulator.retrigger) return getSyncedPhase((performance.now() - noteStartRef.current) / 1000, getLfoRate(modulator, tempo));
        return getSyncedPhase(audioContextRef.current?.currentTime ?? 0, getLfoRate(modulator, tempo));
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

  const isLocked = (key) => Boolean(locks[key]);

  function toggleLock(key) {
    setLocks((current) => ({ ...current, [key]: !current[key] }));
  }

  // Single-setting locks share `locks` with the groups (keys in
  // lib/randomizer/settingLocks.js); controls read them from this context.
  const settingLocks = { isLocked, toggleLock };

  function setLockGroup(keys, locked) {
    setLocks((current) => ({ ...current, ...Object.fromEntries(keys.map((key) => [key, locked])) }));
  }

  const setAllCategoryLocks = (locked) => setLockGroup(randomizeAxisLocks.map((axis) => axis.key), locked);

  // An oscillator is frozen by its own lock or the Oscillators lock.
  const isOscLocked = (id) => isLocked(`osc-${id}`) || isLocked("group-oscillators");

  function updateOscillator(id, field, value) {
    if (isOscLocked(id)) return;
    setOscillators((current) =>
      current.map((osc) => (osc.id === id ? { ...osc, [field]: value } : osc))
    );
  }

  function addFilterEnvelopeModulator() {
    if (isLocked("group-modulators") || isLocked("group-routing")) return;
    setModulation((current) => sanitizeModulation(addFilterEnvelope(current, { attack: 0.005, decay: 0.25, sustain: 0.4, release: 0.3, amount: 2000 })));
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
    if (isOscLocked(id)) return;
    setOscillators((current) => current.map((osc) => (osc.id === id ? { ...osc, added: false, enabled: false } : osc)));
  }

  function selectOscillatorWave(id, type) {
    if (isOscLocked(id)) return;
    setOscillators((current) =>
      current.map((osc) => (osc.id === id ? { ...osc, type, wave: osc.wave || createDefaultWave() } : osc))
    );
  }

  const leafDropsRef = useRef(null);
  // Faint lightning behind the header's trees, shaped like the wave (see
  // components/Lightning); it strikes every time the key's root note plays
  // and stays, moving with the wave, while that note is held.
  const lightningRef = useRef(null);

  // Coming in from the title screen and going back to it: the page
  // fading, the sky, the falling leaves, the trees and the scope
  // (hooks/useTitleSequence.js).
  const { revealing, entered, setEntered, leavesFallen, setLeavesFallen, skyGone, returning, treesUp, setTreesUp, scopeOn, setScopeOn, returnToTitle, startFromTitle } = useTitleSequence();

  // Switching the scope off also sends it away, and the categories
  // (Sources, Shaping, Effects) take its space: it switches off like a TV
  // and slides out right while they slide across to their columns, then
  // zoom to fill seven eighths of the width; a glowing button then slides
  // into the free eighth. Pressing it runs it all backwards.
  // scopePlace: "in" | "spreading" (scope sliding out, categories moving
  // out) | "away" (button showing) | "recalling" (button
  // sliding out) | "returning" (categories shrinking) | "arriving"
  // (categories sliding home, scope sliding in).
  const [scopePlace, setScopePlace] = useState("in");
  const scopeTimers = useRef([]);
  const phraseRef = useRef({ timers: [], handles: new Set() });
  const [phrasePlaying, setPhrasePlaying] = useState(false);
  const workspaceRef = useRef(null);
  const scopeHolderRef = useRef(null);
  const clearScopeTimers = () => {
    scopeTimers.current.forEach(clearTimeout);
    scopeTimers.current = [];
  };
  useEffect(() => clearScopeTimers, []);
  const later = (ms, fn) => scopeTimers.current.push(setTimeout(fn, ms));
  const tvOffMs = 450;
  const scopeSlideMs = 550;
  // Going away: the slide across, then the zoom.
  const spreadSlideMs = 550;
  const spreadGrowMs = 650;
  // Coming back (slower): the button out, the zoom down, the slide home.
  const buttonOutMs = 380;
  const gatherShrinkMs = 800;
  const gatherSlideMs = 750;
  const groupEasing = "cubic-bezier(0.45, 0, 0.25, 1)";

  const groupElements = () => [...(groupColumnRef.current?.querySelectorAll(":scope > .section-group") ?? [])];
  const groupRects = () => new Map(groupElements().map((group) => [group, group.getBoundingClientRect()]));
  const reducedMotion = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  // Animates each category from where it was (`before`, measured before
  // the layout changed) to where it is now, in two steps. Each box is
  // laid out at its new place and size; transforms (from its top-left
  // corner) show it elsewhere and at another size, zooming it like a
  // picture, text and all.
  //   "spread": first across only (old height and size), then the zoom.
  //   "gather": first the zoom down (staying in its column, at its new
  //             height), then across only.
  // Returns false when nothing animates.
  function moveGroups(before, mode) {
    const column = groupColumnRef.current;
    if (!column || !before || reducedMotion()) return false;
    const [first, second] = mode === "spread" ? [spreadSlideMs, spreadGrowMs] : [gatherShrinkMs, gatherSlideMs];
    const duration = first + second;
    const split = first / duration;
    let moved = false;
    groupElements().forEach((group) => {
      const from = before.get(group);
      if (!from) return;
      const to = group.getBoundingClientRect();
      const dx = from.left - to.left;
      const dy = from.top - to.top;
      const sx = from.width / Math.max(to.width, 1);
      const sy = from.height / Math.max(to.height, 1);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
      moved = true;
      const frame = (x, y, scaleX, scaleY, offset) => ({ offset, transform: `translate(${x}px, ${y}px) scale(${scaleX}, ${scaleY})`, transformOrigin: "0 0" });
      const keyframes =
        mode === "spread"
          ? // Stacked look -> across to its column (same height and size) -> its column.
            [frame(dx, dy, sx, sy, 0), frame(0, dy, sx, sy, split), frame(0, 0, 1, 1, 1)]
          : // Column look -> stacked size and height, still in its column -> home.
            [frame(dx, dy, sx, sy, 0), frame(dx, 0, 1, 1, split), frame(0, 0, 1, 1, 1)];
      group.animate(keyframes, { duration, easing: groupEasing });
    });
    if (moved) {
      // Free to travel outside the column.
      column.style.overflow = "visible";
      later(duration + 30, () => {
        column.style.overflow = "";
      });
    }
    return moved;
  }

  // The layout changes as the scope starts to leave, which shrinks its
  // column, so it is held at the size and place it had and slides out
  // from there, off the right of the screen.
  function slideScopeOut(holder, from) {
    const cell = holder.parentElement;
    holder.style.width = `${from.width}px`;
    holder.style.height = `${from.height}px`;
    holder.style.flex = "none";
    cell.style.overflow = "visible";
    const to = holder.getBoundingClientRect();
    const startX = from.left - to.left;
    const startY = from.top - to.top;
    const slide = holder.animate(
      [{ transform: `translate(${startX}px, ${startY}px)` }, { transform: `translate(${window.innerWidth - to.left + 48}px, ${startY}px)` }],
      { duration: scopeSlideMs, easing: "cubic-bezier(0.6, 0, 0.8, 0.35)", fill: "forwards" }
    );
    slide.onfinish = () => {
      holder.style.width = "";
      holder.style.height = "";
      holder.style.flex = "";
      cell.style.overflow = "";
      // The "is-out" class keeps it off screen from here.
      slide.cancel();
    };
  }

  function toggleScopePower() {
    clearScopeTimers();
    if (!scopeOn) {
      setScopeOn(true);
      return;
    }
    setScopeOn(false);
    later(tvOffMs, () => {
      const workspace = workspaceRef.current;
      const holder = scopeHolderRef.current;
      let moved = false;
      if (workspace) {
        const before = groupRects();
        const scopeFrom = holder?.getBoundingClientRect();
        // Into the side-by-side layout now (React's class follows); the
        // categories travel there from their stacked places while the
        // scope slides out.
        workspace.classList.add("scope-away");
        moved = moveGroups(before, "spread");
        if (holder && scopeFrom && !reducedMotion()) slideScopeOut(holder, scopeFrom);
      }
      setScopePlace("spreading");
      // The button comes once they have filled their columns.
      later(moved ? spreadSlideMs + spreadGrowMs : scopeSlideMs, () => setScopePlace("away"));
    });
  }

  function bringScopeBack() {
    clearScopeTimers();
    setScopePlace("recalling");
    later(reducedMotion() ? 0 : buttonOutMs, () => {
      const workspace = workspaceRef.current;
      let moved = false;
      if (workspace) {
        // Back to the stack (React's class follows), the categories
        // zooming down in their columns, then sliding home.
        const before = groupRects();
        workspace.classList.remove("scope-away");
        moved = moveGroups(before, "gather");
      }
      setScopePlace("returning");
      // The scope slides in as the categories slide home.
      later(moved ? gatherShrinkMs : 0, () => setScopePlace("arriving"));
      later((moved ? gatherShrinkMs + gatherSlideMs : 0) + 30, () => {
        setScopePlace("in");
        setScopeOn(true);
      });
    });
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
    groupHeightsRef.current = new Map(groupElements().map((group) => [group.dataset.group, group.getBoundingClientRect().height]));
    setFoldedGroups((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };
  useLayoutEffect(() => {
    const before = groupHeightsRef.current;
    groupHeightsRef.current = null;
    const column = groupColumnRef.current;
    if (!before || !column || reducedMotion()) return;
    // A folding group still holds its sections for a moment; measure where
    // everything settles without them.
    column.classList.add("is-measuring");
    const groups = groupElements();
    const after = new Map(groups.map((group) => [group, group.getBoundingClientRect().height]));
    column.classList.remove("is-measuring");
    groups.forEach((group) => {
      const from = before.get(group.dataset.group);
      const to = after.get(group);
      if (!from || Math.abs(from - to) < 2) return;
      // Tiles share space with flex, which would override the height, so
      // the glide holds their flex sizing still while it runs.
      const frame = (height) => ({ height: `${height}px`, overflow: "hidden", flexGrow: 0, flexShrink: 0, flexBasis: "auto" });
      group.animate([frame(from), frame(to)], { duration: 480, easing: "cubic-bezier(0.22, 0.8, 0.24, 1)" });
    });
  }, [foldedGroups]);

  const isSectionOpen = (id) => openSections.includes(id);

  function toggleSection(id) {
    setOpenSections((current) => (current.includes(id) ? current.filter((openId) => openId !== id) : [...current, id]));
  }

  // `categories` (Type, Character, Motion, Quality) can be given to roll a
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
    // The roll itself is pure (lib/randomizer): it reads the patch and the
    // locks and returns the changes, applied here as one undo step.
    setPatch(rollPatch(patch, { categories, isLocked, tempo: autoTempo }));
  }

  // Chaos: anything goes (lib/randomizer/rollChaos.js), applied the same way.
  function chaosParameters() {
    cutAllSound();
    checkpoint();
    setPatch(rollChaos(patch, { isLocked }));
  }

  // Nudge: a small change around the sound playing (lib/randomizer/nudgePatch.js),
  // applied the same way. The sound keeps playing into it, so the change is heard.
  function nudgeParameters() {
    checkpoint();
    setPatch(nudgePatch(patch, { amount: 0.6, isLocked }));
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
      masterBusRef.current = createMasterBus(audioContextRef.current, analyser, playback.master);
      // Chorus, delay and reverb are shared by every note (see createEffectsBus).
      effectsBusRef.current = createEffectsBus(audioContextRef.current, masterBusRef.current.input, getEffectsSettings(soundRef.current));
      loadWorklets(audioContextRef.current).catch(() => {});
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
      voice.sources.forEach((source) => {
        try {
          source.stop(now + cutSeconds + 0.02);
        } catch {
          // Already stopped.
        }
      });
      setTimeout(() => disconnectVoice(voice), (cutSeconds + 0.1) * 1000);
    });
    activeVoicesRef.current = [];
    lightningRef.current?.releaseAll();
    keyboardVoicesRef.current = {};
    setActiveKeyboardNotes({});
    resetMono();
    effectsBusRef.current?.retire(cutSeconds);
    effectsBusRef.current = createEffectsBus(audioContext, masterBusRef.current.input, getEffectsSettings(soundRef.current));
  }

  // Best-effort cleanup once a voice has gone quiet.
  function disconnectVoice(voice) {
    try {
      voice.sources.forEach((source) => source.disconnect());
      voice.nodes.forEach((node) => node.disconnect());
    } catch {
      // Already disconnected.
    }
  }

  function enforceVoiceLimit() {
    const activeVoices = activeVoicesRef.current.filter((voice) => !voice.released);
    const voicesToRelease = Math.max(0, activeVoices.length - maxLiveVoices + 1);

    activeVoices.slice(0, voicesToRelease).forEach(releaseVoice);
  }

  function releaseVoice(voice) {
    const audioContext = audioContextRef.current;
    if (!voice || !audioContext || voice.released) return;
    voice.released = true;
    if (voice.lightning) lightningRef.current?.release(voice);
    rebalanceHeldVoices();

    const now = audioContext.currentTime;
    const releaseTime = playback.releaseSeconds;
    releaseVoiceAt(voice, now, releaseTime);

    // Echo and reverb tails ring on in the shared effects bus, so the voice
    // itself is done once its release has finished.
    const lifetime = releaseTime + 0.5;

    setTimeout(() => {
      disconnectVoice(voice);
      activeVoicesRef.current = activeVoicesRef.current.filter((v) => v !== voice);
    }, lifetime * 1000);
  }

  // How the patch plays beyond one voice (release, mono, OTT), with the
  // section switches applied (lib/patchSound.js).
  const playback = patchPlayback(patch);
  const { ottEnabled: ottOn, ottDepth: ottAmount } = playback.master;
  useEffect(() => {
    masterBusRef.current?.setOtt(ottOn, ottAmount);
  }, [ottOn, ottAmount]);

  useEffect(() => {
    if (monoRef.current.voice) releaseVoice(monoRef.current.voice);
    resetMono();
    // Only a mode change should reset the mono voice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceMode]);

  // Every setting the voice engine reads, with the section switches applied
  // (lib/patchSound.js).
  const sound = patchToSound(patch, { tempo: autoTempo });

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
  const getPolyphonyScale = (heldCount) => 1 / Math.sqrt(Math.max(1, heldCount));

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
    // Also where the scope finds the notes being held (getHeldNotes).
    voice.frequency = frequency;
    const root = isRootNote(frequency);
    if (root && !voice.lightning) {
      voice.lightning = true;
      lightningRef.current?.strike(voice);
    } else if (!root && voice.lightning) {
      voice.lightning = false;
      lightningRef.current?.release(voice);
    }
  }

  // For the scope: how many notes are held and the lowest one's frequency,
  // which sets its zoom when the sound has no single clear pitch (chords,
  // noise); and the output limiter, whose gain reduction lights its "hot"
  // light.
  function getHeldNotes() {
    let count = 0;
    let lowest = Infinity;
    for (const voice of activeVoicesRef.current) {
      if (voice.released || !voice.frequency) continue;
      count += 1;
      lowest = Math.min(lowest, voice.frequency);
    }
    return { count, lowestHz: count ? lowest : 0 };
  }

  const getLimiter = () => masterBusRef.current?.limiter ?? null;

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
        destination: effectsBusRef.current.input,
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
  // for the keyboard and the math panel. Mono keeps one voice and glides from the
  // last note; legato also slides an already-sounding voice instead of
  // retriggering it. Held notes stack, so releasing one returns to the last.
  function noteOn(frequency, { velocity = 1, sound: soundOverride = null } = {}) {
    // A note Length is a minimum: the note plays at least that long however
    // briefly the key is pressed (so a tap still plays a whole riser), and
    // as long as the key is held after that. Each note gets its own voice.
    const minLength = (soundOverride ?? sound).noteLength;
    if (minLength && minLength !== "key") {
      const voice = triggerNote(frequency, { velocity, soundOverride });
      if (!voice) return null;
      return { voice, holdUntil: performance.now() + divisionSeconds(minLength, autoTempo) * 1000 };
    }
    if (playback.voiceMode === "poly") {
      const voice = triggerNote(frequency, { velocity, soundOverride });
      return voice ? { voice } : null;
    }

    const mono = monoRef.current;
    const handle = { id: ++mono.nextId, frequency };
    const sounding = mono.voice && !mono.voice.released ? mono.voice : null;

    if (sounding && playback.voiceMode === "legato") {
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
    // Let go before a note Length is up: the note plays out its length.
    if (handle.holdUntil) {
      const left = handle.holdUntil - performance.now();
      if (left > 0) {
        setTimeout(() => releaseVoice(handle.voice), left);
        return;
      }
    }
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
    const frozen = isLocked("group-object") || isLocked(objectSettingKey("strikeU")) || isLocked(objectSettingKey("strikeV"));
    const struck = frozen ? { ...modal, enabled: true } : { ...modal, enabled: true, strikeU, strikeV };
    if (!frozen && (!modal.enabled || modal.strikeU !== strikeU || modal.strikeV !== strikeV)) setModal(struck);
    const objectOnly = {
      ...sound,
      modal: struck,
      oscillators: sound.oscillators.map((osc) => ({ ...osc, enabled: false })),
      noiseEnabled: false,
      noiseSnap: "off",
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

    const handle = keyboardVoicesRef.current[note.name];
    if (handle) {
      noteOff(handle);
      delete keyboardVoicesRef.current[note.name];
    }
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

  // Play phrase: the Type's demo phrase (lib/phrases.js, the one the sound
  // check-ups render), on the keyboard's keys: key k of the phrase is key
  // k + 1 here, so it follows the chosen key, scale and octave. Its timing
  // is written at 120 BPM and follows the tempo.
  function stopPhrase() {
    const { timers, handles } = phraseRef.current;
    timers.forEach(clearTimeout);
    handles.forEach(noteOff);
    phraseRef.current = { timers: [], handles: new Set() };
    setPhrasePlaying(false);
    setActiveKeyboardNotes({});
  }

  function playPhrase() {
    stopPhrase();
    const { timers, handles } = phraseRef.current;
    const stretch = 120 / autoTempo;
    let end = 0;
    for (const event of typePhrase(synthType)) {
      for (const key of event.keys) {
        const note = keyboardNotes[Math.min(key, keyboardNotes.length - 1)];
        const at = event.at * stretch * 1000;
        const length = event.length * stretch * 1000;
        const start = () => {
          const handle = noteOn(note.frequency, { velocity: event.velocity });
          if (!handle) return;
          handles.add(handle);
          setActiveKeyboardNotes((current) => ({ ...current, [note.name]: true }));
          timers.push(
            setTimeout(() => {
              noteOff(handle);
              handles.delete(handle);
              setActiveKeyboardNotes((current) => {
                const next = { ...current };
                delete next[note.name];
                return next;
              });
            }, length)
          );
        };
        // The first notes start inside the click, so the audio can unlock.
        if (at === 0) start();
        else timers.push(setTimeout(start, at));
        end = Math.max(end, at + length);
      }
    }
    setPhrasePlaying(true);
    timers.push(setTimeout(() => setPhrasePlaying(false), end));
  }

  function focusKeyboardPanel(event) {
    const target = event.target;
    if (target instanceof HTMLElement && ["SELECT", "OPTION", "INPUT"].includes(target.tagName)) return;
    keyboardRef.current?.focus();
  }

  // The keyboard note (its index) a number key plays, outside text fields.
  function digitNoteIndex(event) {
    if (isTextEntry(event.target)) return null;
    const digit = event.code?.startsWith("Digit") ? Number(event.code.replace("Digit", "")) : /^[1-8]$/.test(event.key) ? Number(event.key) : null;
    return Number.isInteger(digit) && keyboardNotes[digit - 1] ? digit - 1 : null;
  }

  function handleKeyboardKeyDown(event) {
    const index = event.repeat ? null : digitNoteIndex(event);
    if (index === null) return;
    event.preventDefault();
    startKeyboardNote(index);
  }

  function handleKeyboardKeyUp(event) {
    const index = digitNoteIndex(event);
    if (index === null) return;
    event.preventDefault();
    stopKeyboardNote(index);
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
    const types = ["pointerdown", "keydown"];
    const stop = () => types.forEach((type) => window.removeEventListener(type, warmUp, true));
    function warmUp() {
      getAudioContextRef.current?.();
      stop();
    }
    types.forEach((type) => window.addEventListener(type, warmUp, true));
    return stop;
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (event) => keyboardHandlersRef.current.keyDown?.(event);
    const handleGlobalKeyUp = (event) => keyboardHandlersRef.current.keyUp?.(event);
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
    const handleWindowBlur = () => keyboardHandlersRef.current.blur?.();
    window.addEventListener("blur", handleWindowBlur);
    return () => window.removeEventListener("blur", handleWindowBlur);
  }, []);

  // Every sound setting as one string, to notice when the sound changes
  // (the name aside). Worked out only when the patch itself changes, not on
  // every redraw (key presses, menus...).
  const soundKey = useMemo(() => {
    // eslint-disable-next-line no-unused-vars
    const { name: _patchName, ...soundSettings } = getPatchJson();
    return JSON.stringify(soundSettings);
    // Everything getPatchJson reads comes from the patch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patch]);

  // Whether a mouse button or finger is down (dragging a knob, say), so the
  // calibration below waits for it to let go.
  const pointerDownRef = useRef(false);
  useEffect(() => {
    const down = () => (pointerDownRef.current = true);
    const up = () => (pointerDownRef.current = false);
    const listeners = [["pointerdown", down], ["pointerup", up], ["pointercancel", up]];
    listeners.forEach(([type, listener]) => window.addEventListener(type, listener, true));
    return () => listeners.forEach(([type, listener]) => window.removeEventListener(type, listener, true));
  }, []);

  // Loudness calibration renders the sound offline at four pitches, the
  // heaviest background work there is, so it runs once the sound has held
  // still for a moment, never mid-drag, and when the browser is idle.
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    let idle = 0;
    const measure = async () => {
      if (cancelled) return;
      if (pointerDownRef.current) {
        timer = setTimeout(measure, 250);
        return;
      }
      try {
        const calibration = await measureSoundCalibration(sound, { weighting: "k" });
        if (!cancelled) levelCalibrationRef.current = calibration;
      } catch {
        // Keep the previous calibration if an offline render fails.
      }
    };
    timer = setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(measure, { timeout: 1000 });
      else measure();
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (idle && window.cancelIdleCallback) window.cancelIdleCallback(idle);
    };
    // soundKey captures every sound parameter the measurement depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soundKey]);

  // The patch file's JSON for the sound as it is now (lib/patchFile.js).
  function getPatchJson() {
    return writePatch(patch);
  }

  // Loads a saved patch of any version (lib/patchFile.js reads it), as one
  // undoable step, after the sound playing now has stopped.
  // readPatch throws (before anything changes) if it isn't a patch this
  // version reads.
  function applyImportedPatch(json) {
    const loaded = readPatch(json);
    cutAllSound();
    checkpoint();
    setPatch(loaded);
  }

  function refreshKeptSounds() {
    listKeptSounds()
      .then(setKeptSounds)
      .catch(() => setKeptSounds([]));
  }
  useEffect(refreshKeptSounds, []);

  function flashKeptNotice(text) {
    setKeptNotice(text);
    window.setTimeout(() => setKeptNotice(""), 1400);
  }

  // The kept sound that matches the sound now, if any: Keep is off then,
  // so the same sound isn't kept twice (under any name).
  const currentFingerprint = useMemo(() => soundFingerprint(writePatch(patch)), [patch]);
  const alreadyKept = keptSounds.find((kept) => kept.fingerprint === currentFingerprint);

  // Keep: the sound as it is now, under its name, numbered if that name is
  // already kept.
  async function keepCurrentSound() {
    if (alreadyKept) return;
    const base = patchName.trim() || "Untitled";
    const taken = new Set(keptSounds.map((kept) => kept.name));
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
    try {
      await keepSound({ name, json: { ...getPatchJson(), name } });
      flashKeptNotice("Kept");
      refreshKeptSounds();
    } catch {
      flashKeptNotice("Couldn't keep");
    }
  }

  async function loadKeptSound(id) {
    const kept = await getKeptSound(id).catch(() => null);
    if (!kept) return;
    try {
      applyImportedPatch(kept.json);
    } catch {
      // Kept with an earlier format: it can't be read any more.
      flashKeptNotice("Can't load");
    }
  }

  useEffect(() => {
    if (!fileMenuOpen || presetGroups) return;
    loadPresets()
      .then(setPresetGroups)
      .catch(() => {});
  }, [fileMenuOpen, presetGroups]);

  function loadPreset(name) {
    const preset = presetGroups?.flatMap((group) => group.presets).find((item) => item.name === name);
    if (preset) applyImportedPatch(preset.patch);
  }

  async function removeKeptSound(id) {
    setDeletingKeptId(null);
    await deleteKeptSound(id).catch(() => {});
    refreshKeptSounds();
  }

  // Save patch: the patch file (lib/patchFile.js).
  function downloadPatchJson() {
    const { blob, fileName } = buildPatchDownload({ json: getPatchJson(), safeName: sanitizeFileName(patchName) });
    downloadFile(blob, fileName);
  }

  // Import patch (lib/patchFile.js reads the file). A file that can't be
  // read leaves the sound as it was and says why in the File menu.
  async function handleImportPatchFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileError("");
    try {
      applyImportedPatch(await readPatchFile(file));
    } catch (error) {
      setFileError(error instanceof Error && error.message.startsWith("That ") ? error.message : "That file couldn't be imported.");
      setFileMenuOpen(true);
    } finally {
      event.target.value = "";
    }
  }

  // Export for Logic (audio/logicExport.js builds the WAV zip), with progress
  // on the button and a message in the File menu if it fails.
  async function exportLogicSamplerPack() {
    if (isExporting) return;
    setFileError("");
    setIsExporting(true);
    setExportProgress(0);
    try {
      const { blob, fileName } = await buildLogicPack({
        sound,
        patch: getPatchJson(),
        patchName,
        render: (baseFrequency, durationSeconds, noteOff) =>
          renderSound(sound, { baseFrequency, durationSeconds, noteOff, master: playback.master }),
        onProgress: setExportProgress,
      });
      downloadFile(blob, fileName);
    } catch (error) {
      console.error(error);
      setFileError("The Logic export failed, so nothing was downloaded. Try again.");
      setFileMenuOpen(true);
    } finally {
      setIsExporting(false);
    }
  }

  const allCategoryLocksActive = randomizeAxisLocks.every((axis) => isLocked(axis.key));
  const pick = (options, id, fallback = options[0]) => options.find((option) => option.id === id) || fallback;
  const macroFields = [
    { axis: "type", label: "Type", value: synthType, setValue: setSynthType, options: synthTypeOptions, meta: pick(synthTypeOptions, synthType) },
    { axis: "character", label: "Character", value: synthCharacter, setValue: setSynthCharacter, options: characterOptions, meta: pick(characterOptions, synthCharacter) },
    { axis: "motion", label: "Motion", value: synthMotion, setValue: setSynthMotion, options: motionOptions, meta: pick(motionOptions, synthMotion) },
    { axis: "quality", label: "Quality", value: synthQuality, setValue: setSynthQuality, options: qualityOptions, meta: pick(qualityOptions, synthQuality, qualityOptions[1]) },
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
    delayTime: getDelaySeconds({ delayDivision, tempo: autoTempo }),
    delayFeedback,
    delayMix,
    reverbEnabled,
    reverbDecay,
    reverbMix,
  };
  const modulationFrozen = modulationLockKeys.every((key) => isLocked(key));
  // The envelope sweeping the cutoff, if there is one.
  const filterEnvelopeRoute = modulation.routes.find(
    (route) => route.target === "filterHz" && modulation.modulators.some((item) => item.id === route.source && item.kind === "env")
  );
  const filterEnvelopeOn = Boolean(filterEnvelopeRoute) && getActiveRoutes(modulation).some((route) => route.source === filterEnvelopeRoute.source && route.target === "filterHz");

  // Props shared by the sections and groups below.
  // Opening and folding a section, by its id.
  const folding = (id) => ({ open: isSectionOpen(id), onToggle: () => toggleSection(id) });
  // The power switch and padlock: `lock` is one lock key, or a list of keys
  // locked and unlocked together.
  function switchable(label, on, setOn, lock) {
    const many = Array.isArray(lock);
    const locked = many ? lock.every((key) => isLocked(key)) : isLocked(lock);
    return {
      enabled: on,
      className: locked ? "frozen" : "",
      power: { on, onToggle: () => setOn((v) => !v), disabled: locked },
      actions: <GroupLockButton locked={locked} label={label} onToggle={() => (many ? setLockGroup(lock, !locked) : toggleLock(lock))} />,
    };
  }
  // A patch setting's control: its lock, range, value and setter, by its key.
  const setting = (key) => ({ lock: settingLockKey(key), ...control(ranges[key]), value: patch[key], onChange: setters[`set${key[0].toUpperCase()}${key.slice(1)}`] });
  const pairs = (values, label = (value) => value) => values.map((value) => [value, label(value)]);

  // The sections, placed below in the Sources, Shaping and Effects groups.
  const oscillatorsSection = (
    <Section
      info="oscillators"
      title="Oscillators"
      icon={<Layers size={15} />}
      preview={<WavePreview values={oscillatorMixSamples(oscillators)} />}
      summary={`${oscillators.filter((osc) => osc.added && osc.enabled).length} of ${oscillators.filter((osc) => osc.added).length} on`}
      {...folding("oscillators")}
      {...switchable("Oscillators", oscillatorsEnabled, setOscillatorsEnabled, "group-oscillators")}
    >
      {oscillators.filter((osc) => osc.added).map((osc) => {
        const sectionId = `osc-${osc.id}`;
        const oscLocked = isOscLocked(osc.id);
        // One of this oscillator's settings: lock, range, value and setter.
        const oscSetting = (field, fallback) => ({
          lock: oscSettingKey(osc.id, field),
          ...control(ranges.osc[field]),
          value: osc[field] ?? fallback,
          onChange: (value) => updateOscillator(osc.id, field, value),
        });

        return (
          <Section
            info="osc"
            key={osc.id}
            level={2}
            title={oscLabel(oscillators, osc)}
            preview={<WavePreview values={oscillatorWaveSamples(osc)} />}
            summary={`${osc.type === "table" ? `table: ${tableLabel(osc)} @ ${Math.round((osc.tablePosition ?? 0) * 100)}%` : osc.type} · ${osc.octave > 0 ? "+" : ""}${osc.octave} oct${osc.semi ? ` ${osc.semi > 0 ? "+" : ""}${osc.semi} st` : ""} · ${osc.detune > 0 ? "+" : ""}${osc.detune}¢ · ${osc.gain.toFixed(2)}${(osc.unison ?? 1) > 1 ? ` · ×${osc.unison}` : ""}${osc.mod === "fm" ? " · FM" : osc.mod === "sync" ? " · sync" : ""}`}
            {...folding(sectionId)}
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
            <ChoiceLabel id="oscWave" choice={osc.type} lock={oscSettingKey(osc.id, "type")} />
            <LockScope lockKey={oscSettingKey(osc.id, "type")}>
            <div className="wave-buttons compact five">
              {waveTypes.map((type) => (
                <button key={type} className={osc.type === type ? "active" : ""} onClick={() => selectOscillatorWave(osc.id, type)} disabled={oscLocked}>
                  {type}
                </button>
              ))}
            </div>
            </LockScope>

            {osc.type === "draw" ? (
              <ShapeEditor
                shape={osc.wave || createDefaultWave()}
                bipolar
                disabled={oscLocked || isLocked(oscSettingKey(osc.id, "type"))}
                presets={["sine", "triangle", "rampDown", "square", "random"]}
                onChange={(wave) => updateOscillator(osc.id, "wave", wave)}
              />
            ) : osc.type === "table" ? (
              <ViewBoundary name="Wavetable view">
              <Suspense fallback={<div className="wavetable-view is-loading">Loading 3D view…</div>}>
                <WavetableView
                  frames={getTablePreview(getOscillatorTableSpec(osc))}
                  position={osc.tablePosition ?? 0}
                  disabled={oscLocked || isLocked(oscSettingKey(osc.id, "tablePosition"))}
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
                <ChoiceLabel id="tableKind" choice={osc.table} lock={oscSettingKey(osc.id, "table")}>Table</ChoiceLabel>
                <ChoiceButtons
                  lockKey={oscSettingKey(osc.id, "table")}
                  className="segmented wrap"
                  options={[...builtInTables, ...(osc.tablePair ? [{ id: "pair", label: "Morph pair", note: "the two waves this oscillator morphed between" }] : [])].map((table) => [table.id, table.label, table.note])}
                  value={osc.table}
                  onPick={(table) => updateOscillator(osc.id, "table", table)}
                  disabled={oscLocked}
                />
                <SliderControl info="tablePosition" {...oscSetting("tablePosition", 0)} label="Position" disabled={oscLocked} />
              </>
            )}

            <div className="param-grid">
              {[["octave", "Octave"], ["semi", "Semi", 0], ["detune", "Detune"], ["gain", "Gain"], ["pan", "Pan", 0]].map(([field, label, fallback]) => (
                <NumberControl key={field} info={field} {...oscSetting(field, fallback)} label={label} locked={oscLocked} />
              ))}
            </div>
            <SliderControl
              info="skew" lock={oscSettingKey(osc.id, "skew")}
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
              <SliderControl info="unison" {...oscSetting("unison", 1)} label="Voices" disabled={oscLocked} />
              <SliderControl info="unisonSpread" {...oscSetting("unisonSpread", 20)} label="Spread" disabled={oscLocked || (osc.unison ?? 1) < 2} />
            </div>

            <ChoiceLabel id="oscMod" choice={osc.mod ?? "none"} lock={oscSettingKey(osc.id, "mod")}>Modulation</ChoiceLabel>
            <ChoiceButtons
              lockKey={oscSettingKey(osc.id, "mod")}
              options={[["none", "None"], ["fm", "FM"], ["sync", "Hard sync"]]}
              value={osc.mod ?? "none"}
              onPick={(mod) => updateOscillator(osc.id, "mod", mod)}
              disabled={oscLocked}
            />
            {osc.mod === "fm" && (
              <div className="param-grid">
                <SliderControl info="fmIndex" {...oscSetting("fmIndex", 2)} label="FM index" disabled={oscLocked} />
                <SelectControl info="fmRatio" lock={oscSettingKey(osc.id, "modRatio")} label="Ratio" value={osc.modRatio ?? 1} disabled={oscLocked} onChange={(ratio) => updateOscillator(osc.id, "modRatio", Number(ratio))}>
                  {fmRatios.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio}:1
                    </option>
                  ))}
                </SelectControl>
              </div>
            )}
            {osc.mod === "sync" && <SliderControl info="syncRatio" {...oscSetting("syncRatio", 2)} label="Sync ratio" disabled={oscLocked} />}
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
      summary={noiseEnabled ? `${noiseFilterTypes.find(([id]) => id === noiseFilterType)?.[1].toLowerCase()} ${Math.round(noiseColor)} Hz · level ${noiseLevel.toFixed(3)}${noiseSnap !== "off" ? ` · ${noiseSnap} snap` : ""}` : noiseSnap !== "off" ? `${noiseSnap} snap` : ""}
      {...folding("noise")}
      {...switchable("Noise", noiseEnabled, setNoiseEnabled, "group-noise")}
      className={`${isLocked("group-noise") ? "frozen" : ""} ${noiseEnabled ? "" : "disabled"}`}
    >
      <NumberControl info="noiseLevel" {...setting("noiseLevel")} label="Level" locked={isLocked("group-noise")} />
      <ChoiceLabel id="noiseFilter" choice={noiseFilterType} lock={settingLockKey("noiseFilterType")} />
      <ChoiceButtons lockKey={settingLockKey("noiseFilterType")} options={noiseFilterTypes} value={noiseFilterType} onPick={setNoiseFilterType} disabled={isLocked("group-noise")} />
      <div className="param-grid">
        <SliderControl info="noiseColor" {...setting("noiseColor")} label="Color" disabled={isLocked("group-noise")} />
        <SliderControl info="noiseRes" {...setting("noiseResonance")} label="Res" disabled={isLocked("group-noise")} />
        <SliderControl info="noiseDecay" {...setting("noiseDecay")} label="Decay" disabled={isLocked("group-noise")} />
      </div>
      <ChoiceLabel id="noiseSnap" choice={noiseSnap} lock={settingLockKey("noiseSnap")}>Snap</ChoiceLabel>
      <ChoiceButtons
        lockKey={settingLockKey("noiseSnap")}
        title="A short burst at the start of each note, even with the noise off"
        options={noiseSnaps}
        value={noiseSnap}
        onPick={setNoiseSnap}
        disabled={isLocked("group-noise")}
      />
    </Section>
  );

  const objectLocked = isLocked("group-object");
  // A strike slider's label, by the object's shape.
  const strikeSlider = (axis, info, labels, fallback) => (
    <SliderControl
      info={info} lock={objectSettingKey(axis)}
      label={labels[modal.shape] ?? fallback}
      value={modal[axis]}
      min={0}
      max={1}
      step={0.01}
      decimals={2}
      disabled={objectLocked}
      onChange={(value) => updateModal({ [axis]: value })}
    />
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
      {...folding("object")}
      className={`${objectLocked ? "frozen" : ""} ${modal.enabled ? "" : "disabled"}`}
      power={{ on: modal.enabled, onToggle: () => updateModal({ enabled: !modal.enabled }), disabled: objectLocked }}
      actions={<GroupLockButton locked={objectLocked} label="Object" onToggle={() => toggleLock("group-object")} />}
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
      <ChoiceLabel id="objShape" choice={modal.shape} lock={objectSettingKey("shape")} />
      <ChoiceButtons
        lockKey={objectSettingKey("shape")}
        options={modalShapes.map((shape) => [shape.id, shape.label, shape.note])}
        value={modal.shape}
        onPick={(id) => {
          const [strikeU, strikeV] = modalShapes.find((shape) => shape.id === id).strike;
          updateModal({ shape: id, strikeU, strikeV });
        }}
        disabled={objectLocked}
      />
      <ChoiceLabel id="objMaterial" choice={modal.material} lock={objectSettingKey("material")} />
      <ChoiceButtons
        lockKey={objectSettingKey("material")}
        options={modalMaterials.map((material) => [material.id, material.label, material.note])}
        value={modal.material}
        onPick={(material) => updateModal({ material })}
        disabled={objectLocked}
      />
      <div className="param-grid">
        {[["hardness", "hardness", "Hardness"], ["decay", "objDecay", "Decay"], ["stretch", "stretch", "Stretch"], ["level", "objLevel", "Level"]].map(([field, info, label]) => (
          <SliderControl key={field} info={info} lock={objectSettingKey(field)} {...control(ranges.object[field])} label={label} value={modal[field]} disabled={objectLocked} onChange={(value) => updateModal({ [field]: value })} />
        ))}
        {strikeSlider("strikeU", "strikeX", { membrane: "Strike radius", bell: "Strike angle" }, "Strike X")}
        {modal.shape !== "bar" && modal.shape !== "string" && strikeSlider("strikeV", "strikeY", { membrane: "Strike angle", bell: "Strike height" }, "Strike Y")}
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
          : modulation.routes.map((route) => `${getSourceInfo(route.source, modulation.modulators)?.label} → ${modTargetLabel(route.target, oscillators)}`).join(" · ")
      }
      {...folding("modulation")}
      {...switchable("Modulation", modulationEnabled, setModulationEnabled, modulationLockKeys)}
    >
      <ModulatorsPanel
        modulation={modulation}
        oscillators={oscillators}
        onChange={setModulation}
        getPlayhead={getModulatorPlayhead}
        disabled={isLocked("group-modulators")}
        routingDisabled={isLocked("group-routing")}
      />
      <ChoiceLabel id="routes">Routes</ChoiceLabel>
      <RoutingPanel modulation={modulation} oscillators={oscillators} onChange={(next) => setModulation(sanitizeModulation(next))} disabled={isLocked("group-routing")} />
    </Section>
  );

  const voiceSection = (
    <Section
      info="voice"
      title="Voice"
      icon={<Music size={15} />}
      preview={<WavePreview values={envelopeDisplaySamples(Math.max(attack, 0.006), decay, sustain, release)} />}
      summary={`A ${formatSeconds(attack)} · D ${formatSeconds(decay)} · S ${sustain.toFixed(2)} · R ${formatSeconds(release)} · ${voiceMode === "poly" ? "poly" : `${voiceMode}, glide ${formatSeconds(glideTime)}`}${noteLength === "key" ? "" : ` · ${shaperDivisions[noteLength]?.label ?? noteLength}`}`}
      {...folding("voice")}
      {...switchable("Voice", voiceEnabled, setVoiceEnabled, voiceLockKeys)}
    >
      <WavePreview className="wave-preview large" width={320} height={70} values={envelopeDisplaySamples(Math.max(attack, 0.006), decay, sustain, release, 160)} />
      <div className="param-grid">
        {[["attack", "Attack"], ["decay", "Decay"], ["sustain", "Sustain"], ["release", "Release"]].map(([key, label]) => (
          <NumberControl key={key} info={key} {...setting(key)} label={label} locked={isLocked("group-envelope")} />
        ))}
      </div>
      <ChoiceLabel id="voiceMode" choice={voiceMode} lock={settingLockKey("voiceMode")} />
      <ChoiceButtons
        lockKey={settingLockKey("voiceMode")}
        options={[["poly", "Poly"], ["mono", "Mono"], ["legato", "Legato"]]}
        value={voiceMode}
        onPick={setVoiceMode}
        disabled={isLocked("group-voice")}
      />
      <p className="section-note">
        {voiceMode === "poly" && "Every note gets its own voice. Glide applies in mono and legato."}
        {voiceMode === "mono" && "One note at a time; each new note restarts and glides from the last."}
        {voiceMode === "legato" && "One note at a time; overlapping notes slide without restarting (808 slides)."}
      </p>
      <SliderControl info="glide" {...setting("glideTime")} label="Glide" disabled={isLocked("group-voice") || voiceMode === "poly"} />
      <div className="param-grid">
        <SelectControl info="noteLength" lock={settingLockKey("noteLength")} label="Length" value={noteLength} disabled={isLocked("group-voice")} onChange={setNoteLength}>
          {noteLengths.map((length) => (
            <option key={length} value={length}>
              {length === "key" ? "Key (while held)" : `At least ${shaperDivisions[length].label}`}
            </option>
          ))}
        </SelectControl>
      </div>
    </Section>
  );

  const filterLocked = isLocked("group-filter");
  const filterSection = (
    <Section
      info="filter"
      title="Filter"
      icon={<Filter size={15} />}
      preview={<WavePreview values={filterResponseSamples(filterVisualSettings)} />}
      summary={`${filterEnabled ? `${filterType}${filterType === "formant" ? ` ${vowelLabels[Math.round(filterVowel)]}` : ` · ${Math.round(filterCutoff)} Hz`} · res ${Math.round(filterResonance)}%` : ""}${filter2Enabled ? ` · + ${filter2Type}` : ""}`}
      {...folding("filter")}
      {...switchable("Filter", filterSectionEnabled, setFilterSectionEnabled, "group-filter")}
    >
      <div className="osc-subhead filter-1-head">
        <span className="control-label">
          <InfoTip id="filter1">Filter 1</InfoTip>
        </span>
        <PowerToggle on={filterEnabled} onToggle={() => setFilterEnabled((v) => !v)} disabled={filterLocked} label="Filter 1" />
      </div>
      <ChoiceLabel id="filterType" choice={filterType} lock={settingLockKey("filterType")} />
      <ChoiceButtons lockKey={settingLockKey("filterType")} options={pairs(filterTypes)} value={filterType} onPick={setFilterType} disabled={filterLocked} />
      <WavePreview className="wave-preview large" width={320} height={70} values={filterResponseSamples(filterVisualSettings, 160)} />
      <div className="param-grid">
        {filterType === "formant" ? (
          <SliderControl
            info="vowel" lock={settingLockKey("filterVowel")}
            label={`Vowel ${vowelLabels[Math.round(filterVowel)]}`}
            value={filterVowel}
            min={0}
            max={4}
            step={0.01}
            decimals={2}
            disabled={filterLocked}
            onChange={setFilterVowel}
          />
        ) : (
          <NumberControl info="cutoff" {...setting("filterCutoff")} label={filterType === "comb" ? "Tune" : "Cutoff"} locked={filterLocked} />
        )}
        <NumberControl info="resonance" {...setting("filterResonance")} label={filterType === "comb" ? "Feedback" : "Res"} locked={filterLocked} />
        {/* Formants follow the note a fixed 15 % (the vowel stays readable);
            a comb follows fully (it stays in tune). */}
        {filterType !== "formant" && filterType !== "comb" && (
          <NumberControl info="keytrack" {...setting("filterKeytrack")} label="Key track" locked={filterLocked} />
        )}
      </div>

      {filterEnvelopeRoute ? (
        <p className="section-note">
          Filter envelope: {getModulatorLabel(filterEnvelopeRoute.source)} moves the cutoff by {Math.round(filterEnvelopeRoute.amount)} Hz{filterEnvelopeOn ? "" : ", but it's switched off"} (edit it in Modulation).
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
        {...folding("filter-2")}
        className={filter2Enabled ? "" : "disabled"}
        power={{ on: filter2Enabled, onToggle: () => setFilter2Enabled((v) => !v), disabled: filterLocked }}
      >
        <ChoiceLabel id="filter2Type" choice={filter2Type} lock={settingLockKey("filter2Type")} />
        <ChoiceButtons lockKey={settingLockKey("filter2Type")} options={pairs(filter2Types)} value={filter2Type} onPick={setFilter2Type} disabled={filterLocked} />
        <ChoiceLabel id="filter2Routing" choice={filter2Routing} lock={settingLockKey("filter2Routing")} />
        <ChoiceButtons
          lockKey={settingLockKey("filter2Routing")}
          options={[["serial", "Series"], ["parallel", "Parallel"]]}
          value={filter2Routing}
          onPick={setFilter2Routing}
          disabled={filterLocked}
        />
        <div className="param-grid">
          <SliderControl info="cutoff2" {...setting("filter2Cutoff")} label="Cutoff" disabled={filterLocked} />
          <SliderControl info="resonance2" {...setting("filter2Resonance")} label="Res" disabled={filterLocked} />
          <SliderControl info="keytrack2" {...setting("filter2Keytrack")} label="Key track" disabled={filterLocked} />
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
        preview={<WavePreview values={ottSamples({ ottEnabled, ottDepth })} />}
        summary={ottEnabled ? `OTT · depth ${Math.round(ottDepth * 100)}%` : ""}
        {...folding("fx-dynamics")}
        {...switchable("Dynamics", ottEnabled, setOttEnabled, "group-ott")}
      >
        <p className="section-note">Multiband squash on the whole mix: lifts quiet detail and flattens peaks for that loud, bright sound.</p>
        <SliderControl info="ottDepth" {...setting("ottDepth")} label="Depth" disabled={isLocked("group-ott")} />
      </Section>

      <Section
        info="drive"
        icon={<Flame size={15} />}
        title="Drive"
        preview={<WavePreview values={textureSamples(fxSettings)} />}
        summary={driveEnabled ? `${getDistortionLabel(distortionType)} ${drive.toFixed(2)}${filterDrive > 0 ? ` · pre ${filterDrive.toFixed(2)}` : ""} · tone ${Math.round(toneCutoff)} Hz` : ""}
        {...folding("fx-texture")}
        {...switchable("Drive", driveEnabled, setDriveEnabled, "group-texture")}
      >
        <ChoiceLabel id="distortion" choice={distortionType} lock={settingLockKey("distortionType")} />
        <ChoiceButtons
          lockKey={settingLockKey("distortionType")}
          options={pairs(distortionTypes, getDistortionLabel)}
          value={distortionType}
          onPick={setDistortionType}
          disabled={isLocked("group-texture")}
        />
        <div className="param-grid">
          {[["driveAmount", "drive", "Drive"], ["preFilter", "filterDrive", "Pre-filter"], ["tone", "toneCutoff", "Tone"], ["toneRes", "toneResonance", "Tone res"]].map(([info, key, label]) => (
            <NumberControl key={key} info={info} {...setting(key)} label={label} locked={isLocked("group-texture")} />
          ))}
        </div>
        <p className="section-note">Pre-filter saturates before the filter; Drive distorts after it. Tone is a lowpass after the distortion that tames fizz.</p>
      </Section>

      <Section
        info="crush"
        icon={<Grid3x3 size={15} />}
        title="Crush"
        preview={<WavePreview values={industrialSamples({ ...fxSettings, ringModEnabled: false })} />}
        summary={bitcrushEnabled ? `${bitcrushBits}-bit · ${bitcrushAmount.toFixed(2)}` : ""}
        {...folding("fx-crush")}
        {...switchable("Crush", bitcrushEnabled, setBitcrushEnabled, "group-crush")}
      >
        <div className="param-grid">
          <NumberControl info="bits" {...setting("bitcrushBits")} label="Bit depth" locked={isLocked("group-crush")} />
          <NumberControl info="rateDrop" {...setting("bitcrushAmount")} label="Rate drop" locked={isLocked("group-crush")} />
        </div>
      </Section>

      <Section
        info="ring"
        icon={<CircleDot size={15} />}
        title="Ring mod"
        preview={<WavePreview values={industrialSamples({ ...fxSettings, bitcrushEnabled: false })} />}
        summary={ringModEnabled ? `×${ringModRatio} · mix ${ringModMix.toFixed(2)}` : ""}
        {...folding("fx-ring")}
        {...switchable("Ring mod", ringModEnabled, setRingModEnabled, "group-ring")}
      >
        <div className="param-grid">
          <SelectControl info="ringRatio" lock={settingLockKey("ringModRatio")} label="Ratio" value={ringModRatio} disabled={isLocked("group-ring")} onChange={(ratio) => setRingModRatio(Number(ratio))}>
            {ringRatios.map((ratio) => (
              <option key={ratio} value={ratio}>
                ×{ratio}
              </option>
            ))}
          </SelectControl>
          <NumberControl info="ringMix" {...setting("ringModMix")} label="Mix" locked={isLocked("group-ring")} />
        </div>
        <p className="section-note">Multiplies the sound by a sine at a multiple of the note, adding metallic sidebands. For tremolo, route an LFO to Volume.</p>
      </Section>

      <Section
        info="chorus"
        icon={<Copy size={15} />}
        title="Chorus"
        preview={<WavePreview values={chorusSamples(fxSettings)} />}
        summary={chorusEnabled ? `mix ${chorusMix.toFixed(2)} · every ${shaperDivisions[chorusDivision]?.label} · ${chorusDepthMs.toFixed(1)} ms` : ""}
        {...folding("fx-chorus")}
        {...switchable("Chorus", chorusEnabled, setChorusEnabled, "group-chorus")}
      >
        <div className="param-grid">
          <NumberControl info="chorusMix" {...setting("chorusMix")} label="Mix" locked={isLocked("group-chorus")} />
          <RateControl
            info="chorusRate" lock={settingLockKey("chorusDivision")}
            label="Rate"
            division={chorusDivision}
            disabled={isLocked("group-chorus")}
            onChange={({ division }) => setChorusDivision(division)}
          />
          <NumberControl info="chorusDepth" {...setting("chorusDepthMs")} label="Depth" locked={isLocked("group-chorus")} />
        </div>
      </Section>

      <Section
        info="delay"
        icon={<Repeat size={15} />}
        title="Delay"
        preview={<WavePreview values={delaySamples(fxSettings)} />}
        summary={delayEnabled ? `${shaperDivisions[delayDivision]?.label} · fb ${delayFeedback.toFixed(2)} · mix ${delayMix.toFixed(2)}` : ""}
        {...folding("fx-delay")}
        {...switchable("Delay", delayEnabled, setDelayEnabled, "group-delay")}
      >
        <div className="param-grid">
          <RateControl
            info="delayTime" lock={settingLockKey("delayDivision")}
            kind="time"
            label="Time"
            division={delayDivision}
            disabled={isLocked("group-delay")}
            choices={delayDivisions}
            onChange={({ division }) => setDelayDivision(division)}
          />
          <NumberControl info="delayFeedback" {...setting("delayFeedback")} label="Feedback" locked={isLocked("group-delay")} />
          <NumberControl info="delayMix" {...setting("delayMix")} label="Mix" locked={isLocked("group-delay")} />
        </div>
      </Section>

      <Section
        info="reverb"
        icon={<Mountain size={15} />}
        title="Reverb"
        preview={<WavePreview values={reverbSamples(fxSettings)} />}
        summary={reverbEnabled ? `${reverbDecay.toFixed(2)} s · mix ${reverbMix.toFixed(2)}` : ""}
        {...folding("fx-reverb")}
        {...switchable("Reverb", reverbEnabled, setReverbEnabled, "group-reverb")}
      >
        <div className="param-grid">
          <NumberControl info="reverbDecay" {...setting("reverbDecay")} label="Decay" locked={isLocked("group-reverb")} />
          <NumberControl info="reverbMix" {...setting("reverbMix")} label="Mix" locked={isLocked("group-reverb")} />
        </div>
      </Section>
    </>
  );

  return (
    <SettingLocksContext.Provider value={settingLocks}>
      {!skyGone && <div className={`title-sky ${returning ? "is-arriving" : revealing ? "is-leaving" : ""}`} aria-hidden="true" />}
      {!entered && <TitleScreen returning={returning} onStart={startFromTitle} onEnter={setEntered} onLeave={() => setTreesUp(true)} />}
      {!leavesFallen && <FallingLeaves stopping={revealing} onDone={() => setLeavesFallen(true)} />}
      <LeafDrops ref={leafDropsRef} />
      {entered && (scopePlace === "away" || scopePlace === "recalling") && !mathOpen && (
        <button
          type="button"
          className={`scope-recall ${scopePlace === "recalling" ? "is-leaving" : ""}`}
          onClick={bringScopeBack}
          disabled={scopePlace === "recalling"}
          aria-label="Bring the scope back"
          title="Bring the scope back"
        >
          <AudioWaveform size={22} />
        </button>
      )}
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

            <button type="button" className="patch-button nudge-button topbar-secondary" onClick={nudgeParameters} title={explanations.nudge.short}>
              <Sparkles size={14} />
              Nudge
            </button>

            {/* The sound's name, beside Keep: what a kept sound, a saved patch
                and an export are called. Randomize and Chaos fill it in. */}
            <input
              className="patch-name-input topbar-name topbar-secondary"
              value={patchName}
              onChange={(e) => setPatchName(e.target.value)}
              placeholder="Name this sound"
              aria-label="Sound name"
              title="The sound's name: Keep, Save patch and Export use it"
            />
            <button
              type="button"
              className={`patch-button keep-button topbar-secondary ${keptNotice === "Kept" || alreadyKept ? "is-kept" : ""}`}
              onClick={keepCurrentSound}
              disabled={Boolean(alreadyKept)}
              title={alreadyKept ? `Already kept as “${alreadyKept.name}”` : "Keep this sound: saves it in this browser, listed under File, Kept sounds"}
            >
              <Heart size={14} />
              {keptNotice || (alreadyKept ? "Kept" : "Keep")}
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
                // Back to the starting sound, as one undo step.
                cutAllSound();
                checkpoint();
                setPatch(initialPatchState);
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
              {/* Locks Type, Character, Motion and Quality together, without
                  opening the categories. */}
              <button
                type="button"
                className={`categories-lock ${allCategoryLocksActive ? "is-locked" : ""}`}
                onClick={() => setAllCategoryLocks(!allCategoryLocksActive)}
                aria-pressed={allCategoryLocksActive}
                aria-label={allCategoryLocksActive ? "Unlock the categories" : "Lock the categories"}
                title={allCategoryLocksActive ? "Type, character, motion and quality are locked: Randomize keeps them" : "Lock type, character, motion and quality so Randomize keeps them"}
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

            {/* Look, Save, Import, presets, kept sounds and Export live in one menu. */}
            <FaqPanel />
            <div className="file-menu topbar-secondary" ref={fileMenuRef}>
              <button
                type="button"
                className={`patch-button file-menu-toggle ${fileMenuOpen ? "active" : ""}`}
                onClick={() => {
                  setFileMenuOpen((open) => !open);
                  setDeletingKeptId(null);
                }}
                aria-expanded={fileMenuOpen}
                aria-haspopup="true"
                title="Presets, save, import, kept sounds and export"
              >
                <FolderOpen size={14} />
                File
                <ChevronDown size={13} className="file-menu-chevron" />
              </button>
              {fileMenuOpen && (
                <div className="file-menu-panel">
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
                  <label className="file-menu-name">
                    <span>Presets</span>
                    {/* Picking one loads it; the menu then reads "Load a preset" again. */}
                    <select className="look-select" value="" onChange={(e) => loadPreset(e.target.value)} disabled={!presetGroups} aria-label="Load a preset">
                      <option value="" disabled>
                        {presetGroups ? "Load a preset…" : "Loading…"}
                      </option>
                      {presetGroups?.map((group) => (
                        <optgroup key={group.type} label={group.label}>
                          {group.presets.map((preset) => (
                            <option key={preset.name} value={preset.name}>
                              {preset.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <div className="kept-list">
                    <span className="kept-title">Kept sounds{keptSounds.length ? ` (${keptSounds.length})` : ""}</span>
                    {keptSounds.length === 0 ? (
                      <p className="kept-empty">Press Keep to save the sound playing now here.</p>
                    ) : (
                      <div className="kept-rows">
                        {keptSounds.map((kept) => (
                          <div key={kept.id} className="kept-row">
                            <button
                              type="button"
                              className="kept-load"
                              onClick={() => loadKeptSound(kept.id)}
                              title={`Load ${kept.name} (kept ${new Date(kept.savedAt).toLocaleString()})`}
                            >
                              {kept.name}
                            </button>
                            <button
                              type="button"
                              className={`kept-delete ${deletingKeptId === kept.id ? "confirm" : ""}`}
                              onClick={() => (deletingKeptId === kept.id ? removeKeptSound(kept.id) : setDeletingKeptId(kept.id))}
                              aria-label={deletingKeptId === kept.id ? `Delete ${kept.name} for good` : `Delete ${kept.name}`}
                              title={deletingKeptId === kept.id ? "Click again to delete it for good" : "Delete"}
                            >
                              {deletingKeptId === kept.id ? "Delete?" : <X size={12} />}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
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
                          randomizeParameters({ categories: { type: synthType, character: synthCharacter, motion: synthMotion, quality: synthQuality, [axis]: e.target.value } });
                        }}
                        title={meta.note}
                      >
                        {(() => {
                          const renderOption = (option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          );
                          // Options with a group (Type's Pitched, FX) sit under it.
                          const groups = [...new Set(options.map((option) => option.group).filter(Boolean))];
                          if (!groups.length) return options.map(renderOption);
                          return groups.map((group) => (
                            <optgroup key={group} label={group}>
                              {options.filter((option) => option.group === group).map(renderOption)}
                            </optgroup>
                          ));
                        })()}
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

        {/* Math mode shows in the scope's column, so the column comes back
            for it even while the scope is away. */}
        <div className={`workspace ${["spreading", "away", "recalling"].includes(scopePlace) && !mathOpen ? "scope-away" : ""}`} ref={workspaceRef}>
          <div className="workspace-column" ref={groupColumnRef}>
            <SectionGroup id="sources" title="Sources" open={isGroupOpen("sources")} onToggle={() => toggleGroup("sources")} {...switchable("Sources", sourcesEnabled, setSourcesEnabled, sourceLockKeys)}>
              {oscillatorsSection}
              {noiseSection}
              {objectSection}
            </SectionGroup>
            <SectionGroup id="shaping" title="Shaping" open={isGroupOpen("shaping")} onToggle={() => toggleGroup("shaping")} {...switchable("Shaping", shapingEnabled, setShapingEnabled, shapingLockKeys)}>
              {voiceSection}
              {filterSection}
              {modulationSection}
            </SectionGroup>
            <SectionGroup id="effects" title="Effects" open={isGroupOpen("effects")} onToggle={() => toggleGroup("effects")} {...switchable("Effects", effectsEnabled, setEffectsEnabled, effectLockKeys)}>
              {effectsSection}
            </SectionGroup>
          </div>
          <div className={`workspace-scope ${mathOpen ? "has-math" : ""}`}>
            {/* The scope stays mounted while hidden: it also drives the
                header's leaves (--level, --pitch). */}
            <div ref={scopeHolderRef} className={`scope-holder ${["spreading", "away", "recalling", "returning"].includes(scopePlace) ? "is-out" : ""}`} hidden={mathOpen} inert={scopePlace === "in" ? undefined : true}>
              <Oscilloscope
                analyserRef={outputAnalyserRef}
                getHeldNotes={getHeldNotes}
                getLimiter={getLimiter}
                on={scopeOn && scopePlace === "in"}
                onToggle={toggleScopePower}
              />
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
            <button
              type="button"
              className={`phrase-button ${phrasePlaying ? "is-playing" : ""}`}
              onClick={() => (phrasePlaying ? stopPhrase() : playPhrase())}
              title="Play this Type's demo phrase on the keys below (a chord for a pad, a bass line for a bass, a run for a pluck or lead)"
            >
              {phrasePlaying ? <Square size={12} /> : <Play size={12} />}
              {phrasePlaying ? "Stop" : "Play phrase"}
            </button>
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
    </SettingLocksContext.Provider>
  );
}

export default App;
