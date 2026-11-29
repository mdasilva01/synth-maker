// Reading and writing patch files (see App: Save patch, Import patch).

import JSZip from "jszip";
import { clamp } from "./helpers.js";
import { sanitizeModal } from "./modal.js";
import { divisionSeconds, readModulation, sanitizeModulation } from "./modulation.js";
import { noteLengths, characterOptions, distortionTypes, filter2Types, filterTypes, fmRatios, initialOscillators, initialPatchState, motionOptions, noiseFilterTypes, noiseSnaps, spaceOptions, synthTypeOptions, voiceModes, waveTypes } from "./patchDefaults.js";
import { getSample, sanitizeSample } from "./sampleTables.js";
import { delayDivisions, nearestDivision, sanitizeShape, shaperDivisions } from "./shapes.js";
import { soundVersion, upgradeSound } from "./upgrade.js";
import { builtInTables } from "./wavetables.js";

// A patch's sampler settings pointed at audio that came with it (or left
// naming audio that isn't loaded, so the panel can ask for it).
export function withSampleAudio(settings, sampleId) {
  const recording = getSample(sampleId);
  if (!recording) return settings;
  return { ...settings, sampleId, sampleName: settings.sampleName || recording.name, sampleSeconds: recording.seconds, end: Math.min(settings.end || recording.seconds, recording.seconds) };
}

const legacySpaceIds = { cavern: "wide" };

function getValidOption(options, value, fallback) {
  return options.some((option) => option.id === value) ? value : fallback;
}

// Reads a saved patch of any version into the patch store's settings.
// Every value is checked on its own: missing or non-numbers take the
// default, numbers out of range are pulled to the nearest edge, unknown
// names fall back to a safe choice. Older patches then go through
// upgradeSound, which turns settings that used to be hidden into today's
// controls. `sampleId` names audio that came with the patch (from its zip).
export function readPatch(json, { sampleId = null } = {}) {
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
        semi: Math.round(num(imported.semi, 0, -24, 24)),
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
    noteLength: noteLengths.includes(importedVoice.length) ? importedVoice.length : "key",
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
  return {
    ...Object.fromEntries(Object.keys(initialPatchState).map((key) => [key, upgraded[key]])),
    // Morph fields only matter to upgradeSound.
    oscillators: upgraded.oscillators.map(({ morph, morphType, morphWave, ...osc }) => osc), // eslint-disable-line no-unused-vars
    modulation: sanitizeModulation(upgraded.modulation),
  };
}

// What Save patch writes: the patch as JSON, or, when the sampler has a
// recording, a zip of the patch and the recording as a WAV (Import reads
// either). Returns { blob, fileName }.
export async function buildPatchDownload({ json, sampleWav = null, safeName }) {
  const text = JSON.stringify(json, null, 2);
  if (!sampleWav) return { blob: new Blob([text], { type: "application/json" }), fileName: `${safeName}.json` };
  const zip = new JSZip();
  zip.file(`${safeName}_patch.json`, text);
  zip.file(`${safeName}_sample.wav`, sampleWav);
  return { blob: await zip.generateAsync({ type: "blob" }), fileName: `${safeName}.zip` };
}

// Reads what Import patch was given: a patch file, or a zip with one (a
// saved patch with its sample, or a Logic pack). Returns { json, sampleId }
// with the sample loaded through `loadSample(file)` (null if there is
// none). A file that can't be read throws an Error whose message says why,
// starting "That ", for the File menu.
export async function readPatchFile(file, { loadSample }) {
  const isZip = file.name.toLowerCase().endsWith(".zip");
  let zip;
  try {
    zip = isZip ? await JSZip.loadAsync(await file.arrayBuffer()) : null;
  } catch {
    throw new Error("That zip couldn't be opened.");
  }
  const entries = zip ? Object.values(zip.files).filter((entry) => !entry.dir) : [];
  const patchFile = zip
    ? entries.find((entry) => entry.name.toLowerCase().endsWith("_patch.json")) ?? entries.find((entry) => entry.name.toLowerCase().endsWith(".json"))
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
    sampleId = await loadSample(blob).catch(() => null);
  }
  return { json, sampleId };
}
