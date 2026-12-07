// The patch format: what Keep, Save patch, Import patch and the Logic export
// store a sound as. writePatch and readPatch are its two halves and list the
// same fields, exactly the settings the engine plays (patchFile.test.js
// checks every sound survives the trip). Every number's range comes from
// lib/ranges.js, the same one its control uses.
//
// The file, version 5:
//   { version, name, sections, randomizer, oscillators (8), envelope,
//     voice, filter, noise, object, modulation, effects }

import JSZip from "jszip";
import { inRange, ranges } from "./ranges.js";
import { sanitizeModal } from "./modal.js";
import { sanitizeModulation } from "./modulation.js";
import {
  characterOptions,
  distortionTypes,
  filter2Types,
  filterTypes,
  fmRatios,
  initialOscillators,
  initialPatchState,
  motionOptions,
  noiseFilterTypes,
  noiseSnaps,
  noteLengths,
  ringRatios,
  qualityOptions,
  synthTypeOptions,
  voiceModes,
  waveTypes,
} from "./patchDefaults.js";
import { delayDivisions, sanitizeShape, shaperDivisions } from "./shapes.js";
import { soundVersion } from "./soundHelpers.js";
import { builtInTables } from "./wavetables.js";

const oscillatorFields = ["enabled", "added", "type", "wave", "octave", "semi", "detune", "gain", "pan", "unison", "unisonSpread", "skew", "mod", "fmIndex", "syncRatio", "modRatio", "table", "tablePosition"];

// The patch store's settings as a patch file's JSON.
export function writePatch(patch) {
  return {
    version: soundVersion,
    name: patch.patchName,
    // The group and section on/off switches.
    sections: {
      sources: patch.sourcesEnabled,
      oscillators: patch.oscillatorsEnabled,
      shaping: patch.shapingEnabled,
      voice: patch.voiceEnabled,
      filter: patch.filterSectionEnabled,
      modulation: patch.modulationEnabled,
      effects: patch.effectsEnabled,
    },
    randomizer: { type: patch.synthType, character: patch.synthCharacter, motion: patch.synthMotion, quality: patch.synthQuality },
    oscillators: patch.oscillators.map((osc) => Object.fromEntries(oscillatorFields.map((field) => [field, osc[field]]))),
    envelope: { attack: patch.attack, decay: patch.decay, sustain: patch.sustain, release: patch.release },
    voice: { mode: patch.voiceMode, glide: patch.glideTime, length: patch.noteLength ?? "key" },
    filter: {
      enabled: patch.filterEnabled,
      type: patch.filterType,
      cutoff: patch.filterCutoff,
      resonance: patch.filterResonance,
      keytrack: patch.filterKeytrack,
      drive: patch.filterDrive,
      vowel: patch.filterVowel,
      filter2: {
        enabled: patch.filter2Enabled,
        type: patch.filter2Type,
        cutoff: patch.filter2Cutoff,
        resonance: patch.filter2Resonance,
        keytrack: patch.filter2Keytrack,
        routing: patch.filter2Routing,
      },
    },
    noise: {
      enabled: patch.noiseEnabled,
      level: patch.noiseLevel,
      filterType: patch.noiseFilterType,
      color: patch.noiseColor,
      resonance: patch.noiseResonance,
      snap: patch.noiseSnap,
      decay: patch.noiseDecay,
    },
    object: patch.modal,
    modulation: { modulators: patch.modulation.modulators, routes: patch.modulation.routes },
    effects: {
      drive: { enabled: patch.driveEnabled, amount: patch.drive, type: patch.distortionType },
      tone: { cutoff: patch.toneCutoff, resonance: patch.toneResonance },
      bitcrush: { enabled: patch.bitcrushEnabled, bits: patch.bitcrushBits, amount: patch.bitcrushAmount },
      ringMod: { enabled: patch.ringModEnabled, ratio: patch.ringModRatio, mix: patch.ringModMix },
      chorus: { enabled: patch.chorusEnabled, mix: patch.chorusMix, depthMs: patch.chorusDepthMs, division: patch.chorusDivision },
      delay: { enabled: patch.delayEnabled, mix: patch.delayMix, feedback: patch.delayFeedback, division: patch.delayDivision },
      reverb: { enabled: patch.reverbEnabled, mix: patch.reverbMix, decay: patch.reverbDecay },
      ott: { enabled: patch.ottEnabled, depth: patch.ottDepth },
    },
  };
}

// A patch file's JSON as the patch store's settings. Only this version is
// read: anything else throws an Error whose message (starting "That ") says
// why, for the File menu. Within a patch, a missing or broken value takes the
// starting sound's, a number out of range is pulled to its nearest edge, and
// an unknown name takes the starting sound's choice.
export function readPatch(json) {
  if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error("That file isn't a Foliage patch.");
  if (json.version !== soundVersion) throw new Error(`That patch is from another version of Foliage (${json.version ?? "none"}); this one reads version ${soundVersion}.`);
  const start = initialPatchState;
  const sections = json.sections ?? {};
  const randomizer = json.randomizer ?? {};
  const envelope = json.envelope ?? {};
  const voice = json.voice ?? {};
  const filter = json.filter ?? {};
  const filter2 = filter.filter2 ?? {};
  const noise = json.noise ?? {};
  const effects = json.effects ?? {};
  const fx = (name) => effects[name] ?? {};
  const flag = (value, fallback) => (typeof value === "boolean" ? value : fallback);
  const pick = (list, value, fallback) => (list.includes(value) ? value : fallback);
  const option = (options, value, fallback) => pick(options.map((item) => item.id), value, fallback);
  const number = (key, value) => inRange(ranges[key], value, start[key]);

  return {
    patchName: typeof json.name === "string" && json.name.trim() ? json.name : start.patchName,
    sourcesEnabled: flag(sections.sources, true),
    oscillatorsEnabled: flag(sections.oscillators, true),
    shapingEnabled: flag(sections.shaping, true),
    voiceEnabled: flag(sections.voice, true),
    filterSectionEnabled: flag(sections.filter, true),
    modulationEnabled: flag(sections.modulation, true),
    effectsEnabled: flag(sections.effects, true),
    synthType: option(synthTypeOptions, randomizer.type, start.synthType),
    synthCharacter: option(characterOptions, randomizer.character, start.synthCharacter),
    synthMotion: option(motionOptions, randomizer.motion, start.synthMotion),
    synthQuality: option(qualityOptions, randomizer.quality, start.synthQuality),
    oscillators: initialOscillators.map((base, index) => {
      const osc = (Array.isArray(json.oscillators) && json.oscillators[index]) || {};
      const r = ranges.osc;
      const enabled = flag(osc.enabled, base.enabled);
      return {
        id: base.id,
        enabled,
        added: flag(osc.added, enabled),
        type: pick(waveTypes, osc.type, base.type),
        wave: sanitizeShape(osc.wave, undefined),
        octave: inRange(r.octave, osc.octave, base.octave),
        semi: inRange(r.semi, osc.semi, base.semi),
        detune: inRange(r.detune, osc.detune, base.detune),
        gain: inRange(r.gain, osc.gain, base.gain),
        pan: inRange(r.pan, osc.pan, base.pan),
        unison: inRange(r.unison, osc.unison, base.unison),
        unisonSpread: inRange(r.unisonSpread, osc.unisonSpread, base.unisonSpread),
        skew: inRange(r.skew, osc.skew, base.skew),
        mod: pick(["none", "fm", "sync"], osc.mod, base.mod),
        fmIndex: inRange(r.fmIndex, osc.fmIndex, base.fmIndex),
        syncRatio: inRange(r.syncRatio, osc.syncRatio, base.syncRatio),
        modRatio: pick(fmRatios, osc.modRatio, base.modRatio),
        table: pick(builtInTables.map((table) => table.id), osc.table, base.table),
        tablePosition: inRange(r.tablePosition, osc.tablePosition, base.tablePosition),
      };
    }),
    attack: number("attack", envelope.attack),
    decay: number("decay", envelope.decay),
    sustain: number("sustain", envelope.sustain),
    release: number("release", envelope.release),
    voiceMode: pick(voiceModes, voice.mode, start.voiceMode),
    glideTime: number("glideTime", voice.glide),
    noteLength: pick(noteLengths, voice.length, start.noteLength),
    filterEnabled: flag(filter.enabled, start.filterEnabled),
    filterType: pick(filterTypes, filter.type, start.filterType),
    filterCutoff: number("filterCutoff", filter.cutoff),
    filterResonance: number("filterResonance", filter.resonance),
    filterKeytrack: number("filterKeytrack", filter.keytrack),
    filterDrive: number("filterDrive", filter.drive),
    filterVowel: number("filterVowel", filter.vowel),
    filter2Enabled: flag(filter2.enabled, start.filter2Enabled),
    filter2Type: pick(filter2Types, filter2.type, start.filter2Type),
    filter2Cutoff: number("filter2Cutoff", filter2.cutoff),
    filter2Resonance: number("filter2Resonance", filter2.resonance),
    filter2Keytrack: number("filter2Keytrack", filter2.keytrack),
    filter2Routing: pick(["serial", "parallel"], filter2.routing, start.filter2Routing),
    noiseEnabled: flag(noise.enabled, start.noiseEnabled),
    noiseLevel: number("noiseLevel", noise.level),
    noiseFilterType: pick(noiseFilterTypes.map(([id]) => id), noise.filterType, start.noiseFilterType),
    noiseColor: number("noiseColor", noise.color),
    noiseResonance: number("noiseResonance", noise.resonance),
    noiseSnap: pick(noiseSnaps.map(([id]) => id), noise.snap, start.noiseSnap),
    noiseDecay: number("noiseDecay", noise.decay),
    modal: sanitizeModal(json.object),
    modulation: sanitizeModulation(json.modulation),
    driveEnabled: flag(fx("drive").enabled, start.driveEnabled),
    drive: number("drive", fx("drive").amount),
    distortionType: pick(distortionTypes, fx("drive").type, start.distortionType),
    toneCutoff: number("toneCutoff", fx("tone").cutoff),
    toneResonance: number("toneResonance", fx("tone").resonance),
    bitcrushEnabled: flag(fx("bitcrush").enabled, start.bitcrushEnabled),
    bitcrushBits: number("bitcrushBits", fx("bitcrush").bits),
    bitcrushAmount: number("bitcrushAmount", fx("bitcrush").amount),
    ringModEnabled: flag(fx("ringMod").enabled, start.ringModEnabled),
    ringModRatio: pick(ringRatios, fx("ringMod").ratio, start.ringModRatio),
    ringModMix: number("ringModMix", fx("ringMod").mix),
    chorusEnabled: flag(fx("chorus").enabled, start.chorusEnabled),
    chorusMix: number("chorusMix", fx("chorus").mix),
    chorusDepthMs: number("chorusDepthMs", fx("chorus").depthMs),
    chorusDivision: shaperDivisions[fx("chorus").division] ? fx("chorus").division : start.chorusDivision,
    delayEnabled: flag(fx("delay").enabled, start.delayEnabled),
    delayMix: number("delayMix", fx("delay").mix),
    delayFeedback: number("delayFeedback", fx("delay").feedback),
    delayDivision: pick(delayDivisions, fx("delay").division, start.delayDivision),
    reverbEnabled: flag(fx("reverb").enabled, start.reverbEnabled),
    reverbMix: number("reverbMix", fx("reverb").mix),
    reverbDecay: number("reverbDecay", fx("reverb").decay),
    ottEnabled: flag(fx("ott").enabled, start.ottEnabled),
    ottDepth: number("ottDepth", fx("ott").depth),
  };
}

// What Save patch downloads: the patch as JSON. Returns { blob, fileName }.
export function buildPatchDownload({ json, safeName }) {
  return { blob: new Blob([JSON.stringify(json, null, 2)], { type: "application/json" }), fileName: `${safeName}.json` };
}

// Reads what Import patch was given, a patch file or a zip with one in it,
// as the patch file's JSON (readPatch then checks it). A file that can't be
// read throws an Error whose message, starting "That ", says why.
export async function readPatchFile(file) {
  let text;
  if (file.name.toLowerCase().endsWith(".zip")) {
    let zip;
    try {
      zip = await JSZip.loadAsync(await file.arrayBuffer());
    } catch {
      throw new Error("That zip couldn't be opened.");
    }
    const entries = Object.values(zip.files).filter((entry) => !entry.dir);
    const patchEntry = entries.find((entry) => entry.name.toLowerCase().endsWith(".json"));
    if (!patchEntry) throw new Error("That zip has no patch in it.");
    text = await patchEntry.async("string");
  } else {
    text = await file.text();
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Foliage patch.");
  }
}
