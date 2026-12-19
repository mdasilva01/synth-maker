// Randomize as a pure function: the current patch and the axes in, the
// rolled changes out. It never touches the app; the caller applies the
// result (App does it with setPatch, as one undo step).
//
// What each axis means lives in profiles.js; this file is the procedure that
// rolls within them. Pass `random` (for example seededRandom(42), from
// rollKit.js) to roll the same sound every time.

import { clamp, pick, rand, randInt } from "../helpers.js";
import { maxNativeResonanceAt, resonanceFromNative } from "../resonance.js";
import {
  characterOptions,
  densityOptions,
  distortionTypes,
  motionOptions,
  qualityOptions,
  ringRatios,
  synthTypeOptions,
  fxTypes,
} from "../patchDefaults.js";
import { fxRecipe } from "../fxPatches.js";
import { applyDrumRecipe } from "../drumRecipe.js";
import { addFilterEnvelope, getTypeNoiseColor, getWidePan } from "../soundHelpers.js";
import { builtInTables } from "../wavetables.js";
import { createDefaultShapers, delayDivisions, nearestDivision, randomWaveShape, rollPresetShape, rollShaper } from "../shapes.js";
import { modalMaterials, modalShapes } from "../modal.js";
import { builtinSources, freeLfoRange, modulationFromRoll, sanitizeModulation } from "../modulation.js";
import { collectChanges, logRoll, pickWeighted, withRandom } from "./rollKit.js";
import { audibleRand } from "./audible.js";
import { clampChanges } from "../ranges.js";
import { keepLockedSettings } from "./settingLocks.js";
import {
  characterProfiles,
  densityProfiles,
  effectRanges,
  motionProfiles,
  perLayer,
  qualityProfiles,
  typeProfiles,
} from "./profiles.js";

// The chance of anything the profiles would otherwise rule out: every
// option keeps at least this much, so no sound is impossible.
const rare = 0.04;

// Frequencies, times, rates and ratios are drawn on a log scale (each
// doubling equally likely), as ears hear them; levels, mixes, cents and
// percentages stay even. A range that starts at 0 falls back to even.
const logRand = (min, max, decimals = 3) => (min > 0 && max > 0 ? logRoll(min, max, decimals) : rand(min, max, decimals));
const logInt = (min, max) => Math.round(logRand(min, max, 4));
const basicWaves = ["sine", "triangle", "saw", "square"];
const lfoTargetOptions = ["off", "pitch", "filter", "amp"];
const loopShapeOptions = ["sine", "triangle", "rampDown", "rampUp", "square", "gate", "random"];

// Options that sound nearly alike (data/sweep) share one weight between them.
const soundAlike = ["softClip", "asymmetric", "fuzz"];
function pickDistinct(options) {
  const alike = options.filter((option) => soundAlike.includes(option)).length;
  return pickWeighted(options, (option) => (soundAlike.includes(option) ? 1 / alike : 1));
}

// A quiet struck object under an FX recipe (metallic, glassy): hard, so it
// rings at the start, for one to two times the recipe's length (the
// object's decay multiplies its material's ring time).
function addedObject(material, drumDecay) {
  const ringSeconds = modalMaterials.find((option) => option.id === material)?.decay ?? 1;
  const shape = pick(modalShapes.filter((option) => ["plate", "bell", "bar"].includes(option.id)));
  return {
    shape: shape.id,
    material,
    strikeU: shape.strike[0],
    strikeV: shape.strike[1],
    hardness: rand(0.75, 0.95, 2),
    decay: clamp(Number(((drumDecay * logRand(1, 2)) / ringSeconds).toFixed(2)), 0.1, 4),
    level: rand(0.15, 0.35, 2),
    stretch: 0,
  };
}

// What shapeDrum and pushDrum both do to a recipe: stretch its envelope and
// object by `length`, scale its filter (a recipe's `max` keeps the cutoff
// where it still sounds right) and add resonance, and set its drive.
const stretchEnvelope = (envelope, length) => ({
  ...envelope,
  decay: clamp(Number((envelope.decay * length).toFixed(3)), 0.005, 4),
  release: clamp(Number((envelope.release * length).toFixed(3)), 0.005, 2),
});
const stretchObject = (object, length) => object && { ...object, decay: Number((object.decay * length).toFixed(2)) };
function scaleFilter(filter, scale, resonanceAdd) {
  const cutoff = clamp(Math.round(filter.cutoff * scale), 80, filter.max ?? 20000);
  return { ...filter, cutoff, resonance: Number(Math.min(filter.resonance + resonanceAdd, maxNativeResonanceAt(cutoff)).toFixed(1)) };
}
const driveOf = (enabled, amount, type) => ({ enabled, amount: enabled ? Number(amount.toFixed(2)) : 0, type });

// An FX recipe shaded by the axes (named for the drum recipes it was first
// made for): Character's `drum` field changes its tone, filter, drive, ring,
// noise, length, reverb and struck object, Motion's scales the pitch drop
// (and may add its LFO), and delay and chorus join when the roll turned them
// on. The recipe is still itself; these only push it around.
function shapeDrum(drum, { character = {}, motion = {}, lfo, delay, chorus, shapers }) {
  const length = character.decay ?? 1;
  const drive = clamp(drum.drive.amount + (character.drive ?? 0), 0, 1);
  // Ring mod on pure noise only moves the hiss around, so it goes on recipes
  // with oscillators; a struck object gives any recipe ringing partials.
  const addRing = !drum.ring && drum.oscillators.length > 0 && Math.random() < (character.ring ?? 0);
  const object = drum.object
    ? { ...drum.object, ...(character.object ? { material: character.object.material } : {}) }
    : character.object && Math.random() < character.object.chance
      ? addedObject(character.object.material, drum.envelope.decay)
      : null;
  return {
    ...drum,
    envelope: stretchEnvelope(drum.envelope, length),
    pitch: drum.pitch && { ...drum.pitch, semitones: Number((drum.pitch.semitones * (motion.pitch ?? 1)).toFixed(1)) },
    filter2: drum.filter2 && { ...drum.filter2, cutoff: clamp(Math.round(drum.filter2.cutoff * (character.filter ?? 1)), 20, 20000) },
    filter: scaleFilter(drum.filter, character.filter ?? 1, character.resonance ?? 0),
    noise: {
      ...drum.noise,
      // No louder than the Level control goes (0.3).
      level: Number(Math.min(0.3, drum.noise.level * (character.noise ?? 1)).toFixed(3)),
      decay: Number((drum.noise.decay * length).toFixed(3)),
    },
    drive: driveOf(drive > 0 && (drum.drive.enabled || (character.drive ?? 0) > 0), drive, character.distortion ? pick(character.distortion) : drum.drive.type),
    tone: clamp(Math.round(drum.tone * (character.tone ?? 1)), 400, 20000),
    ring: addRing ? { mix: rand(0.12, 0.35, 2), ratio: pick(ringRatios) } : drum.ring,
    reverb: clamp(Number((drum.reverb + (character.reverb ?? 0)).toFixed(2)), 0, 0.6),
    // FX keep a long enough room for their tails (reverbDecayFloor).
    reverbDecay: Math.max(drum.reverbDecayFloor ?? 0, drum.reverbDecay ?? logRand(...effectRanges.reverbDecay, 2)),
    object: stretchObject(object, length),
    lfo,
    delay,
    chorus,
    shapers,
  };
}

// The further push for FX: Character's `drum.more` and Quality's `drum` on
// top of shapeDrum's result, so a Gritty riser is crushed and fuzzed, a
// Dreamy one long and washed, a Clean one dry and gentle, an Industrial one
// hard-clipped, ring-modded and squashed (OTT).
function pushDrum(shaped, { character: more, quality: q }, characterDrum) {
  const length = (more.decay ?? 1) * (q.decay ?? 1);
  const drive = clamp((shaped.drive.amount + (more.drive ?? 0) + (q.driveAdd ?? 0)) * (q.driveScale ?? 1), 0, 1);
  const hardType = q.distortion && Math.random() < (q.distortionChance ?? 0) ? pick(q.distortion) : null;
  // Every addition keeps a small chance (rare), whatever the Character and
  // Quality say.
  const ringChance = clamp((more.ring ?? 0) + (q.ring ?? 0), rare, 0.9);
  const addRing = !shaped.ring && shaped.oscillators.length > 0 && Math.random() < ringChance;
  const addObject = !shaped.object && Math.random() < Math.max(rare, characterDrum.object ? (more.objectChance ?? 0) : 0);
  const objectMaterial = characterDrum.object?.material ?? pick(modalMaterials).id;
  const roomForLayer = shaped.oscillators.length > 0 && shaped.oscillators.length < 8;
  const layerOn = more.layer && roomForLayer;
  // Now and then any FX gets one more quiet layer, an octave off its first.
  const extraLayer = !layerOn && roomForLayer && Math.random() < 0.12;
  const ottOn = Math.random() < Math.max(rare, q.ott ?? 0);
  // A recipe without noise gets a little now and then.
  const addNoise = !shaped.noise.enabled && Math.random() < rare;
  const first = shaped.oscillators[0];
  const withLayer = (type, octaveStep, detune, gain) => [
    ...shaped.oscillators,
    { ...first, type, octave: clamp((first.octave ?? 0) + octaveStep, -2, 2), semi: 0, detune, gain, unison: 1, mod: "none" },
  ];
  return {
    ...shaped,
    oscillators: layerOn
      ? withLayer(more.layer.type, more.layer.octave, 0, rand(...more.layer.gain, 2))
      : extraLayer
        ? withLayer(pick(basicWaves), pick([-1, 1]), randInt(-12, 12), rand(0.04, 0.12, 2))
        : shaped.oscillators,
    envelope: stretchEnvelope(shaped.envelope, length),
    filter: scaleFilter(shaped.filter, more.filter ?? 1, more.resonance ?? 0),
    noise: addNoise
      ? { ...shaped.noise, enabled: true, level: rand(0.02, 0.06, 3), filterType: "bandpass", color: logInt(800, 4000), resonance: 0.8, snap: "off", decay: 0 }
      : {
          ...shaped.noise,
          level: Number(Math.min(0.3, shaped.noise.level * (more.noise ?? 1) * (q.noise ?? 1)).toFixed(3)),
          decay: Number((shaped.noise.decay * length).toFixed(3)),
        },
    drive: driveOf(drive > 0.03, drive, hardType ?? (more.distortion ? pick(more.distortion) : shaped.drive.type)),
    tone: clamp(Math.round(shaped.tone * (more.tone ?? 1) * (q.tone ?? 1)), 400, 20000),
    ring: addRing ? { mix: rand(0.15, 0.4, 2), ratio: pick(ringRatios) } : shaped.ring,
    reverb: clamp(Number(((shaped.reverb + (more.reverb ?? 0)) * (q.reverbScale ?? 1)).toFixed(2)), 0, 0.6),
    object: addObject ? addedObject(objectMaterial, shaped.envelope.decay * length) : stretchObject(shaped.object, length),
    ott: ottOn ? { depth: rand(...(q.ottDepth ?? [0.3, 0.6]), 2) } : null,
  };
}

// FX recipes are written for a lowpass and poly voices. Now and then one
// gets a broad bandpass (its sweep then moves a band instead of opening
// the top), or a highpass set lower so its sweep thins the sound rather
// than cutting it away; and now and then a mono or legato voice.
function fxVariety(recipe) {
  const roll = Math.random();
  const filter =
    roll < rare * 2
      ? { ...recipe.filter, type: "bandpass", resonance: rand(0.7, 1.5, 1) }
      : roll < rare * 3
        ? { ...recipe.filter, type: "highpass", cutoff: clamp(Math.round(recipe.filter.cutoff / 4), 60, 2000), resonance: logRand(0.7, 1.5, 1) }
        : recipe.filter;
  const voiceRoll = Math.random();
  const voice = voiceRoll < rare ? "mono" : voiceRoll < rare * 2 ? "legato" : "poly";
  return { ...recipe, filter, voice };
}

// A filter LFO moves the cutoff in Hz, so one deeper than the cutoff swings
// it through 0 Hz: the filter slams shut and reopens on every dip, a click
// each cycle (most of the Clicks tags in the check-up). Kept to 60% of the
// cutoff at its lowest (where a sweep closes it, at the sweep's end), it
// still sweeps an octave and more.
const filterLfoShare = 0.6;
function capFilterLfo(recipe) {
  if (recipe.lfo?.target !== "filter") return recipe;
  const closing = Math.min(0, ...(recipe.sweep?.routes ?? []).filter((route) => route.target === "filter").map((route) => route.amount));
  const lowest = recipe.filter.cutoff * 2 ** closing;
  return { ...recipe, lfo: { ...recipe.lfo, depth: Math.round(Math.min(recipe.lfo.depth, lowest * filterLfoShare) * 100) / 100 } };
}

/**
 * Rolls a new sound.
 *
 * @param patch The current patch (every field the app keeps).
 * @param options.categories Type, character, motion and quality to roll within
 *   (and optionally density, which is otherwise hidden); without it, each
 *   unlocked axis is picked at random too.
 * @param options.isLocked (lockKey) => whether that group, or a single
 *   setting (lib/randomizer/settingLocks.js), is locked; locked parts are
 *   left as they are.
 * @param options.tempo The BPM, for the synced delay.
 * @param options.random A random source (0 to 1), e.g. seededRandom(seed).
 * @param options.picks An object filled with the hidden choices behind the
 *   roll (density, octave spread, wide pans, an FX variant).
 * @returns The changed fields, { fieldName: newValue }, ready for setPatch.
 */
export function rollPatch(patch, { categories = null, isLocked = () => false, tempo = 120, random, picks = {} } = {}) {
  // Every number pulled into its range (lib/ranges.js): savable as rolled.
  return keepLockedSettings(clampChanges(withRandom(random, () => roll(patch, { categories, isLocked, tempo, picks }))), patch, isLocked);
}

// A random Type, with the FX sharing one slot (they were one Type before),
// so a free roll lands on an FX no more often than on a single pitched Type.
function pickType() {
  const slot = pick([...synthTypeOptions.filter((option) => !fxTypes.includes(option.id)).map((option) => option.id), "fx"]);
  return slot === "fx" ? pick(fxTypes) : slot;
}

function roll(patch, { categories, isLocked, tempo, picks }) {
  const {
    synthType, synthCharacter, synthMotion, synthQuality, oscillators, filterType, filterCutoff, modal,
    noiseEnabled, sourcesEnabled, oscillatorsEnabled,
  } = patch;

  // The changes, collected by app-like setters (see collectChanges).
  const { changes, setters } = collectChanges(patch);
  const {
    setOscillators, setAttack, setDecay, setSustain, setRelease, setFilterEnabled, setDriveEnabled, setFilterType,
    setSourcesEnabled, setOscillatorsEnabled, setFilterCutoff, setFilterResonance, setFilterKeytrack, setFilter2Keytrack, setFilterDrive, setFilterVowel,
    setFilter2Enabled, setFilter2Type, setFilter2Cutoff, setFilter2Resonance, setFilter2Routing, setVoiceMode,
    setGlideTime, setOttEnabled, setOttDepth, setNoiseLevel, setNoiseFilterType, setNoiseColor, setNoiseResonance,
    setNoiseSnap, setNoiseDecay, setDrive, setChorusMix, setChorusDepthMs, setDelayFeedback, setDelayMix,
    setDistortionType, setBitcrushBits, setBitcrushAmount, setRingModRatio, setRingModMix, setToneCutoff,
    setToneResonance, setReverbDecay, setReverbMix, setNoiseEnabled, setChorusEnabled, setDelayEnabled,
    setBitcrushEnabled, setRingModEnabled, setReverbEnabled, setSynthType, setSynthCharacter, setSynthMotion,
    setSynthQuality, setNoteLength, setModal, setModulation, setDelayDivision, setChorusDivision,
  } = setters;
  // The value is drawn either way, so a lock never changes the other draws.
  const setIfUnlocked = (setter, value, groupKey) => {
    if (!isLocked(groupKey)) setter(value);
  };
  const chance = (p) => Math.random() < p;

  // The four categories steer the roll and can be locked. Density varies
  // the result too, but is picked fresh every time.
  const shouldRollAxis = (axis) => !categories && !isLocked(`macro-${axis}`);
  const type = categories?.type ?? (shouldRollAxis("type") ? pickType() : synthType);
  const character = categories?.character ?? (shouldRollAxis("character") ? pick(characterOptions).id : synthCharacter);
  const motion = categories?.motion ?? (shouldRollAxis("motion") ? pick(motionOptions).id : synthMotion);
  const mode = categories?.quality ?? (shouldRollAxis("quality") ? pick(qualityOptions).id : synthQuality);
  // FX play a dedicated recipe (lib/fxPatches) that sets nearly everything,
  // so the general roll below skips those parts for FX and only rolls what
  // the recipe leaves alone (bitcrush, delay and chorus amounts). `drum` is
  // that recipe, or null.
  const drum = fxRecipe(type, mode);
  // Density is hidden in the app; a test may fix it (categories.density).
  // It's drawn either way, so a fixed Density leaves the other draws alone.
  const drawnDensity = pick(densityOptions).id;
  const density = categories?.density ?? drawnDensity;
  picks.density = density;

  // Named for what it is ("Dark Bass", "Metallic Riser"), so a kept or
  // exported sound says what it was.
  const labelOf = (options, id) => options.find((option) => option.id === id)?.label ?? id;
  setters.setPatchName(`${labelOf(characterOptions, character)} ${labelOf(synthTypeOptions, type)}`);
  if (shouldRollAxis("type")) setSynthType(type);
  if (shouldRollAxis("character")) setSynthCharacter(character);
  if (shouldRollAxis("motion")) setSynthMotion(motion);
  if (shouldRollAxis("quality")) setSynthQuality(mode);

  const quality = qualityProfiles[mode] || qualityProfiles.balanced;
  const typeData = typeProfiles[type] || typeProfiles.lead;
  const characterProfile = characterProfiles[character] || characterProfiles.neutral;
  const motionProfile = motionProfiles[motion] || motionProfiles.subtle;
  const densityProfile = densityProfiles[density];
  // Layer odds: true and false are fixed; a number is rolled here, nudged
  // by Density (Lean thins, Swarm fills), never below 1%.
  const rollLayers = (list, bias) => list.map((odds) => (typeof odds === "number" ? chance(clamp(odds + bias, 0.01, 1)) : odds));
  // The layer and effect odds are rolled here, Quality's first, then Type's.
  const profile = {
    oscOn: rollLayers(quality.oscOn, densityProfile.profileBias),
    ...Object.fromEntries(Object.entries(quality.effects).map(([key, odds]) => [key, chance(odds)])),
  };
  // An FX's profile only holds what its recipe leaves open (see
  // profiles.js); the pitched fields below are read for pitched types only.
  const typeProfile = {
    ...typeData,
    oscOn: rollLayers(typeData.oscOn || [], densityProfile.typeBias),
    octave: (index) => {
      const octave = perLayer(typeData.octave, index);
      return Array.isArray(octave) ? randInt(octave[0], octave[1]) : octave;
    },
    // Levels, envelope times, cutoffs and effect amounts below are drawn
    // on their audible scales (audible.js): evenly in how much the sound
    // changes, from the step-sensitivity test.
    gain: (index) =>
      audibleRand("osc.gain", perLayer(typeData.gain.min, index), perLayer((mode === "clean" && typeData.gain.cleanMax) || typeData.gain.max, index), 2),
  };
  // Now and then the layers spread across octaves instead of stacking.
  const spread = !drum && chance(typeData.spreadChance ?? 0);
  picks.spread = spread;
  const scaledCutoff = drum ? null : [
    clamp(Math.round(typeProfile.cutoff[0] * characterProfile.cutoffScale), 80, 10000),
    clamp(Math.round(typeProfile.cutoff[1] * characterProfile.cutoffScale), 100, 10000),
  ];
  // An effect already on in Quality's roll keeps a good chance (noise less).
  const biasedChance = (alreadyOn, key) => {
    const base = alreadyOn ? (key === "noise" ? 0.28 : 0.5) : 0.06;
    return chance(clamp(base + (typeProfile.effectBias?.[key] || 0) + (characterProfile.effectBias[key] || 0), 0.03, 0.92));
  };
  const driveOn = chance(clamp((quality.driveChance ?? 0.35) + (characterProfile.effectBias.drive || 0), 0.03, 0.9));
  const effectOn = Object.fromEntries(["noise", "chorus", "delay", "bitcrush", "ring", "reverb"].map((key) => [key, biasedChance(profile[key], key)]));

  // FX: delay and chorus join now and then (see shapeDrum), bitcrush is rare
  // unless the Character asks for grit, and every FX gets a further push
  // from Character and Quality (profiles.js: `drum.more`, Quality's `drum`).
  const drumMore = drum && { character: characterProfile.drum.more ?? {}, quality: quality.drum ?? {} };
  if (drum) {
    const { character: more, quality: q } = drumMore;
    effectOn.delay = chance(effectRanges.drum.delay);
    effectOn.chorus = chance(effectRanges.drum.chorus);
    effectOn.bitcrush = chance(clamp(typeData.crush + (characterProfile.effectBias.bitcrush || 0), rare, 0.9));
    effectOn.chorus ||= chance(more.chorus ?? 0);
    effectOn.delay ||= chance(more.delay ?? 0);
    // "No crush" makes it rare, not impossible.
    effectOn.bitcrush = more.noCrush || q.noCrush ? chance(rare) : effectOn.bitcrush || chance(clamp((more.crush ?? 0) + (q.crush ?? 0), 0, 0.9));
  }
  picks.variant = drum?.variant ?? null;
  // An Industrial bass keeps its grit in the drive: a noise layer and echoes
  // on top mostly blur the low end, so they're kept only a quarter of the time.
  if (type === "bass" && mode === "industrial") {
    if (!chance(0.25)) effectOn.noise = false;
    if (!chance(0.25)) effectOn.delay = false;
  }

  // A layer passes the Type's odds (the ceiling: a slot it doesn't roll
  // stays off) and Quality's, or for slots 4 and up a dense Density can fill
  // it anyway. Slots the profiles leave out roll these fallback odds.
  const typeLayerChance = { pad: 0.62, lead: 0.48, pluck: 0.36, bass: 0.2 };
  const shouldEnableLayer = (index) => {
    // A layer the Type turns off stays off, whatever the Density.
    if (perLayer(typeData.oscOn, index) === false) return false;
    const bonus = characterProfile.extraLayers;
    const dropoff = Math.max(0, index - 2) * densityProfile.upperDropoff;
    const profileLayer =
      profile.oscOn[index] ?? chance(clamp(quality.layerChance + bonus + motionProfile.extraLayers - dropoff + densityProfile.profileBias, 0.04, 0.82));
    const typeLayer = typeProfile.oscOn[index] ?? chance(clamp((typeLayerChance[type] ?? 0.28) + bonus - dropoff + densityProfile.typeBias, 0.03, 0.86));
    if (!typeLayer) return false;
    if (profileLayer) return true;
    const extra = densityProfile.upperLayerChance;
    return index >= 3 && extra > 0 && chance(clamp(extra + bonus - dropoff, 0, 0.72));
  };

  // Unison follows density; FM, sync and wavetables appear by character and
  // quality.
  const { wildness } = quality;
  const rollOscillatorExtras = (index) => {
    // This draw happens for the first two layers whatever the density, so a
    // given seed always rolls the same sound.
    const oddsDraw = index < 2 ? Math.random() : 1;
    const voices = densityProfile.unisonVoices;
    const unisonByDensity =
      voices && index < voices.below && (voices.odds === undefined || oddsDraw < voices.odds) ? voices.range : null;
    const pitchedPad = ["pad", "lead"].includes(type) && index < 2 && chance(0.2);
    // A Character with unisonChance (Thick) adds unison to the first two layers.
    const characterUnison = index < 2 && characterProfile.unisonChance > 0 && chance(characterProfile.unisonChance);
    const unison = unisonByDensity || (pitchedPad ? [3, 3, 10, 25] : characterUnison ? [2, 4, 12, 28] : null);

    const fmChance = characterProfile.fmChance * wildness;
    const syncChance = (["lead", "bass", "pluck"].includes(type) ? characterProfile.syncChance : 0.05) * wildness;
    const modRoll = Math.random();
    const mod = modRoll < fmChance ? "fm" : modRoll < fmChance + syncChance ? "sync" : "none";
    // A third of pitched oscillators play a wavetable.
    const tableOn = chance(1 / 3);

    return {
      unison: unison ? randInt(unison[0], unison[1]) : 1,
      unisonSpread: unison ? Math.round(audibleRand("osc.unisonSpread", unison[2], unison[3], 0)) : 20,
      // Now and then a narrower pulse or a leaning wave.
      skew: chance(0.2) ? rand(-0.6, 0.6, 2) : 0,
      mod,
      fmIndex: mod === "fm" ? rand(0.5, 2 + 2 * wildness, 2) : 2,
      syncRatio: mod === "sync" ? logRand(1.5, 2.5 + wildness * 1.5, 2) : 2,
      modRatio: mod === "fm" ? pick([1, 1, 2, 3, 0.5, 1.5]) : 1,
      ...(tableOn ? { type: "table", table: pick(builtInTables).id, tablePosition: rand(0, 1, 2) } : {}),
    };
  };

  // Every patch needs a sound source: if no oscillator ends up on and noise
  // is off, turn on the first oscillator (or noise, if they're locked).
  // FX take their layers from the recipe.
  const oscillatorLocked = (osc) => isLocked("group-oscillators") || isLocked(`osc-${osc.id}`);
  const layerOn = drum ? [] : oscillators.map((osc, index) => (oscillatorLocked(osc) ? osc.enabled : shouldEnableLayer(index)));
  if (!drum && !layerOn.some(Boolean) && !effectOn.noise) {
    if (isLocked("group-oscillators")) effectOn.noise = true;
    else layerOn[oscillators.findIndex((osc) => !oscillatorLocked(osc))] = true;
  }

  // Now and then the layers spread left and right.
  const widePan = chance(effectRanges.widePanChance);
  picks.widePan = widePan;
  const enabledCount = layerOn.filter(Boolean).length;
  // Octaves: the first oscillator that sounds is the main one and sits on
  // the played note, so what you hear matches the key you press. Layers
  // above it are a little quieter the higher they go (at most 90% of the
  // main one octave up, 65% two up), and only bass reaches below the note.
  const mainIndex = layerOn.findIndex(Boolean);
  const canGoLow = type === "bass";
  const layerPlans = drum ? [] : oscillators.map((osc, index) => {
    const baseOctave = densityProfile.unison ? typeProfile.octave(index > 1 ? 1 : index) : typeProfile.octave(index);
    const spreadOctave = clamp(baseOctave + (spread ? [-1, 0, 1, 0, 1, -1, 2, -2][index % 8] : 0), -2, 2);
    let octave = index === mainIndex && !canGoLow ? 0 : spreadOctave;
    // Only bass usually reaches below the note; another layer does now and then.
    if (!canGoLow && !(index !== mainIndex && chance(rare))) octave = Math.max(0, octave);
    return { octave, gain: clamp(typeProfile.gain(index) * densityProfile.gainScale, 0, 0.8) };
  });
  const mainGain = layerPlans[mainIndex]?.gain ?? 0.3;
  const mainOctave = layerPlans[mainIndex]?.octave ?? 0;
  if (!drum && !isLocked("group-oscillators")) {
    setOscillators((current) =>
      current.map((osc, index) => {
        if (isLocked(`osc-${osc.id}`)) return osc;
        // Drawn waves: rare in clean patches, common in chaos.
        const drawn = chance(quality.drawWaveChance);
        const detuneRange = Math.round(14 * densityProfile.detuneScale * (spread ? 1.15 : 1));
        const { octave, gain: plannedGain } = layerPlans[index];
        const above = octave - mainOctave;
        const nextGain = index === mainIndex || above <= 0 ? plannedGain : Math.min(plannedGain, mainGain * (above >= 2 ? 0.65 : 0.9));
        const { jaggedWaves } = characterProfile;

        return {
          ...osc,
          enabled: layerOn[index],
          added: layerOn[index],
          // The Character's (or Type's) waves, or now and then any wave.
          type: drawn ? "draw" : pick(chance(rare * 2) ? basicWaves : characterProfile.waves || typeProfile.waves),
          // Gritty characters get jagged drawn waves; smooth ones sometimes bend.
          wave: drawn ? randomWaveShape({ jagged: jaggedWaves, bends: !jaggedWaves && chance(0.5), maxBend: 0.6 }) : osc.wave,
          octave,
          semi: 0,
          detune: randInt(-detuneRange, detuneRange),
          gain: Number(nextGain.toFixed(2)),
          pan: layerOn[index] && widePan ? getWidePan(layerOn.slice(0, index).filter(Boolean).length, enabledCount) : 0,
          ...rollOscillatorExtras(index),
        };
      })
    );
  }

  let nextFilterType = filterType;
  if (!drum && !isLocked("group-filter")) {
    const { formantChance, combChance } = characterProfile;
    const filterRoll = Math.random();
    const specialFilter = filterRoll < formantChance ? "formant" : filterRoll < formantChance + combChance ? "comb" : null;
    // Hollow's bandpass is rare on a bass, which it would leave thin.
    const forceChance = (characterProfile.forceFilterChance ?? 1) * (type === "bass" ? 0.2 : 1);
    const forced = characterProfile.forceFilter && chance(forceChance) ? characterProfile.forceFilter : null;
    // Now and then any of Filter 1's plain types.
    const anyFilter = chance(rare) ? ["lowpass", "highpass", "bandpass"] : null;
    nextFilterType = specialFilter || pick(anyFilter || forced || typeProfile.filter);
    setFilterEnabled(chance(0.95));
    setFilterType(nextFilterType);
    setFilterVowel(rand(0, 4, 2));
    const keytrack = typeProfile.keytrack ?? [50, 50];
    setFilterKeytrack(randInt(...keytrack));
    setFilter2Keytrack(randInt(...keytrack));

    // Filter 2: most non-bass sounds get a low highpass that clears the
    // rumble and low-mid mud under them (a mixing habit); otherwise
    // Quality's odds of a second filter of any kind.
    const cleanupFirst = type !== "bass" && chance(0.6);
    const secondFilter = cleanupFirst || chance(quality.secondFilterChance);
    setFilter2Enabled(secondFilter);
    if (secondFilter) {
      const cleanup = cleanupFirst || chance(0.6);
      const filter2Type = cleanup ? "highpass" : pick(["bandpass", "notch", "lowpass"]);
      setFilter2Type(filter2Type);
      // A cleanup highpass stays low, so the body (120-500 Hz) is kept.
      const filter2Cutoff = Math.round(cleanup ? audibleRand("filter2Cutoff", 60, type === "bass" ? 120 : 200, 0) : audibleRand("filter2Cutoff", 400, 6000, 0));
      setFilter2Cutoff(filter2Cutoff);
      // Rolled in the type's own units, set in % (lib/resonance.js).
      setFilter2Resonance(resonanceFromNative(filter2Type, Math.min(logRand(0.5, cleanup ? 2 : 8, 1), maxNativeResonanceAt(filter2Cutoff))));
      setFilter2Routing(chance(0.75) ? "serial" : "parallel");
    }
  }

  // The filter envelope (an envelope routed to Filter 1) gets its own
  // timing, within the type's ranges.
  const filterEnvelope = drum ? null : {
    attack: clamp(logRand(...typeProfile.attack, 3), 0.001, 1.5),
    decay: clamp(logRand(...typeProfile.decay, 3) * logRand(0.6, 1.6), 0.005, 2),
    sustain: clamp(type === "pluck" ? rand(0, 0.25) : rand(0.15, 0.8), 0, 1),
    release: clamp(logRand(...typeProfile.release, 2), 0.02, 3),
    amount: randInt(...typeProfile.envelope),
  };

  if (!drum) {
    // Pre-filter drive lives in the Drive section, so only Drive's lock holds it.
    const filterDriveChance = Math.max(characterProfile.filterDriveChance, quality.filterDriveChanceFloor);
    setIfUnlocked(setFilterDrive, chance(filterDriveChance) ? rand(0.1, 0.4 + 0.3 * (wildness - 1), 2) : 0, "group-texture");
    setIfUnlocked(setAttack, clamp(audibleRand("attack", ...typeProfile.attack, characterProfile.envelopeLean?.attack ?? 0), 0.001, 1), "group-envelope");
    // Decay reaches 4 s (the control's range), for slow pads and smears.
    setIfUnlocked(setDecay, clamp(audibleRand("decay", ...typeProfile.decay), 0.001, 4), "group-envelope");
    setIfUnlocked(setSustain, clamp(audibleRand("sustain", ...typeProfile.sustain), 0, 1), "group-envelope");
    setIfUnlocked(setRelease, clamp(audibleRand("release", ...typeProfile.release, characterProfile.envelopeLean?.release ?? 0), 0.01, 2), "group-envelope");
  }

  // Guard against piercing sounds: resonance shrinks as the cutoff rises,
  // since a resonant peak at 5-10 kHz is where ears hurt. A bandpass on a
  // pitched type is a broad one in the low mids (Q 0.7-2, 500-1800 Hz):
  // narrow ones cut the body and left sounds thin or honky (check-up rounds
  // 2-3). A highpass on Filter 1 (rare) stays low, so it trims rather than
  // thins. Cutoffs are drawn evenly in octaves: drawn in Hz, most rolls
  // landed in the top of the range.
  const broadBandpass = nextFilterType === "bandpass";
  const rolledCutoff = drum ? filterCutoff : Math.round(audibleRand("filterCutoff", Math.min(...scaledCutoff), Math.max(...scaledCutoff), 0));
  const nextCutoff = isLocked("group-filter")
    ? filterCutoff
    : broadBandpass
      ? logInt(500, 1800)
      : nextFilterType === "highpass"
        ? logInt(80, 500)
        : rolledCutoff;
  if (!drum) {
    setIfUnlocked(setFilterCutoff, nextCutoff, "group-filter");
    // Rolled in the filter type's own units (the profiles' numbers are),
    // then set in % (lib/resonance.js).
    const nativeResonance = broadBandpass
      ? logRand(0.7, 2, 2)
      : clamp(logRand(typeProfile.resonance[0], Math.min(typeProfile.resonance[1], quality.filterResonanceCap), 1) + characterProfile.resonanceAdd, 0.1, maxNativeResonanceAt(nextCutoff));
    setIfUnlocked(setFilterResonance, resonanceFromNative(nextFilterType, nativeResonance), "group-filter");
  }

  // The Motion LFO's target: Motion's list says what it moves, and the
  // Type's lfoTargets what suits it. A target the Type doesn't favour is
  // still picked, a third as often and half as deep, and every target
  // keeps a small chance whatever the Motion.
  const suits = (target) => target === "off" || typeProfile.lfoTargets.includes(target);
  const nextTarget = pickWeighted(lfoTargetOptions, (target) => motionProfile.targets.filter((option) => option === target).length * (suits(target) ? 1 : 0.35) + rare);
  const rolledLfoRate = logRand(Math.max(typeProfile.lfoRate[0], motionProfile.rate[0]), motionProfile.rate[1], 2);
  const depthRange = nextTarget === "pitch" ? motionProfile.pitchDepth : nextTarget === "amp" ? motionProfile.ampDepth : motionProfile.filterDepth;
  // A filter depth is in Hz, so it's drawn on a log scale too.
  const rolledLfoDepth = Math.round((nextTarget === "filter" ? logInt(...depthRange) : randInt(...depthRange)) * (suits(nextTarget) ? 1 : 0.5));
  // Motion's own shapes (or a sine), and now and then any loop shape.
  const anyShape = chance(rare * 2);
  const rolledLfoShape = anyShape ? rollPresetShape(pick(loopShapeOptions)) : motionProfile.shapes ? rollPresetShape(pick(motionProfile.shapes)) : null;
  const rolledLfoDivision = motionProfile.divisions ? pick(motionProfile.divisions) : null;
  // Free-running or on the beat, as the Motion says, flipped now and then.
  const motionRunsFree = motionProfile.freeRunning !== chance(rare * 2.5);

  const noiseLocked = isLocked("group-noise");
  if (!drum && !noiseLocked) setNoiseEnabled(effectOn.noise);
  if (!isLocked("group-chorus")) setChorusEnabled(effectOn.chorus);
  if (!isLocked("group-delay")) setDelayEnabled(effectOn.delay);
  if (!isLocked("group-crush")) setBitcrushEnabled(effectOn.bitcrush);
  if (!isLocked("group-ring")) setRingModEnabled(effectOn.ring);
  if (!isLocked("group-reverb")) setReverbEnabled(effectOn.reverb);

  if (!drum && !noiseLocked) {
    const noiseMax = Math.max(characterProfile.noiseMax, quality.noiseMaxFloor);
    setNoiseLevel(effectOn.noise ? audibleRand("noiseLevel", 0.02, noiseMax, 3) : 0);
    // Each type has its noise color (bass a low one).
    const color = getTypeNoiseColor(type, nextCutoff);
    setNoiseFilterType(color.noiseFilterType);
    setNoiseColor(color.noiseColor);
    setNoiseResonance(resonanceFromNative(color.noiseFilterType, color.noiseResonance));
    setNoiseSnap("off");
    // Plucks (and now and then a bass or lead) get noise that fades before
    // the note does, a breath or click at the front; everything else lasts
    // as long as the note.
    const shortNoise = chance(type === "pluck" ? 0.5 : ["bass", "lead"].includes(type) ? 0.2 : rare);
    setNoiseDecay(shortNoise ? logRand(0.02, 0.25, 3) : 0);
  }
  // Drive is on for driveOn's share of rolls (Quality, nudged by the
  // Character): grit can come from waves, noise and filters too.
  const rolledDrive = driveOn ? clamp(audibleRand("drive", quality.driveMin, quality.driveMax, 2) + characterProfile.driveAdd, 0, 1) : 0;
  if (!drum && !isLocked("group-texture")) {
    setDrive(rolledDrive);
    setDriveEnabled(driveOn);
    // The Character's (or Quality's) distortion types, or now and then any.
    // softClip, asymmetric and fuzz measured nearly alike in the
    // step-sensitivity test (0.02 to 0.04 apart, against 0.4 to 0.5 for
    // foldback), so they share one weight (pickDistinct).
    setDistortionType(pickDistinct((!chance(rare * 1.5) && (characterProfile.distortion || quality.distortion)) || distortionTypes));
  }

  setIfUnlocked(setChorusMix, effectOn.chorus ? audibleRand("chorusMix", ...effectRanges.chorusMix, 2) : 0, "group-chorus");
  setIfUnlocked(setChorusDepthMs, rand(0, type === "pad" ? 18 : quality.chorusDepthMax, 1), "group-chorus");

  // Rolled as a time (a short slap to a longer echo), then played as the
  // nearest note length at the current BPM.
  const rolledDelay = logRand(0.05, type === "pluck" ? 0.42 : 0.65, 2);
  setIfUnlocked(setDelayDivision, nearestDivision(rolledDelay, tempo, delayDivisions), "group-delay");
  setIfUnlocked(setDelayFeedback, effectOn.delay ? audibleRand("delayFeedback", ...effectRanges.delayFeedback, 2) : 0, "group-delay");
  setIfUnlocked(setDelayMix, effectOn.delay ? audibleRand("delayMix", ...effectRanges.delayMix, 2) : 0, "group-delay");

  setIfUnlocked(setBitcrushBits, effectOn.bitcrush ? randInt(4, 14) : 16, "group-crush");
  const rolledCrush = effectOn.bitcrush ? rand(0.08, quality.crushMax, 2) : 0;
  setIfUnlocked(setBitcrushAmount, rolledCrush, "group-crush");
  // Any of the control's ratios (0.5 to 8 times the note).
  setIfUnlocked(setRingModRatio, pick(ringRatios), "group-ring");
  setIfUnlocked(setRingModMix, effectOn.ring ? rand(0.04, quality.ringMax, 2) : 0, "group-ring");
  // The Tone filter sits after the drive, crush and ring: the more of them,
  // the lower it closes (each 1 of grit takes about an octave off), since
  // their added partials up high are what made sounds harsh.
  const grit = rolledDrive + rolledCrush + (effectOn.ring ? 0.3 : 0);
  const toneCeiling = Math.max(4000, quality.toneCutoffMax * 2 ** -Math.max(0, grit - 0.2));
  const toneFloor = Math.min(type === "bass" ? 1600 : quality.toneCutoffMin, toneCeiling);
  const nextToneCutoff = clamp(Math.round(audibleRand("toneCutoff", toneFloor, toneCeiling, 0) * characterProfile.toneScale), 400, 20000);
  if (!drum) {
    setIfUnlocked(setToneCutoff, nextToneCutoff, "group-texture");
    setIfUnlocked(setToneResonance, resonanceFromNative("lowpass", Math.min(logRand(0.2, quality.toneResonanceMax, 1), maxNativeResonanceAt(nextToneCutoff))), "group-texture");
  }

  setIfUnlocked(setReverbDecay, audibleRand("reverbDecay", ...effectRanges.reverbDecay, 2), "group-reverb");
  setIfUnlocked(setReverbMix, effectOn.reverb ? audibleRand("reverbMix", ...effectRanges.reverbMix, 2) : 0, "group-reverb");

  if (!drum && !isLocked("group-voice")) {
    const monoRoll = Math.random();
    const monoChance = { bass: 0.4, lead: 0.3, pluck: 0.1 }[type] ?? rare;
    setVoiceMode(monoRoll < monoChance * 0.6 ? "legato" : monoRoll < monoChance ? "mono" : "poly");
    // Pitched sounds follow the key (only FX recipes set a fixed length).
    setNoteLength("key");
    setGlideTime(audibleRand("glideTime", 0.03, quality.glideMax, 3));
  }

  // The struck object joins now and then: about one pluck in eight, and
  // one other pitched sound in twenty (FX get theirs from the recipe).
  if (!drum && !isLocked("group-object")) {
    const shape = pick(modalShapes);
    setModal({
      ...modal,
      enabled: chance(type === "pluck" ? 0.12 : 0.05),
      shape: shape.id,
      material: pick(modalMaterials).id,
      strikeU: shape.strike[0],
      strikeV: shape.strike[1],
      hardness: rand(0.25, 0.95, 2),
      decay: logRand(0.4, 1.8, 2),
      stretch: rand(-0.15, 0.15, 2),
      level: rand(0.3, 0.8, 2),
    });
  }

  setIfUnlocked(setChorusDivision, pick(["4/1", "2/1", "1/1", "1/2", "1/4"]), "group-chorus");

  if (!drum && !isLocked("group-ott")) {
    // OTT sits on the master, after the Tone filter, so it brings back the
    // high end Tone took off the grit: the more drive, crush and ring, the
    // rarer and lighter it is (Harsh, Thin and Muddy leaned on that stack in
    // the check-up).
    const gritShare = clamp(grit - 0.3, 0, 1);
    const ottOn = chance(quality.ottChance * (1 - 0.6 * gritShare));
    setOttEnabled(ottOn);
    setOttDepth(rand(0.3, Math.max(0.35, quality.ottDepthMax * (1 - 0.5 * gritShare)), 2));
    // OTT lifts a reverb's tail up to the note's level: on a bass that read
    // as "heavy reverb after" (bass with both was Bad 30%, with reverb alone
    // 7%), so a squashed bass mostly stays dry.
    if (ottOn && type === "bass" && !isLocked("group-reverb") && !chance(0.2)) {
      setReverbEnabled(false);
      setReverbMix(0);
    }
  }

  // Up to three shapers (lib/shapes.js rollShaper), each becoming an LFO or
  // envelope with its route: Motion sets how often they appear and how fast
  // loops run, the Type stretches one-shots, Quality sets intensity.
  const shaperChance = clamp(quality.modulatorChance + motionProfile.modulatorBonus, rare, 0.8);
  const rollShapers = (activeChance, lengthScale, triplet) =>
    createDefaultShapers().map((slot, index) =>
      rollShaper(slot, {
        type,
        quality: mode,
        motionId: motion,
        motionRate: motionProfile.rate,
        lengthScale,
        activeChance: activeChance * [1, 0.7, 0.5][index],
        oneShotsOnly: motionProfile.oneShotsOnly ?? false,
        triplet,
      })
    );

  // Pitched modulation: the motion LFO rolled above and the shapers. Routes
  // from the built-in sources (velocity, key track, random) are kept.
  if (!drum && !isLocked("group-modulators") && !isLocked("group-routing")) {
    const rolledShapers = rollShapers(shaperChance, typeData.shaperLength ?? 1, nextTarget !== "off" && /T$/.test(rolledLfoDivision ?? ""));
    // As for FX (capFilterLfo): a filter LFO stays under the cutoff.
    const lfoDepth = nextTarget === "filter" ? Math.min(rolledLfoDepth, Math.round(nextCutoff * filterLfoShare)) : rolledLfoDepth;
    let generated = modulationFromRoll({ lfoTarget: nextTarget, lfoRate: rolledLfoRate, lfoDepth, lfoShape: rolledLfoShape, lfoDivision: rolledLfoDivision, shapers: rolledShapers });
    // The motion LFO (lfo1, made first when there is one) runs free for
    // vibrato and gentle drifts, at the speed rolled for it whatever the
    // tempo; pitch wobbles mostly restart with each note, and leads and
    // pads often swell in. Pulse, wobble and chaotic motion stay on the beat.
    if (nextTarget !== "off" && rolledLfoDepth > 0 && (nextTarget === "pitch" || motionRunsFree)) {
      generated = {
        ...generated,
        modulators: generated.modulators.map((modulator) =>
          modulator.id !== "lfo1" ? modulator : {
            ...modulator,
            free: true,
            rate: clamp(rolledLfoRate, freeLfoRange[0], freeLfoRange[1]),
            retrigger: nextTarget === "pitch" && chance(0.7),
            fade: nextTarget === "pitch" && ["lead", "pad"].includes(type) && chance(0.6) ? logRand(0.1, 0.6, 2) : 0,
          }
        ),
      };
    }
    // Formant and comb filters have no cutoff for an envelope to sweep.
    if (nextFilterType !== "formant" && nextFilterType !== "comb") {
      generated = addFilterEnvelope(generated, filterEnvelope, { velocity: chance(typeProfile.velocityFilter ?? 0) });
    }
    // Vias that play like an instrument: the Motion LFO's pitch wobble
    // (vibrato) deepens with velocity, and a looping pan spreads each note
    // differently (via random).
    const routes = generated.routes.map((route) => {
      if (route.source === "lfo1" && route.target === "pitch" && chance(0.3)) return { ...route, via: "velocity" };
      if (route.target === "pan" && route.source.startsWith("lfo") && chance(0.35)) return { ...route, via: "random" };
      return route;
    });
    setModulation((current) =>
      sanitizeModulation({
        modulators: generated.modulators,
        routes: [...routes, ...current.routes.filter((route) => builtinSources.some((source) => source.id === route.source))],
      })
    );
  }

  // FX: their recipe, shaded by Character and Motion.
  if (drum) {
    const lfoOn = chance(Math.max(rare, motionProfile.drum.lfo)) || (typeData.alwaysLfo && motion !== "still");
    // A long FX's LFO runs slow, and on the beat only at slow divisions.
    const slow = typeData.lfoMax && rolledLfoRate > typeData.lfoMax;
    const lfo =
      nextTarget !== "off" && rolledLfoDepth > 0 && lfoOn
        ? {
            target: nextTarget,
            rate: slow ? typeData.lfoMax : rolledLfoRate,
            // Drones take Motion deeper, or Subtle and Vibrato go unheard.
            // (capFilterLfo keeps a filter LFO under the final cutoff.)
            depth: Math.round(rolledLfoDepth * (typeData.lfoDepthScale ?? 1) * 100) / 100,
            shape: rolledLfoShape,
            division: typeData.lfoMax && rolledLfoDivision ? "1/4" : rolledLfoDivision,
            free: nextTarget === "pitch" || motionRunsFree,
          }
        : null;
    // Shapers are rarer on an FX, since the recipe already moves (its sweep).
    const shapers = rollShapers(shaperChance * 0.3, 1, false);
    const shaped = shapeDrum(drum, { character: characterProfile.drum, motion: motionProfile.drum, lfo, delay: effectOn.delay, chorus: effectOn.chorus, shapers });
    const pushed = pushDrum(shaped, drumMore, characterProfile.drum);
    // As for pitched sounds, the drive is on only for driveOn's share, and
    // a third of FX stay dry (a Dreamy one keeps its reverb).
    const sparing = {
      ...pushed,
      drive: driveOn ? pushed.drive : { ...pushed.drive, enabled: false, amount: 0 },
      reverb: character !== "dreamy" && chance(0.33) ? 0 : pushed.reverb,
    };
    applyDrumRecipe(capFilterLfo(fxVariety(sparing)), setters, isLocked);
  }

  // Something has to sound. The layers above (or the recipe) always give
  // an oscillator or noise, but a switched-off Sources group, or an
  // Oscillators switch that's off when the sound leans on them, would
  // silence it; those switches come back on.
  if (!sourcesEnabled) setSourcesEnabled(true);
  const noiseCarries = !isLocked("group-noise") ? (drum ? drum.noise.enabled : effectOn.noise) : noiseEnabled;
  if (!oscillatorsEnabled && !noiseCarries && !isLocked("group-oscillators")) setOscillatorsEnabled(true);
  return changes;
}
