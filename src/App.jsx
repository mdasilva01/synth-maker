import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  createEnvelope,
  createLfo,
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
  nextModulatorId,
  sanitizeModulation,
  freeLfoRange,
  listModTargets,
  modTargetLabel,
} from "./lib/modulation.js";
import { ModulatorsPanel } from "./components/ModulatorsPanel.jsx";
import { RoutingPanel } from "./components/RoutingPanel.jsx";
import { RateControl } from "./components/RateControl.jsx";
import { modalMaterials, modalShapes } from "./lib/modal.js";
import {
  addSample,
  buildSampleTables,
  cutMethods,
  findAudibleRegion,
  getSample,
  getSampleAudio,
  getSampleTableIds,
  loadSampleFile,
  maxRegionSeconds,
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
import { lookOptions } from "./lib/looks.js";
import { useLook } from "./hooks/useLook.js";
import { useTitleSequence } from "./hooks/useTitleSequence.js";
import { drumRecipe } from "./lib/drumPatches.js";
import { Section, SectionGroup } from "./components/Section.jsx";
import { audioBufferToWav } from "./audio/wav.js";
import { measureSoundCalibration, renderSound } from "./audio/render.js";
import { Oscilloscope } from "./components/Oscilloscope.jsx";
import {
  buildVoice,
  createEffectsBus,
  createMasterBus,
  getEffectsSettings,
  getDelaySeconds,
  getSyncedPhase,
  loadBitcrusherModule,
  releaseVoiceAt,
  voiceOutputGain,
} from "./audio/engine.js";
import { getCalibratedGain } from "./audio/loudness.js";
import { chordsLine, scales } from "./lib/melody.js";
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
} from "./lib/shapes.js";
import { builtInTables, getOscillatorTableSpec, getTablePreview } from "./lib/wavetables.js";
import { addFilterEnvelope, addPitchDrop, getSpacePan, getTypeNoiseColor, getTypeNoiseSnap, noiseHeavyTypes, soundVersion } from "./lib/upgrade.js";
import { waveTypes, filterTypes, filter2Types, vowelLabels, fmRatios, voiceModes, distortionTypes, randomizeModes, synthTypeOptions, characterOptions, motionOptions, spaceOptions, transientOptions, densityOptions, registerOptions, randomizeAxisLocks, effectLockKeys, voiceLockKeys, modulationLockKeys, sourceLockKeys, shapingLockKeys, noiseFilterTypes, noiseSnaps, ringRatios, chromaticNotes, rootOptions, maxLiveVoices, initPatch, initialPatchState } from "./lib/patchDefaults.js";
import { isTextEntry } from "./lib/dom.js";
import { clamp, formatSeconds, maxResonanceAt, pick, rand, randInt, sanitizeFileName } from "./lib/helpers.js";
import { noteNameToMidi, midiToFrequency, getScaleKeyboard } from "./lib/notes.js";
import { GroupLockButton, PowerToggle } from "./components/Toggles.jsx";
import { getDistortionLabel, oscLabel, tableLabel } from "./lib/labels.js";
import { buildPatchDownload, readPatch, readPatchFile } from "./lib/patchFile.js";
import { downloadFile } from "./lib/download.js";
import { buildLogicPack } from "./audio/logicExport.js";
import { applyDrumRecipe } from "./lib/drumRecipe.js";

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
    setChorusMix, setChorusDepthMs, setDelayTime, setDelayFeedback,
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
        // A restarting LFO counts from the latest note; others run on the song clock.
        if (modulator.retrigger) return getSyncedPhase((performance.now() - noteStartRef.current) / 1000, getLfoRate(modulator, tempo));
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

  // Coming in from the title screen and going back to it: the page
  // fading, the sky, the falling leaves, the trees and the scope
  // (hooks/useTitleSequence.js).
  const { revealing, entered, setEntered, leavesFallen, setLeavesFallen, skyGone, returning, treesUp, setTreesUp, scopeOn, setScopeOn, returnToTitle, startFromTitle } = useTitleSequence();

  // Switching the scope off with its power light also sends it away, and
  // the categories (Sources, Shaping, Effects) take over its space:
  //   1. the scope switches off like a TV;
  //   2. it slides out to the right while, at the same time, Shaping and
  //      Effects slide straight across (keeping their height and size) to
  //      where their columns will be; then all three zoom to fill their
  //      columns (seven eighths of the width, side by side);
  //   3. a glowing button slides in, in the middle of the free eighth.
  // Its press runs it all backwards: the button slides out, the categories
  // zoom back to their stacked size and height while staying in their
  // columns, then slide home across as the scope slides back in, and the
  // scope switches on.
  // scopePlace: "in" | "leaving" (scope sliding out) | "spreading"
  // (categories moving out) | "away" (button showing) | "recalling" (button
  // sliding out) | "returning" (categories shrinking) | "arriving"
  // (categories sliding home, scope sliding in).
  const [scopePlace, setScopePlace] = useState("in");
  const scopeTimers = useRef([]);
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

  const groupRects = () => new Map([...(groupColumnRef.current?.querySelectorAll(":scope > .section-group") ?? [])].map((group) => [group, group.getBoundingClientRect()]));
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
    column.querySelectorAll(":scope > .section-group").forEach((group) => {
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
    // Drums play a dedicated recipe (lib/drumPatches), which sets their
    // oscillators, envelope, voice, filter, noise, drive and tone, ring,
    // reverb, OTT, object and modulation, so the general roll below skips
    // those for drums and only rolls what the recipe leaves alone
    // (bitcrush, delay and chorus amounts, the sampler's region).
    const drum = drumRecipe(type, mode);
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
    // Each entry is made only when picked, so only its own chances roll.
    const byType = {
      lead: () => ({
        oscOn: [true, true, chance(0.75), chance(0.28), chance(0.16)],
        waves: ["saw", "square", "triangle"],
        octave: (index) => randInt(index === 2 ? -1 : 0, index >= 3 ? 2 : 1),
        gain: (index) => rand(index >= 3 ? 0.04 : 0.12, mode === "clean" ? 0.32 : 0.46, 2),
        attack: [0.003, 0.055, 3], decay: [0.05, 0.32, 3], sustain: [0.42, 0.92, 2], release: [0.08, 0.62, 2],
        filter: ["lowpass", "bandpass"], cutoff: [1800, 11500], resonance: [0.4, 8.5], envelope: [600, 7200],
        lfoTargets: ["off", "pitch", "filter"], lfoRate: [0.12, 6],
        effectBias: { noise: 0, chorus: 0.1, delay: 0.08, bitcrush: 0, ring: 0, reverb: 0 },
      }),
      pad: () => ({
        oscOn: [true, true, true, chance(0.72), chance(0.42)],
        waves: ["sine", "saw", "triangle"],
        octave: (index) => randInt(index === 0 ? -1 : 0, index >= 3 ? 2 : 1),
        gain: (index) => rand(index >= 3 ? 0.03 : 0.08, mode === "clean" ? 0.26 : 0.34, 2),
        attack: [0.22, 1, 3], decay: [0.24, 1, 3], sustain: [0.66, 1, 2], release: [0.75, 2, 2],
        filter: ["lowpass"], cutoff: [650, 6200], resonance: [0.2, 4.2], envelope: [-700, 2600],
        lfoTargets: ["filter", "pitch"], lfoRate: [0.05, 1.2],
        effectBias: { noise: -0.12, chorus: 0.28, delay: 0.1, bitcrush: -0.2, ring: -0.22, reverb: 0.34 },
      }),
      bass: () => ({
        oscOn: [true, true, chance(0.46), false, false],
        waves: ["sine", "saw", "square", "triangle"],
        octave: (index) => randInt(index === 0 ? -2 : -1, index === 2 ? 0 : -1),
        gain: (index) => rand(index === 0 ? 0.18 : 0.08, mode === "clean" ? 0.34 : 0.5, 2),
        attack: [0.001, 0.035, 3], decay: [0.04, 0.28, 3], sustain: [0.35, 0.82, 2], release: [0.04, 0.32, 2],
        filter: ["lowpass"], cutoff: [180, 2800], resonance: [0.2, 6], envelope: [0, 4800],
        lfoTargets: ["off", "filter"], lfoRate: [0.08, 4],
        effectBias: { noise: -0.18, chorus: -0.18, delay: -0.28, bitcrush: 0.03, ring: -0.08, reverb: -0.3 },
      }),
      pluck: () => ({
        oscOn: [true, true, chance(0.38), false, false],
        waves: ["saw", "square", "triangle"],
        octave: (index) => randInt(index === 2 ? -1 : 0, 1),
        gain: (index) => rand(index >= 2 ? 0.05 : 0.1, mode === "clean" ? 0.3 : 0.42, 2),
        attack: [0.001, 0.018, 3], decay: [0.04, 0.22, 3], sustain: [0.02, 0.28, 2], release: [0.04, 0.34, 2],
        filter: ["lowpass", "bandpass"], cutoff: [900, 9400], resonance: [0.8, 10], envelope: [1200, 8000],
        lfoTargets: ["off", "filter"], lfoRate: [0.12, 5],
        effectBias: { noise: -0.06, chorus: -0.08, delay: 0.18, bitcrush: 0.04, ring: -0.04, reverb: -0.06 },
      }),
      kick: () => ({
        oscOn: [true, chance(0.25), false, false, false],
        waves: ["sine", "triangle"],
        octave: (index) => (index === 0 ? -2 : -1),
        gain: (index) => rand(index === 0 ? 0.34 : 0.06, index === 0 ? 0.62 : 0.18, 2),
        attack: [0.001, 0.006, 3], decay: [0.08, 0.28, 3], sustain: [0, 0.08, 2], release: [0.03, 0.16, 2],
        filter: ["lowpass"], cutoff: [90, 1200], resonance: [0.2, 5.5], envelope: [-1200, 1800],
        lfoTargets: ["pitch", "off"], lfoRate: [6, 12],
        effectBias: { noise: 0.12, chorus: -0.46, delay: -0.42, bitcrush: 0.04, ring: -0.24, reverb: -0.28 },
      }),
      snare: () => ({
        oscOn: [true, chance(0.42), false, false, false],
        waves: ["triangle", "square", "saw"],
        octave: () => randInt(-1, 0),
        gain: (index) => rand(index === 0 ? 0.06 : 0.03, 0.22, 2),
        attack: [0.001, 0.006, 3], decay: [0.045, 0.16, 3], sustain: [0, 0.08, 2], release: [0.035, 0.16, 2],
        filter: ["bandpass", "highpass"], cutoff: [1600, 7600], resonance: [0.8, 8.5], envelope: [-900, 2400],
        lfoTargets: ["off", "filter"], lfoRate: [0.2, 8],
        effectBias: { noise: 0.26, chorus: -0.28, delay: -0.2, bitcrush: 0.08, ring: 0.04, reverb: 0.08 },
      }),
      clap: () => ({
        oscOn: [chance(0.34), false, false, false, false],
        waves: ["square", "saw", "triangle"],
        octave: () => randInt(0, 1),
        gain: () => rand(0.02, 0.1, 2),
        attack: [0.001, 0.005, 3], decay: [0.025, 0.1, 3], sustain: [0, 0.04, 2], release: [0.055, 0.22, 2],
        filter: ["highpass", "bandpass"], cutoff: [2600, 10500], resonance: [0.7, 9.5], envelope: [-700, 2600],
        lfoTargets: ["off"], lfoRate: [0.1, 2],
        effectBias: { noise: 0.34, chorus: -0.28, delay: -0.12, bitcrush: 0.06, ring: -0.08, reverb: 0.18 },
      }),
      hat: () => ({
        oscOn: [chance(0.22), false, false, false, false],
        waves: ["square", "saw"],
        octave: () => randInt(1, 2),
        gain: () => rand(0.02, 0.12, 2),
        attack: [0.001, 0.006, 3], decay: [0.025, 0.11, 3], sustain: [0, 0.04, 2], release: [0.025, 0.14, 2],
        filter: ["highpass", "bandpass"], cutoff: [4500, 12000], resonance: [0.6, 11], envelope: [-400, 2200],
        lfoTargets: ["off"], lfoRate: [0.1, 2],
        effectBias: { noise: 0.46, chorus: -0.34, delay: -0.22, bitcrush: 0.1, ring: 0.12, reverb: -0.08 },
      }),
      cymbal: () => ({
        oscOn: [chance(0.42), chance(0.24), false, false, false],
        waves: ["square", "saw", "triangle"],
        octave: () => randInt(1, 2),
        gain: () => rand(0.03, 0.14, 2),
        attack: [0.001, 0.018, 3], decay: [0.35, 1, 3], sustain: [0, 0.16, 2], release: [0.55, 2, 2],
        filter: ["highpass", "bandpass"], cutoff: [3200, 11000], resonance: [0.4, 10], envelope: [-600, 2600],
        lfoTargets: ["off", "filter"], lfoRate: [0.05, 3],
        effectBias: { noise: 0.48, chorus: 0.06, delay: -0.08, bitcrush: 0.08, ring: 0.22, reverb: 0.26 },
      }),
      tom: () => ({
        oscOn: [true, chance(0.34), false, false, false],
        waves: ["sine", "triangle", "square"],
        octave: (index) => (index === 0 ? randInt(-1, 0) : randInt(0, 1)),
        gain: (index) => rand(index === 0 ? 0.2 : 0.04, index === 0 ? 0.48 : 0.18, 2),
        attack: [0.001, 0.012, 3], decay: [0.12, 0.46, 3], sustain: [0, 0.18, 2], release: [0.08, 0.4, 2],
        filter: ["lowpass", "bandpass"], cutoff: [220, 3600], resonance: [0.3, 6.8], envelope: [-1600, 2400],
        lfoTargets: ["pitch", "off"], lfoRate: [3, 10],
        effectBias: { noise: 0.06, chorus: -0.36, delay: -0.2, bitcrush: 0.06, ring: -0.1, reverb: 0.02 },
      }),
      rim: () => ({
        oscOn: [true, chance(0.28), false, false, false],
        waves: ["square", "triangle"],
        octave: () => randInt(0, 1),
        gain: () => rand(0.07, 0.24, 2),
        attack: [0.001, 0.006, 3], decay: [0.025, 0.1, 3], sustain: [0, 0.04, 2], release: [0.025, 0.16, 2],
        filter: ["bandpass", "highpass"], cutoff: [900, 5200], resonance: [2.5, 12], envelope: [-1200, 1800],
        lfoTargets: ["off"], lfoRate: [0.1, 2],
        effectBias: { noise: 0.12, chorus: -0.34, delay: -0.18, bitcrush: 0.18, ring: 0.12, reverb: -0.06 },
      }),
      perc: () => ({
        oscOn: [true, chance(0.38), chance(0.18), false, false],
        waves: ["sine", "triangle", "square", "saw"],
        octave: (index) => randInt(index === 0 ? -1 : 0, 1),
        gain: (index) => rand(index === 0 ? 0.1 : 0.04, 0.32, 2),
        attack: [0.001, 0.014, 3], decay: [0.045, 0.24, 3], sustain: [0, 0.18, 2], release: [0.04, 0.28, 2],
        filter: ["lowpass", "bandpass", "highpass"], cutoff: [280, 8500], resonance: [0.4, 9], envelope: [-1800, 4200],
        lfoTargets: ["off", "pitch", "filter"], lfoRate: [0.2, 9],
        effectBias: { noise: 0.16, chorus: -0.18, delay: -0.04, bitcrush: 0.18, ring: 0.12, reverb: 0.02 },
      }),
    };

    const profiles = {
      clean: () => ({
        oscOn: [true, true, chance(0.45), false, false],
        noise: chance(0.25), chorus: chance(0.65), delay: chance(0.35), bitcrush: chance(0.08), ring: chance(0.08), reverb: chance(0.35),
        driveMax: 0.16, crushMax: 0.18, ringMax: 0.18, delayMax: 0.22, reverbMax: 0.18,
      }),
      balanced: () => ({
        oscOn: [true, true, chance(0.8), chance(0.38), chance(0.22)],
        noise: chance(0.55), chorus: chance(0.65), delay: chance(0.55), bitcrush: chance(0.3), ring: chance(0.28), reverb: chance(0.55),
        driveMax: 0.42, crushMax: 0.48, ringMax: 0.38, delayMax: 0.38, reverbMax: 0.28,
      }),
      industrial: () => ({
        oscOn: [true, true, true, chance(0.72), chance(0.52)],
        noise: chance(0.78), chorus: chance(0.38), delay: chance(0.48), bitcrush: chance(0.62), ring: chance(0.55), reverb: chance(0.62),
        driveMax: 0.82, crushMax: 0.74, ringMax: 0.62, delayMax: 0.42, reverbMax: 0.36,
      }),
    };

    const profile = (profiles[mode] || profiles.balanced)();
    const typeProfile = (byType[type] || byType.lead)();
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
    if (!drum && !isLocked("group-oscillators")) {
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
    if (!drum && !isLocked("group-filter")) {
      const formantChance = ["hollow", "dreamy", "glassy"].includes(character) ? 0.18 : 0.04;
      const combChance = character === "metallic" ? 0.2 : 0.03;
      const filterRoll = Math.random();
      const specialFilter = isPercussiveType && type !== "perc" ? null : filterRoll < formantChance ? "formant" : filterRoll < formantChance + combChance ? "comb" : null;
      // Hollow's bandpass never on a bass, which it would leave thin.
      const forced = type === "bass" ? null : characterProfile.forceFilter;
      nextFilterType = specialFilter || pick(forced || typeProfile.filter);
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
    if (!drum) setIfUnlocked(setFilterDrive, chance(filterDriveChance) ? rand(0.1, 0.4 + 0.3 * (wildness - 1), 2) : 0, "group-texture");

    if (!drum) {
      setIfUnlocked(setAttack, clamp(rand(...typeProfile.attack) * transientProfile.attack, 0.001, 1), "group-envelope");
      // Decay reaches 4 s (the control's range), for slow pads and smears.
      setIfUnlocked(setDecay, clamp(rand(...typeProfile.decay) * transientProfile.decay, 0.001, 4), "group-envelope");
      setIfUnlocked(setSustain, clamp(rand(...typeProfile.sustain) * transientProfile.sustain, 0, 1), "group-envelope");
      setIfUnlocked(setRelease, clamp(rand(...typeProfile.release) * transientProfile.release, 0.01, 2), "group-envelope");
    }

    // Guard against piercing sounds: pitched types don't get a narrow
    // bandpass up high (thin and whistly), and resonance shrinks as the
    // cutoff rises, since a resonant peak at 5-10 kHz is where ears hurt.
    const thinBandpass = !isPercussiveType && nextFilterType === "bandpass";
    const rolledCutoff = randInt(Math.min(...scaledCutoff), Math.max(...scaledCutoff));
    const nextCutoff = isLocked("group-filter") ? filterCutoff : thinBandpass ? Math.min(rolledCutoff, 2800) : rolledCutoff;
    if (!drum) setIfUnlocked(setFilterCutoff, nextCutoff, "group-filter");
    if (!drum) setIfUnlocked(setFilterResonance, clamp(rand(typeProfile.resonance[0], mode === "clean" ? Math.min(typeProfile.resonance[1], 4.8) : typeProfile.resonance[1], 1) + characterProfile.resonanceAdd, 0.1, maxResonanceAt(nextCutoff)), "group-filter");

    const allowedMotionTargets = motionProfile.targets.filter((target) => typeProfile.lfoTargets.includes(target) || target === "off");
    const nextTarget = pick(allowedMotionTargets.length > 0 ? allowedMotionTargets : ["off"]);
    const rolledLfoRate = rand(Math.max(typeProfile.lfoRate[0], motionProfile.rate[0]), motionProfile.rate[1], 2);
    const rolledLfoDepth = nextTarget === "pitch" ? randInt(...motionProfile.pitchDepth) : randInt(...motionProfile.filterDepth);

    const noiseLocked = isLocked("group-noise");
    if (!drum && !noiseLocked) setNoiseEnabled(effectOn.noise);
    if (!isLocked("group-chorus")) setChorusEnabled(effectOn.chorus);
    if (!isLocked("group-delay")) setDelayEnabled(effectOn.delay);
    if (!isLocked("group-crush")) setBitcrushEnabled(effectOn.bitcrush);
    if (!isLocked("group-ring")) setRingModEnabled(effectOn.ring);
    if (!isLocked("group-reverb")) setReverbEnabled(effectOn.reverb);

    const noiseHeavyType = noiseHeavyTypes.includes(type);
    const noiseMin = type === "snare" || type === "clap" ? 0.012 : noiseHeavyType ? 0.05 : 0.002;
    const noiseMax = type === "snare" || type === "clap" ? 0.052 : noiseHeavyType ? 0.16 : mode === "industrial" || character === "gritty" ? 0.032 : 0.018;
    if (!drum && !noiseLocked) {
      setNoiseLevel(effectOn.noise ? rand(noiseMin * transientProfile.noiseScale, noiseMax * transientProfile.noiseScale, 3) : 0);
      // Each type has its noise color, and snares and claps get a snap.
      const color = getTypeNoiseColor(type, nextCutoff);
      setNoiseFilterType(color.noiseFilterType);
      setNoiseColor(color.noiseColor);
      setNoiseResonance(color.noiseResonance);
      setNoiseSnap(getTypeNoiseSnap(type));
      // Plucks and short sounds sometimes get noise that fades before the
      // note does; everything else lasts as long as the note. (Drum
      // recipes, below, set their own.)
      setNoiseDecay(type === "pluck" || transient === "click" || transient === "snap" ? (chance(0.5) ? rand(0.02, 0.25, 3) : 0) : 0);
    }
    if (!drum) setIfUnlocked(setDrive, clamp(rand(type === "kick" ? 0.08 : mode === "industrial" ? 0.18 : 0, profile.driveMax, 2) + characterProfile.driveAdd, 0, 1), "group-texture");
    if (!drum && !isLocked("group-texture")) {
      setDriveEnabled(chance(0.9));
      setDistortionType(characterProfile.distortion ? pick(characterProfile.distortion) : mode === "clean" ? pick(["softClip", "asymmetric"]) : pick(distortionTypes));
    }

    setIfUnlocked(setChorusMix, effectOn.chorus ? rand(...spaceProfile.chorusMix, 2) : 0, "group-chorus");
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
    // Any of the control's ratios (0.5 to 8 times the note).
    setIfUnlocked(setRingModRatio, pick(ringRatios), "group-ring");
    setIfUnlocked(setRingModMix, effectOn.ring ? rand(0.04, profile.ringMax, 2) : 0, "group-ring");
    const nextToneCutoff = clamp(Math.round(randInt(type === "bass" || type === "kick" ? 800 : mode === "industrial" ? 1200 : 2800, 12000) * characterProfile.toneScale), 400, 16000);
    if (!drum) setIfUnlocked(setToneCutoff, nextToneCutoff, "group-texture");

    if (!drum) setIfUnlocked(setToneResonance, Math.min(rand(0.2, mode === "industrial" ? 6.5 : 4.2, 1), maxResonanceAt(nextToneCutoff)), "group-texture");

    setIfUnlocked(setReverbDecay, rand(...spaceProfile.reverbDecay, 2), "group-reverb");
    setIfUnlocked(setReverbMix, effectOn.reverb ? rand(...spaceProfile.reverbMix, 2) : 0, "group-reverb");

    if (!drum && !isLocked("group-voice")) {
      const monoRoll = Math.random();
      const monoChance = type === "bass" ? 0.4 : type === "lead" ? 0.3 : type === "pluck" ? 0.1 : 0;
      setVoiceMode(monoRoll < monoChance * 0.6 ? "legato" : monoRoll < monoChance ? "mono" : "poly");
      setGlideTime(rand(0.03, mode === "industrial" ? 0.35 : 0.22, 3));
    }

    // The struck object joins now and then: about one pluck in eight, and
    // one other pitched sound in twenty (drums get theirs from the recipe).
    if (!drum && !isLocked("group-object")) {
      const objectChance = type === "pluck" ? 0.12 : 0.05;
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

    if (!drum && !isLocked("group-ott")) {
      const ottChance = { clean: 0.08, balanced: 0.3, industrial: 0.55 }[mode] ?? 0.3;
      setOttEnabled(chance(ottChance));
      setOttDepth(rand(0.3, mode === "clean" ? 0.5 : 0.9, 2));
    }

    // Modulators follow the categories the way the old LFO and shapers did:
    // motion sets how often shapes appear and how fast loops run, transient
    // stretches one-shots, quality sets intensity. Routes from the built-in
    // sources (velocity, key track, random) are kept.
    if (!drum && !isLocked("group-modulators") && !isLocked("group-routing")) {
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
      // The motion LFO (lfo1, made first when there is one) runs free for
      // vibrato and gentle drifts, at the speed rolled for it whatever the
      // tempo; pitch wobbles mostly restart with each note, and leads and
      // pads often swell in. Pulse, wobble and chaotic motion stay on the beat.
      const motionLfoFree = nextTarget !== "off" && rolledLfoDepth > 0 && (nextTarget === "pitch" || ["still", "subtle", "vibrato"].includes(motion));
      if (motionLfoFree) {
        generated = {
          ...generated,
          modulators: generated.modulators.map((modulator) =>
            modulator.id === "lfo1"
              ? {
                  ...modulator,
                  free: true,
                  rate: clamp(rolledLfoRate, freeLfoRange[0], freeLfoRange[1]),
                  retrigger: nextTarget === "pitch" && chance(0.7),
                  fade: nextTarget === "pitch" && ["lead", "pad"].includes(type) && chance(0.6) ? rand(0.1, 0.6, 2) : 0,
                }
              : modulator
          ),
        };
      }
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

    // Drums: their recipe.
    if (drum) applyDrumRecipe(drum, setters, isLocked);

    // Something has to sound. The layers above (or the recipe) always give
    // an oscillator or noise, but a switched-off Sources group, or an
    // Oscillators switch that's off when the sound leans on them, would
    // silence it; those switches come back on.
    if (!sourcesEnabled) setSourcesEnabled(true);
    const noiseCarries = !isLocked("group-noise") ? (drum ? drum.noise.enabled : effectOn.noise) : noiseEnabled;
    if (!oscillatorsEnabled && !noiseCarries && !isLocked("group-oscillators")) setOscillatorsEnabled(true);
  }

  // Chaos: anything goes. Every unlocked setting is rolled evenly across its
  // whole range: switches 50/50, choices equally likely, and frequencies,
  // rates and times spread on a log scale (so each octave or doubling is
  // equally likely, rather than mostly highs). Two guards stay on: at least
  // one source loud enough to hear, and resonance capped at high cutoffs to
  // protect ears. Nothing is rolled that would be thrown away (rates that
  // the tempo sync replaces, modulators left switched off).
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
    const nextNoiseLevel = noiseFree ? round(uniform(0, 0.3), 3) : noiseLevel;
    if (noiseFree) {
      setNoiseEnabled(nextNoise);
      setNoiseLevel(nextNoiseLevel);
      setNoiseFilterType(pick(noiseFilterTypes)[0]);
      setNoiseColor(Math.round(logUniform(100, 12000)));
      setNoiseResonance(round(uniform(0.1, 10), 1));
      setNoiseSnap(pick(noiseSnaps)[0]);
      // Half last the note; half fade on their own, from a click to 4 s.
      setNoiseDecay(coin() ? 0 : round(logUniform(0.005, 4), 3));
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

    // At least one source loud enough to hear: an oscillator, noise, the
    // object or the sample at a level that carries (a source turned almost
    // all the way down doesn't count). If none, turn on an unlocked
    // oscillator at a clear level (and the Oscillators switch), or else
    // noise. The Sources group is switched on too, if it was off.
    const oscillatorsSound = oscillatorsEnabled && nextOscillators.some((osc) => osc.enabled && osc.gain >= 0.1);
    const noiseSounds = nextNoise && nextNoiseLevel >= 0.03;
    const objectSounds = nextModal.enabled && nextModal.level >= 0.2;
    if (!sourcesEnabled || (!oscillatorsSound && !noiseSounds && !objectSounds && !sampleSounds)) {
      const free = nextOscillators.filter((osc) => oscillatorsFree && !isLocked(`osc-${osc.id}`));
      let fixed = false;
      if (!oscillatorsSound && !noiseSounds && !objectSounds && !sampleSounds) {
        if (free.length) {
          const chosen = pick(free).id;
          nextOscillators = nextOscillators.map((osc) => (osc.id === chosen ? { ...osc, added: true, enabled: true, gain: Math.max(osc.gain, 0.3) } : osc));
          setOscillatorsEnabled(true);
          fixed = true;
        } else if (noiseFree) {
          setNoiseEnabled(true);
          setNoiseLevel(Math.max(nextNoiseLevel, 0.08));
          fixed = true;
        }
      }
      if (!sourcesEnabled && (fixed || oscillatorsSound || noiseSounds || objectSounds || sampleSounds)) setSourcesEnabled(true);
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
      setDecay(round(logUniform(0.001, 4), 3));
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
      // sources alike, to any target the patch has: the whole voice, the
      // filters, sources, effects, single oscillators and other
      // modulators' speed and depth (never their own), a third of them
      // scaled by a via. If that's more than the route limit, a random
      // subset is kept; any that would loop are dropped.
      let next = { modulators: [], routes: [] };
      const routeSources = [];
      const addRoutes = (id) => routeSources.push(id);
      for (let i = randInt(0, maxLfos); i > 0; i--) {
        const id = nextModulatorId(next.modulators, "lfo");
        const wave = pick(lfoWaves).id;
        next.modulators.push(
          createLfo(id, {
            polarity: coin() ? "bipolar" : "unipolar",
            wave,
            shape: wave === "custom" ? randomWaveShape({ jagged: coin() }) : buildPreset(wave),
            sync: true,
            division: pick(divisions),
            // Synced or free (any speed from 0.05 to 20 Hz), restarting with
            // each note or not, swelling in or not.
            free: coin(),
            rate: round(logUniform(freeLfoRange[0], freeLfoRange[1]), 2),
            retrigger: coin(),
            fade: coin() ? 0 : round(logUniform(0.01, 4), 2),
          })
        );
        addRoutes(id);
      }
      for (let i = randInt(0, maxEnvelopes); i > 0; i--) {
        const id = nextModulatorId(next.modulators, "env");
        next.modulators.push(
          createEnvelope(id, {
            polarity: coin() ? "bipolar" : "unipolar",
            style: coin() ? "adsr" : "curve",
            attack: round(logUniform(0.001, 4), 3),
            decay: round(logUniform(0.001, 4), 3),
            sustain: round(uniform(0, 1), 2),
            release: round(logUniform(0.01, 6), 2),
            shape: randomWaveShape({ jagged: coin() }),
            sync: true,
            division: pick(divisions),
          })
        );
        addRoutes(id);
      }
      builtinSources.forEach((source) => addRoutes(source.id));
      const targetIds = listModTargets({ oscillators: nextOscillators, modulators: next.modulators }).flatMap((group) => group.targets.map((target) => target.id));
      const viaIds = [...next.modulators.map((modulator) => modulator.id), ...builtinSources.map((source) => source.id)];
      routeSources.forEach((id) => {
        for (let i = randInt(0, 2); i > 0; i--) {
          const choices = targetIds.filter((targetId) => getModTarget(targetId)?.modulator !== id);
          const target = getModTarget(pick(choices));
          const via = Math.random() < 1 / 3 ? pick(viaIds.filter((viaId) => viaId !== id)) : null;
          next.routes.push({ source: id, target: target.id, amount: round(uniform(-target.range, target.range), target.decimals), ...(via ? { via } : {}) });
        }
      });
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
      // Its rate follows the BPM (the division); a free rate would be ignored.
      setChorusSync(true);
      setChorusDivision(pick(divisions));
      setChorusDepthMs(round(uniform(0, 18), 1));
    }
    if (unlocked("group-delay")) {
      setDelayEnabled(coin());
      // Its time follows the BPM (the division); a free time would be ignored.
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

  function getLimiter() {
    return masterBusRef.current?.limiter ?? null;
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
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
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
        const calibration = await measureLevelCalibration();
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

  // Loads a saved patch of any version (lib/patchFile.js reads it), as one
  // undoable step, after the sound playing now has stopped.
  function applyImportedPatch(json, { sampleId = null } = {}) {
    if (!json || typeof json !== "object") return;
    cutAllSound();
    checkpoint();
    setPatch(readPatch(json, { sampleId }));
  }

  // The sampler's recording as a wav, if one is loaded and used.
  function getSampleWav() {
    const audio = getSampleAudio(sample.sampleId);
    if (!audio) return null;
    const buffer = new AudioBuffer({ length: audio.channels[0].length, numberOfChannels: audio.channels.length, sampleRate: audio.sampleRate });
    audio.channels.forEach((channel, c) => buffer.copyToChannel(channel, c));
    return audioBufferToWav(buffer);
  }

  // Save patch: the patch file, or a zip with the sampler's recording.
  async function downloadPatchJson() {
    const { blob, fileName } = await buildPatchDownload({ json: getPatchJson(), sampleWav: getSampleWav(), safeName: sanitizeFileName(patchName) });
    downloadFile(blob, fileName);
  }

  // Import patch (lib/patchFile.js reads the file). A file that can't be
  // read leaves the sound as it was and says why in the File menu.
  async function handleImportPatchFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileError("");
    try {
      const { json, sampleId } = await readPatchFile(file, { loadSample: (wav) => loadSampleFile(wav, getAudioContext()) });
      applyImportedPatch(json, { sampleId });
    } catch (error) {
      setFileError(error instanceof Error && error.message.startsWith("That ") ? error.message : "That file couldn't be imported.");
      setFileMenuOpen(true);
    } finally {
      event.target.value = "";
    }
  }

  // Export for Logic (audio/logicExport.js builds the pack), with progress
  // on the button and a message in the File menu if it fails.
  async function exportLogicSamplerPack() {
    if (isExporting) return;
    setFileError("");
    setIsExporting(true);
    setExportProgress(0);
    try {
      const { blob, fileName } = await buildLogicPack({
        sound,
        patchName,
        release,
        patchJson: getPatchJson(),
        sampleWav: getSampleWav(),
        render: (frequency, seconds, noteOff) => renderSampleOffline(frequency, seconds, { noteOff }),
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
          : modulation.routes.map((route) => `${getSourceInfo(route.source, modulation.modulators)?.label} → ${modTargetLabel(route.target, oscillators)}`).join(" · ")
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

        {/* Math mode shows in the scope's column, so the column comes back
            for it even while the scope is away. */}
        <div className={`workspace ${["spreading", "away", "recalling"].includes(scopePlace) && !mathOpen ? "scope-away" : ""}`} ref={workspaceRef}>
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
            <div ref={scopeHolderRef} className={`scope-holder ${["leaving", "spreading", "away", "recalling", "returning"].includes(scopePlace) ? "is-out" : ""}`} hidden={mathOpen} inert={scopePlace === "in" ? undefined : true}>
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
