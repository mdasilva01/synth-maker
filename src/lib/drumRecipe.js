// Applying a drum recipe (lib/drumPatches) to the patch.

import { builtinSources, sanitizeModulation } from "./modulation.js";
import { drumModulation } from "./drumPatches.js";

// Applies a drum recipe (lib/drumPatches) to the patch, part by part,
// wherever that part isn't locked.
export function applyDrumRecipe(drum, setters, isLocked) {
  const {
    setOscillators, setAttack, setDecay, setSustain, setRelease, setVoiceMode, setFilterEnabled, setFilterType, setFilterCutoff,
    setNoteLength, setFilterResonance, setFilterDrive, setFilter2Enabled, setFilter2Type, setFilter2Cutoff, setFilter2Resonance, setFilter2Routing, setNoiseEnabled, setNoiseLevel, setNoiseFilterType, setNoiseColor,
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
  if (!isLocked("group-voice")) {
    setVoiceMode("poly");
    setNoteLength(drum.noteLength ?? "key");
  }
  if (!isLocked("group-filter")) {
    setFilterEnabled(drum.filter.enabled);
    setFilterType(drum.filter.type);
    setFilterCutoff(drum.filter.cutoff);
    setFilterResonance(drum.filter.resonance);
    setFilterDrive(0);
    // A second filter only where the recipe has one (hats and cymbals).
    setFilter2Enabled(Boolean(drum.filter2));
    if (drum.filter2) {
      setFilter2Type(drum.filter2.type);
      setFilter2Cutoff(drum.filter2.cutoff);
      setFilter2Resonance(drum.filter2.resonance);
      setFilter2Routing("serial");
    }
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
  // Off unless the Space brought them in (see shapeDrum in the randomizer).
  setIfUnlocked(setChorusEnabled, Boolean(drum.chorus), "group-chorus");
  setIfUnlocked(setDelayEnabled, Boolean(drum.delay), "group-delay");
  if (!isLocked("group-reverb")) {
    setReverbEnabled(drum.reverb > 0);
    setReverbMix(drum.reverb);
    setReverbDecay(drum.reverbDecay);
  }
  setIfUnlocked(setOttEnabled, false, "group-ott");
  if (!isLocked("group-object")) setModal((current) => ({ ...current, enabled: Boolean(drum.object), ...(drum.object ?? {}) }));
  if (!isLocked("group-modulators") && !isLocked("group-routing")) {
    // The pitch drop, body fade and Motion LFO (see drumModulation).
    const { modulators, routes } = drumModulation(drum);
    setModulation((current) => sanitizeModulation({ modulators, routes: [...routes, ...current.routes.filter((route) => builtinSources.some((source) => source.id === route.source))] }));
  }
}
