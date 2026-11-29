// Chaos as a pure function: the current patch in, the rolled changes out,
// like rollPatch. The app applies them as one undo step.

import { maxResonanceAt, pick, randInt } from "../helpers.js";
import {
  distortionTypes,
  filter2Types,
  filterTypes,
  fmRatios,
  noteLengths,
  noiseFilterTypes,
  noiseSnaps,
  ringRatios,
  voiceModes,
  waveTypes,
} from "../patchDefaults.js";
import { buildPreset, delayDivisions, randomWaveShape, shaperDivisions } from "../shapes.js";
import { builtInTables } from "../wavetables.js";
import { modalMaterials, modalShapes } from "../modal.js";
import {
  builtinSources,
  createEnvelope,
  createLfo,
  freeLfoRange,
  getModTarget,
  lfoWaves,
  listModTargets,
  maxEnvelopes,
  maxLfos,
  nextModulatorId,
  sanitizeModulation,
} from "../modulation.js";
import { cutMethods, getSample, maxRegionSeconds } from "../sampleTables.js";
import { collectChanges, withRandom } from "./rollKit.js";

// Chaos: anything goes. Every unlocked setting is rolled evenly across its
// whole range: switches 50/50, choices equally likely, and frequencies,
// rates and times spread on a log scale (so each octave or doubling is
// equally likely, rather than mostly highs). Two guards stay on: at least
// one source loud enough to hear, and resonance capped at high cutoffs to
// protect ears. Nothing is rolled that would be thrown away (rates that
// the tempo sync replaces, modulators left switched off).
/**
 * Rolls a Chaos sound.
 *
 * @param patch The current patch (every field the app keeps).
 * @param options.isLocked (groupKey) => whether that group is locked; locked
 *   parts are left as they are.
 * @param options.center Keep each key on its own note (see Centering,
 *   below). Off by default: Chaos is fully random.
 * @param options.random A random source (0 to 1), e.g. seededRandom(seed).
 * @returns The changed fields, { fieldName: newValue }, ready for setPatch.
 */
export function rollChaos(patch, { isLocked = () => false, center = false, random } = {}) {
  return withRandom(random, () => roll(patch, { isLocked, center }));
}

function roll(patch, { isLocked, center }) {
  const { oscillators, noiseEnabled, noiseLevel, modal, sample, oscillatorsEnabled, sourcesEnabled } = patch;
  const { changes, setters } = collectChanges(patch);
  const {
    setAttack, setBitcrushAmount, setBitcrushBits, setBitcrushEnabled, setChorusDepthMs, setChorusDivision,
    setChorusEnabled, setChorusMix, setChorusSync, setDecay, setDelayDivision, setDelayEnabled, setDelayFeedback,
    setDelayMix, setDelaySync, setDistortionType, setDrive, setDriveEnabled, setFilter2Cutoff, setFilter2Enabled,
    setFilter2Resonance, setFilter2Routing, setFilter2Type, setFilterCutoff, setFilterDrive, setFilterEnabled,
    setFilterResonance, setFilterType, setFilterVowel, setGlideTime, setModal, setModulation, setNoiseColor,
    setNoiseDecay, setNoiseEnabled, setNoiseFilterType, setNoiseLevel, setNoiseResonance, setNoiseSnap,
    setNoteLength, setOscillators, setOscillatorsEnabled, setOttDepth, setOttEnabled, setRelease, setReverbDecay,
    setReverbEnabled, setReverbMix, setRingModEnabled, setRingModMix, setRingModRatio, setSample, setSourcesEnabled,
    setSustain, setToneCutoff, setToneResonance, setVoiceMode,
  } = setters;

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
        semi: randInt(-24, 24),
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
  // Centering (only with `center`), so each key plays its own note: the
  // loudest unlocked oscillator that sounds moves onto the played note (no
  // octave, semitones or cents), and the other unlocked oscillators move
  // with it, keeping the intervals Chaos rolled between them. Locked ones
  // stay put.
  const totalSemis = (osc) => osc.octave * 12 + (osc.semi ?? 0);
  const main = center && oscillatorsFree
    ? nextOscillators
        .filter((osc) => osc.enabled && !isLocked(`osc-${osc.id}`))
        .reduce((loudest, osc) => (!loudest || osc.gain > loudest.gain ? osc : loudest), null)
    : null;
  if (main) {
    const offset = totalSemis(main);
    nextOscillators = nextOscillators.map((osc) => {
      if (isLocked(`osc-${osc.id}`)) return osc;
      // Past the ±4 octaves a layer can reach, fold back by octaves: the same
      // interval, an octave or more nearer.
      let semis = totalSemis(osc) - offset;
      while (semis > 48) semis -= 12;
      while (semis < -48) semis += 12;
      const octave = Math.max(-2, Math.min(2, Math.round(semis / 12)));
      return { ...osc, octave, semi: semis - octave * 12, ...(osc.id === main.id ? { detune: 0 } : {}) };
    });
  }
  if (oscillatorsFree) setOscillators(nextOscillators);

  if (unlocked("group-voice")) {
    setVoiceMode(pick(voiceModes));
    // Half follow the key; half play a fixed length, any of them.
    setNoteLength(coin() ? "key" : pick(noteLengths.filter((length) => length !== "key")));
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
    // Centering: only a bipolar LFO may move the pitch of the whole note or
    // of the centered oscillator: it wobbles around the note. Anything else there
    // (an envelope, velocity, a one-sided LFO) would hold the note off its
    // key, so it gets another target.
    const centeredPitch = ["pitch", ...(main ? [`osc${main.id}.pitch`] : [])];
    const wobblesAroundNote = (id) =>
      next.modulators.some((modulator) => modulator.id === id && modulator.kind === "lfo" && modulator.polarity === "bipolar");
    routeSources.forEach((id) => {
      for (let i = randInt(0, 2); i > 0; i--) {
        const choices = targetIds.filter(
          (targetId) => getModTarget(targetId)?.modulator !== id && (!center || wobblesAroundNote(id) || !centeredPitch.includes(targetId))
        );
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
  return changes;
}
