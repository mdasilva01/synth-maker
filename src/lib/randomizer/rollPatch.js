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
  randomizeModes,
  registerOptions,
  ringRatios,
  spaceOptions,
  synthTypeOptions,
  transientOptions,
} from "../patchDefaults.js";
import { drumRecipe } from "../drumPatches.js";
import { fxRecipe } from "../fxPatches.js";
import { applyDrumRecipe } from "../drumRecipe.js";
import { addFilterEnvelope, getSpacePan, getTypeNoiseColor } from "../soundHelpers.js";
import { builtInTables } from "../wavetables.js";
import { createDefaultShapers, delayDivisions, nearestDivision, randomWaveShape, rollShaper } from "../shapes.js";
import { modalMaterials, modalShapes } from "../modal.js";
import { builtinSources, freeLfoRange, modulationFromRoll, sanitizeModulation } from "../modulation.js";
import { collectChanges, withRandom } from "./rollKit.js";
import { clampChanges } from "../ranges.js";
import { keepLockedSettings } from "./settingLocks.js";
import {
  characterProfiles,
  densityProfiles,
  motionProfiles,
  perLayer,
  qualityProfiles,
  registerProfiles,
  spaceProfiles,
  transientProfiles,
  typeProfiles,
} from "./profiles.js";

// A quiet struck object under a drum (metallic, glassy): hard, so it rings
// at the hit, for one to two times the drum's length (the object's decay
// multiplies its material's ring time).
function addedObject(material, drumDecay) {
  const ringSeconds = modalMaterials.find((option) => option.id === material)?.decay ?? 1;
  const shape = pick(modalShapes.filter((option) => ["plate", "bell", "bar"].includes(option.id)));
  return {
    shape: shape.id,
    material,
    strikeU: shape.strike[0],
    strikeV: shape.strike[1],
    hardness: rand(0.75, 0.95, 2),
    decay: clamp(Number(((drumDecay * rand(1, 2)) / ringSeconds).toFixed(2)), 0.1, 4),
    level: rand(0.15, 0.35, 2),
    stretch: 0,
  };
}

// A drum (or FX) recipe shaded by the axes: Character's `drum` field changes
// its tone, filter, drive, ring, noise, length, reverb and struck object,
// Motion's scales the pitch drop (and may add its LFO), Space's sets the
// reverb and whether delay and chorus join. The recipe is still the drum;
// these only push it around.
function shapeDrum(drum, { character = {}, motion = {}, space, lfo, delay, chorus }) {
  const length = character.decay ?? 1;
  // A recipe's `max` keeps Character from pushing its filter past where it
  // still sounds right (a hat above 10 kHz turns to fizz).
  const cutoff = clamp(Math.round(drum.filter.cutoff * (character.filter ?? 1)), 80, drum.filter.max ?? 20000);
  const drive = clamp(drum.drive.amount + (character.drive ?? 0), 0, 1);
  const driveOn = drive > 0 && (drum.drive.enabled || (character.drive ?? 0) > 0);
  // Ring mod on pure noise only moves the hiss around, so it goes on drums
  // with oscillators; a struck object gives any drum ringing partials.
  const addRing = !drum.ring && drum.oscillators.length > 0 && Math.random() < (character.ring ?? 0);
  const object = drum.object
    ? { ...drum.object, ...(character.object && !drum.objectMaterialFixed ? { material: character.object.material } : {}) }
    : character.object && Math.random() < character.object.chance
      ? addedObject(character.object.material, drum.envelope.decay)
      : null;
  const roomFactor = space.drum.reverb;
  return {
    ...drum,
    envelope: {
      ...drum.envelope,
      decay: clamp(Number((drum.envelope.decay * length).toFixed(3)), 0.005, 4),
      release: clamp(Number((drum.envelope.release * length).toFixed(3)), 0.005, 2),
    },
    pitch: drum.pitch && { ...drum.pitch, semitones: Number((drum.pitch.semitones * (motion.pitch ?? 1)).toFixed(1)) },
    filter2: drum.filter2 && { ...drum.filter2, cutoff: clamp(Math.round(drum.filter2.cutoff * (character.filter ?? 1)), 20, 20000) },
    filter: {
      ...drum.filter,
      cutoff,
      resonance: Number(Math.min(drum.filter.resonance + (character.resonance ?? 0), maxNativeResonanceAt(cutoff)).toFixed(1)),
    },
    noise: {
      ...drum.noise,
      // No louder than the Level control goes (0.3).
      level: Number(Math.min(0.3, drum.noise.level * (character.noise ?? 1)).toFixed(3)),
      decay: Number((drum.noise.decay * length).toFixed(3)),
    },
    drive: {
      enabled: driveOn,
      amount: driveOn ? Number(drive.toFixed(2)) : 0,
      type: character.distortion ? pick(character.distortion) : drum.drive.type,
    },
    tone: clamp(Math.round(drum.tone * (character.tone ?? 1)), 400, 20000),
    ring: addRing ? { mix: rand(0.12, 0.35, 2), ratio: pick(ringRatios) } : drum.ring,
    // Dry stays dry: Character's extra reverb scales with the room too.
    reverb: clamp(Number(((drum.reverb + (character.reverb ?? 0)) * roomFactor).toFixed(2)), 0, 0.6),
    // FX keep a long enough room for their tails (reverbDecayFloor).
    reverbDecay: Math.max(drum.reverbDecayFloor ?? 0, rand(...space.reverbDecay, 2)),
    object: object && { ...object, decay: Number((object.decay * length).toFixed(2)) },
    lfo,
    delay,
    chorus,
  };
}

/**
 * Rolls a new sound.
 *
 * @param patch The current patch (every field the app keeps).
 * @param options.categories Type, character, motion and space to roll within;
 *   without it, each unlocked axis is picked at random too.
 * @param options.isLocked (lockKey) => whether that group, or a single
 *   setting (lib/randomizer/settingLocks.js), is locked; locked parts are
 *   left as they are.
 * @param options.tempo The BPM, for the synced delay.
 * @param options.random A random source (0 to 1), e.g. seededRandom(seed).
 * @returns The changed fields, { fieldName: newValue }, ready for setPatch.
 */
export function rollPatch(patch, { categories = null, isLocked = () => false, tempo = 120, random } = {}) {
  // Every number pulled into its range (lib/ranges.js): savable as rolled.
  return keepLockedSettings(clampChanges(withRandom(random, () => roll(patch, { categories, isLocked, tempo }))), patch, isLocked);
}

function roll(patch, { categories, isLocked, tempo }) {
  const {
    synthType, synthCharacter, synthMotion, synthSpace, oscillators, filterType, filterCutoff, modal,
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
    setSynthSpace, setNoteLength, setModal, setModulation, setDelayDivision, setChorusDivision,
  } = setters;
  const setIfUnlocked = (setter, value, groupKey) => {
    if (!groupKey || !isLocked(groupKey)) setter(value);
  };
  // A number in an oscOn list is the odds that layer is on.
  const rollOdds = (odds) => (typeof odds === "number" ? chance(odds) : odds);

  // The four categories steer the roll and can be locked. Quality,
  // transient, density and register vary the result too, but are picked
  // fresh every time.
  const shouldRollAxis = (axis) => !categories && !isLocked(`macro-${axis}`);
  const mode = pick(randomizeModes).id;
  const type = categories?.type ?? (shouldRollAxis("type") ? pick(synthTypeOptions).id : synthType);
  const character = categories?.character ?? (shouldRollAxis("character") ? pick(characterOptions).id : synthCharacter);
  const motion = categories?.motion ?? (shouldRollAxis("motion") ? pick(motionOptions).id : synthMotion);
  const space = categories?.space ?? (shouldRollAxis("space") ? pick(spaceOptions).id : synthSpace);
  // Each type rolls only the transients that suit it (a pad keeps its swell).
  const allowedTransients = (typeProfiles[type] || typeProfiles.lead).transients;
  const transient = pick(allowedTransients ? transientOptions.filter((option) => allowedTransients.includes(option.id)) : transientOptions).id;
  // Drums play a dedicated recipe (lib/drumPatches), which sets their
  // oscillators, envelope, voice, filter, noise, drive and tone, ring,
  // reverb, OTT, object and modulation, so the general roll below skips
  // those for drums and only rolls what the recipe leaves alone
  // (bitcrush, delay and chorus amounts).
  // FX (lib/fxPatches) are recipes too, rolled and shaded the same way.
  const drum = drumRecipe(type, mode) ?? fxRecipe(type, mode);
  const density = pick(densityOptions).id;
  const register = pick(registerOptions).id;
  const chance = (p) => Math.random() < p;

  // Named for what it is ("Dark Bass", "Metallic Kick"), so a kept or
  // exported sound says what it was.
  const labelOf = (options, id) => options.find((option) => option.id === id)?.label ?? id;
  setters.setPatchName(`${labelOf(characterOptions, character)} ${labelOf(synthTypeOptions, type)}`);
  if (shouldRollAxis("type")) setSynthType(type);
  if (shouldRollAxis("character")) setSynthCharacter(character);
  if (shouldRollAxis("motion")) setSynthMotion(motion);
  if (shouldRollAxis("space")) setSynthSpace(space);
  // The layer and effect odds are rolled here, Quality's first, then Type's.
  const quality = qualityProfiles[mode] || qualityProfiles.balanced;
  const profile = {
    oscOn: quality.oscOn.map(rollOdds),
    ...Object.fromEntries(Object.entries(quality.effects).map(([key, odds]) => [key, chance(odds)])),
    driveMax: quality.driveMax, crushMax: quality.crushMax, ringMax: quality.ringMax,
  };
  // A drum's profile only holds what its recipe leaves open (see
  // profiles.js); the pitched fields below are read for pitched types only.
  const typeData = typeProfiles[type] || typeProfiles.lead;
  const typeProfile = {
    ...typeData,
    oscOn: (typeData.oscOn || []).map(rollOdds),
    octave: (index) => {
      const octave = perLayer(typeData.octave, index);
      return Array.isArray(octave) ? randInt(octave[0], octave[1]) : octave;
    },
    gain: (index) =>
      rand(perLayer(typeData.gain.min, index), perLayer((mode === "clean" && typeData.gain.cleanMax) || typeData.gain.max, index), 2),
  };
  const characterProfile = characterProfiles[character] || characterProfiles.neutral;
  const motionProfile = motionProfiles[motion] || motionProfiles.subtle;
  const spaceProfile = spaceProfiles[space] || spaceProfiles.room;
  const transientProfile = transientProfiles[transient] || transientProfiles.punch;
  const densityProfile = densityProfiles[density] || densityProfiles.layered;
  const registerProfile = registerProfiles[register] || registerProfiles.mid;
  const wavePool = characterProfile.waves || typeProfile.waves;
  const scaledCutoff = drum ? null : [
    clamp(Math.round(typeProfile.cutoff[0] * characterProfile.cutoffScale * registerProfile.cutoffScale), 80, 12000),
    clamp(Math.round(typeProfile.cutoff[1] * characterProfile.cutoffScale * registerProfile.cutoffScale), 100, 12000),
  ];
  const applyRegisterOctave = (baseOctave, index) => {
    const wideShift = registerProfile.wide ? [-1, 0, 1, 0, 1, -1, 2, -2][index % 8] : 0;
    return clamp(baseOctave + registerProfile.shift + wideShift, -2, 2);
  };
  const biasedChance = (alreadyOn, key) => {
    const base =
      key === "noise"
        ? alreadyOn
          ? 0.28
          : 0.06
        : alreadyOn
          ? 0.68
          : 0.18;
    return chance(clamp(
      base +
        (typeProfile.effectBias?.[key] || 0) +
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

  // Drums: Space decides whether delay and chorus join (see shapeDrum), and
  // bitcrush is rare unless the Character asks for grit.
  if (drum) {
    effectOn.delay = chance(spaceProfile.drum.delay);
    effectOn.chorus = chance(spaceProfile.drum.chorus);
    effectOn.bitcrush = chance(clamp(typeData.crush + (characterProfile.effectBias.bitcrush || 0), 0, 0.9));
  }

  const shouldEnableLayer = (index) => {
    // A layer the Type turns off stays off, whatever the Density.
    if (perLayer(typeData.oscOn, index) === false) return false;
    const denseCharacterBonus = characterProfile.extraLayers;
    const denseSpaceBonus = spaceProfile.extraLayers;
    const denseMotionBonus = motionProfile.extraLayers;
    const densityExtra = densityProfile.upperLayerChance;
    const upperLayerDropoff = Math.max(0, index - 2) * densityProfile.upperDropoff;
    const profileFallback = clamp(
      quality.layerChance +
        denseCharacterBonus +
        denseSpaceBonus +
        denseMotionBonus -
        upperLayerDropoff +
        densityProfile.profileBias,
      0.04,
      0.82
    );
    const typeFallback = clamp(
      (type === "pad" ? 0.62 : type === "lead" ? 0.48 : type === "pluck" ? 0.36 : type === "bass" ? 0.2 : 0.28) +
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

    if (index >= 3 && densityExtra > 0) {
      return chance(clamp(densityExtra + denseCharacterBonus + denseSpaceBonus - upperLayerDropoff, 0, 0.72));
    }

    return false;
  };

  // Drawn waves: rare in clean patches, common in chaos. Gritty characters
  // get jagged shapes.
  const drawWaveChance = quality.drawWaveChance;
  const jaggedWaves = characterProfile.jaggedWaves;

  // Unison follows density; FM, sync and wavetables appear by character and
  // quality.
  const wildness = quality.wildness;
  const rollOscillatorExtras = (index) => {
    // This draw happens for the first two layers whatever the density, so a
    // given seed always rolls the same sound.
    const oddsDraw = index < 2 ? Math.random() : 1;
    const voices = densityProfile.unisonVoices;
    const unisonByDensity =
      voices && index < voices.below && (voices.odds === undefined || oddsDraw < voices.odds) ? voices.range : null;
    const pitchedPad = ["pad", "lead"].includes(type) && index < 2 && chance(0.2);
    const unison = unisonByDensity || (pitchedPad ? [3, 3, 10, 25] : null);

    const fmChance = characterProfile.fmChance * wildness;
    const syncChance = (["lead", "bass", "pluck"].includes(type) ? characterProfile.syncChance : 0.05) * wildness;
    const modRoll = Math.random();
    const mod = modRoll < fmChance ? "fm" : modRoll < fmChance + syncChance ? "sync" : "none";
    // A third of pitched oscillators play a wavetable.
    const tableOn = chance(1 / 3);

    return {
      unison: unison ? randInt(unison[0], unison[1]) : 1,
      unisonSpread: unison ? randInt(unison[2], unison[3]) : 20,
      // Now and then a narrower pulse or a leaning wave.
      skew: chance(0.2) ? rand(-0.6, 0.6, 2) : 0,
      mod,
      fmIndex: mod === "fm" ? rand(0.5, 2 + 2 * wildness, 2) : 2,
      syncRatio: mod === "sync" ? rand(1.5, 2.5 + wildness * 1.5, 2) : 2,
      modRatio: mod === "fm" ? pick([1, 1, 2, 3, 0.5, 1.5]) : 1,
      ...(tableOn ? { type: "table", table: pick(builtInTables).id, tablePosition: rand(0, 1, 2) } : {}),
    };
  };

  // Every patch needs a sound source: if no oscillator ends up on and noise
  // is off, turn on the first oscillator (or noise, if they're locked).
  // Drums take their layers from the recipe.
  const oscillatorLocked = (osc) => isLocked("group-oscillators") || isLocked(`osc-${osc.id}`);
  const layerOn = drum ? [] : oscillators.map((osc, index) => (oscillatorLocked(osc) ? osc.enabled : shouldEnableLayer(index)));
  if (!drum && !layerOn.some(Boolean) && !effectOn.noise) {
    if (isLocked("group-oscillators")) effectOn.noise = true;
    else layerOn[oscillators.findIndex((osc) => !oscillatorLocked(osc))] = true;
  }

  // Wide and Scattered spaces spread the oscillators across the stereo field.
  const enabledCount = layerOn.filter(Boolean).length;
  // Register: the first oscillator that sounds is the main one and sits on
  // the played note, so what you hear matches the key you press. Layers
  // above it are quieter the higher they go, and only bass reaches below
  // the note.
  const mainIndex = layerOn.findIndex(Boolean);
  const canGoLow = type === "bass";
  const layerPlans = drum ? [] : oscillators.map((osc, index) => {
    const baseOctave = densityProfile.unison ? typeProfile.octave(index > 1 ? 1 : index) : typeProfile.octave(index);
    let octave = index === mainIndex && !canGoLow ? 0 : applyRegisterOctave(baseOctave, index);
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
        const detuneRange = Math.round(14 * densityProfile.detuneScale * (register === "spread" ? 1.15 : 1));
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
          semi: 0,
          detune: randInt(-detuneRange, detuneRange),
          gain: Number(nextGain.toFixed(2)),
          pan: layerOn[index] ? getSpacePan(space, layerOn.slice(0, index).filter(Boolean).length, enabledCount) : 0,
          ...rollOscillatorExtras(index),
        };
      })
    );
  }

  let nextFilterType = filterType;
  if (!drum && !isLocked("group-filter")) {
    const formantChance = characterProfile.formantChance;
    const combChance = characterProfile.combChance;
    const filterRoll = Math.random();
    const specialFilter = filterRoll < formantChance ? "formant" : filterRoll < formantChance + combChance ? "comb" : null;
    // Hollow's bandpass never on a bass, which it would leave thin.
    const forced = type === "bass" ? null : characterProfile.forceFilter;
    nextFilterType = specialFilter || pick(forced || typeProfile.filter);
    setFilterEnabled(chance(0.95));
    setFilterType(nextFilterType);
    setFilterVowel(rand(0, 4, 2));
    setFilterKeytrack(50);
    setFilter2Keytrack(50);

    const secondFilter = chance(quality.secondFilterChance);
    setFilter2Enabled(secondFilter);
    if (secondFilter) {
      const cleanup = chance(0.6);
      const filter2Type = cleanup ? "highpass" : pick(["bandpass", "notch", "lowpass"]);
      setFilter2Type(filter2Type);
      const filter2Cutoff = cleanup ? randInt(60, type === "bass" ? 120 : 400) : randInt(400, 6000);
      setFilter2Cutoff(filter2Cutoff);
      // Rolled in the type's own units, set in % (lib/resonance.js).
      setFilter2Resonance(resonanceFromNative(filter2Type, Math.min(rand(0.5, cleanup ? 2 : 8, 1), maxNativeResonanceAt(filter2Cutoff))));
      setFilter2Routing(chance(0.75) ? "serial" : "parallel");
    }
  }

  // The filter envelope (an envelope routed to Filter 1) gets its own
  // timing, shaped by the transient.
  const filterEnvelope = drum ? null : {
    attack: clamp(rand(...typeProfile.attack, 3) * transientProfile.attack, 0.001, 1.5),
    decay: clamp(rand(...typeProfile.decay, 3) * transientProfile.decay * rand(0.6, 1.6), 0.005, 2),
    sustain: clamp(type === "pluck" ? rand(0, 0.25) : rand(0.15, 0.8), 0, 1),
    release: clamp(rand(...typeProfile.release, 2) * transientProfile.release, 0.02, 3),
    amount: randInt(...typeProfile.envelope),
  };

  // Pre-filter drive lives in the Drive section, so only Drive's lock holds it.
  const filterDriveChance = Math.max(characterProfile.filterDriveChance, quality.filterDriveChanceFloor);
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
  const thinBandpass = nextFilterType === "bandpass";
  const rolledCutoff = drum ? filterCutoff : randInt(Math.min(...scaledCutoff), Math.max(...scaledCutoff));
  const nextCutoff = isLocked("group-filter") ? filterCutoff : thinBandpass ? Math.min(rolledCutoff, 2800) : rolledCutoff;
  if (!drum) setIfUnlocked(setFilterCutoff, nextCutoff, "group-filter");
  // Resonance is rolled in the filter type's own units (the profiles' numbers
  // are), then set in % (lib/resonance.js).
  const nativeResonance = drum ? 0 : clamp(rand(typeProfile.resonance[0], Math.min(typeProfile.resonance[1], quality.filterResonanceCap), 1) + characterProfile.resonanceAdd, 0.1, maxNativeResonanceAt(nextCutoff));
  if (!drum) setIfUnlocked(setFilterResonance, resonanceFromNative(nextFilterType, nativeResonance), "group-filter");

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

  const noiseMin = 0.002;
  const noiseMax = Math.max(characterProfile.noiseMax, quality.noiseMaxFloor);
  if (!drum && !noiseLocked) {
    setNoiseLevel(effectOn.noise ? rand(noiseMin * transientProfile.noiseScale, noiseMax * transientProfile.noiseScale, 3) : 0);
    // Each type has its noise color (bass a low one).
    const color = getTypeNoiseColor(type, nextCutoff);
    setNoiseFilterType(color.noiseFilterType);
    setNoiseColor(color.noiseColor);
    setNoiseResonance(resonanceFromNative(color.noiseFilterType, color.noiseResonance));
    setNoiseSnap("off");
    // Plucks and short sounds sometimes get noise that fades before the
    // note does; everything else lasts as long as the note. (Drum
    // recipes, below, set their own.)
    setNoiseDecay(type === "pluck" || transient === "click" || transient === "snap" ? (chance(0.5) ? rand(0.02, 0.25, 3) : 0) : 0);
  }
  if (!drum) setIfUnlocked(setDrive, clamp(rand(quality.driveMin, profile.driveMax, 2) + characterProfile.driveAdd, 0, 1), "group-texture");
  if (!drum && !isLocked("group-texture")) {
    setDriveEnabled(chance(0.9));
    setDistortionType(pick(characterProfile.distortion || quality.distortion || distortionTypes));
  }

  setIfUnlocked(setChorusMix, effectOn.chorus ? rand(...spaceProfile.chorusMix, 2) : 0, "group-chorus");
  setIfUnlocked(setChorusDepthMs, rand(0, type === "pad" ? 18 : quality.chorusDepthMax, 1), "group-chorus");

  // Rolled as a time that suits the sound (a short slap, a longer echo),
  // then played as the nearest note length at the current BPM.
  const rolledDelay = spaceProfile.delayTime ? rand(...spaceProfile.delayTime, 2) : rand(0.05, type === "pluck" ? 0.42 : 0.65, 2);
  setIfUnlocked(setDelayDivision, nearestDivision(rolledDelay, tempo, delayDivisions), "group-delay");
  setIfUnlocked(setDelayFeedback, effectOn.delay ? rand(...spaceProfile.delayFeedback, 2) : 0, "group-delay");
  setIfUnlocked(setDelayMix, effectOn.delay ? rand(...spaceProfile.delayMix, 2) : 0, "group-delay");

  setIfUnlocked(setBitcrushBits, effectOn.bitcrush ? randInt(4, 14) : 16, "group-crush");
  setIfUnlocked(setBitcrushAmount, effectOn.bitcrush ? rand(0.08, profile.crushMax, 2) : 0, "group-crush");
  // Any of the control's ratios (0.5 to 8 times the note).
  setIfUnlocked(setRingModRatio, pick(ringRatios), "group-ring");
  setIfUnlocked(setRingModMix, effectOn.ring ? rand(0.04, profile.ringMax, 2) : 0, "group-ring");
  const nextToneCutoff = clamp(Math.round(randInt(type === "bass" ? 800 : quality.toneCutoffMin, 12000) * characterProfile.toneScale), 400, 20000);
  if (!drum) setIfUnlocked(setToneCutoff, nextToneCutoff, "group-texture");

  if (!drum) setIfUnlocked(setToneResonance, resonanceFromNative("lowpass", Math.min(rand(0.2, quality.toneResonanceMax, 1), maxNativeResonanceAt(nextToneCutoff))), "group-texture");

  setIfUnlocked(setReverbDecay, rand(...spaceProfile.reverbDecay, 2), "group-reverb");
  setIfUnlocked(setReverbMix, effectOn.reverb ? rand(...spaceProfile.reverbMix, 2) : 0, "group-reverb");

  if (!drum && !isLocked("group-voice")) {
    const monoRoll = Math.random();
    const monoChance = type === "bass" ? 0.4 : type === "lead" ? 0.3 : type === "pluck" ? 0.1 : 0;
    setVoiceMode(monoRoll < monoChance * 0.6 ? "legato" : monoRoll < monoChance ? "mono" : "poly");
    // Pitched sounds follow the key (only FX recipes set a fixed length).
    setNoteLength("key");
    setGlideTime(rand(0.03, quality.glideMax, 3));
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

  setIfUnlocked(setChorusDivision, pick(["4/1", "2/1", "1/1", "1/2", "1/4"]), "group-chorus");

  if (!drum && !isLocked("group-ott")) {
    setOttEnabled(chance(quality.ottChance));
    setOttDepth(rand(0.3, quality.ottDepthMax, 2));
  }

  // Modulators follow the categories: the motion LFO rolled above, and up
  // to three shapers (lib/shapes.js rollShaper), each becoming an LFO or
  // envelope with its route. Motion sets how often shapes appear and how
  // fast loops run, transient stretches one-shots, quality sets intensity.
  // Routes from the built-in sources (velocity, key track, random) are kept.
  if (!drum && !isLocked("group-modulators") && !isLocked("group-routing")) {
    const baseChance = clamp(quality.modulatorChance + motionProfile.modulatorBonus, 0, 0.8);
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
    let generated = modulationFromRoll({ lfoTarget: nextTarget, lfoRate: rolledLfoRate, lfoDepth: rolledLfoDepth, shapers: rolledShapers });
    // The motion LFO (lfo1, made first when there is one) runs free for
    // vibrato and gentle drifts, at the speed rolled for it whatever the
    // tempo; pitch wobbles mostly restart with each note, and leads and
    // pads often swell in. Pulse, wobble and chaotic motion stay on the beat.
    const motionLfoFree = nextTarget !== "off" && rolledLfoDepth > 0 && (nextTarget === "pitch" || motionProfile.freeRunning);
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
    if (nextFilterType !== "formant" && nextFilterType !== "comb") generated = addFilterEnvelope(generated, filterEnvelope);
    setModulation((current) =>
      sanitizeModulation({
        modulators: generated.modulators,
        routes: [...generated.routes, ...current.routes.filter((route) => builtinSources.some((source) => source.id === route.source))],
      })
    );
  }

  // Drums: their recipe, shaded by Character, Motion and Space.
  if (drum) {
    const lfo =
      nextTarget !== "off" && rolledLfoDepth > 0 && chance(motionProfile.drum.lfo)
        ? { target: nextTarget, rate: rolledLfoRate, depth: rolledLfoDepth, free: nextTarget === "pitch" || motionProfile.freeRunning }
        : null;
    const shaped = shapeDrum(drum, {
      character: characterProfile.drum,
      motion: motionProfile.drum,
      space: spaceProfile,
      lfo,
      delay: effectOn.delay,
      chorus: effectOn.chorus,
    });
    applyDrumRecipe(shaped, setters, isLocked);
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
