// Applying an FX recipe (lib/fxPatches, built from lib/drumPatches parts) to
// the patch.

import { resonanceFromNative } from "./resonance.js";
import { builtinSources, sanitizeModulation } from "./modulation.js";
import { drumModulation } from "./drumPatches.js";

// Sets each part of the patch the recipe covers, wherever that part isn't
// locked.
export function applyDrumRecipe(drum, setters, isLocked) {
  const {
    setOscillators, setAttack, setDecay, setSustain, setRelease, setVoiceMode, setFilterEnabled, setFilterType, setFilterCutoff,
    setNoteLength, setFilterResonance, setFilterKeytrack, setFilter2Keytrack, setFilterDrive, setFilter2Enabled, setFilter2Type, setFilter2Cutoff, setFilter2Resonance, setFilter2Routing, setNoiseEnabled, setNoiseLevel, setNoiseFilterType, setNoiseColor,
    setNoiseResonance, setNoiseSnap, setNoiseDecay, setDriveEnabled, setDrive, setDistortionType, setToneCutoff, setToneResonance,
    setRingModEnabled, setRingModMix, setRingModRatio, setChorusEnabled, setDelayEnabled, setReverbEnabled, setReverbMix,
    setReverbDecay, setOttEnabled, setOttDepth, setModal, setModulation,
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
  if (!isLocked("group-voice")) {
    // Poly unless the roll chose otherwise (rollPatch's fxVariety).
    setVoiceMode(drum.voice ?? "poly");
    setNoteLength(drum.noteLength ?? "key");
  }
  if (!isLocked("group-filter")) {
    setFilterEnabled(drum.filter.enabled);
    setFilterType(drum.filter.type);
    setFilterCutoff(drum.filter.cutoff);
    // Recipes write resonance in each type's own units; the patch holds %.
    setFilterResonance(resonanceFromNative(drum.filter.type, drum.filter.resonance));
    setFilterKeytrack(50);
    setFilter2Keytrack(50);
    setFilterDrive(0);
    // A second filter only where the recipe has one (hats and cymbals).
    setFilter2Enabled(Boolean(drum.filter2));
    if (drum.filter2) {
      setFilter2Type(drum.filter2.type);
      setFilter2Cutoff(drum.filter2.cutoff);
      setFilter2Resonance(resonanceFromNative(drum.filter2.type, drum.filter2.resonance));
      setFilter2Routing("serial");
    }
  }
  if (!isLocked("group-noise")) {
    setNoiseEnabled(drum.noise.enabled);
    setNoiseLevel(drum.noise.level);
    setNoiseFilterType(drum.noise.filterType);
    setNoiseColor(drum.noise.color);
    setNoiseResonance(resonanceFromNative(drum.noise.filterType, drum.noise.resonance));
    setNoiseSnap(drum.noise.snap);
    setNoiseDecay(drum.noise.decay);
  }
  if (!isLocked("group-texture")) {
    setDriveEnabled(drum.drive.enabled);
    setDrive(drum.drive.amount);
    setDistortionType(drum.drive.type);
    setToneCutoff(drum.tone);
    setToneResonance(resonanceFromNative("lowpass", 0.7));
  }
  if (!isLocked("group-ring")) {
    setRingModEnabled(Boolean(drum.ring));
    if (drum.ring) {
      setRingModMix(drum.ring.mix);
      setRingModRatio(drum.ring.ratio);
    }
  }
  // Off unless the roll brought them in (see shapeDrum in the randomizer).
  setIfUnlocked(setChorusEnabled, Boolean(drum.chorus), "group-chorus");
  setIfUnlocked(setDelayEnabled, Boolean(drum.delay), "group-delay");
  if (!isLocked("group-reverb")) {
    setReverbEnabled(drum.reverb > 0);
    setReverbMix(drum.reverb);
    setReverbDecay(drum.reverbDecay);
  }
  // OTT only where Quality brought it in (Industrial, now and then Balanced).
  if (!isLocked("group-ott")) {
    setOttEnabled(Boolean(drum.ott));
    if (drum.ott) setOttDepth(drum.ott.depth);
  }
  if (!isLocked("group-object")) setModal((current) => ({ ...current, enabled: Boolean(drum.object), ...(drum.object ?? {}) }));
  if (!isLocked("group-modulators") && !isLocked("group-routing")) {
    // The pitch drop, body fade, FX sweep and Motion LFO (see drumModulation).
    const { modulators, routes } = drumModulation(drum);
    setModulation((current) => sanitizeModulation({ modulators, routes: [...routes, ...current.routes.filter((route) => builtinSources.some((source) => source.id === route.source))] }));
  }
}
