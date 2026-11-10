// Applying a drum recipe (lib/drumPatches) to the patch.

import { builtinSources, createEnvelope, sanitizeModulation } from "./modulation.js";

// Applies a drum recipe (lib/drumPatches) to the patch, part by part,
// wherever that part isn't locked.
export function applyDrumRecipe(drum, setters, isLocked) {
  const {
    setOscillators, setAttack, setDecay, setSustain, setRelease, setVoiceMode, setFilterEnabled, setFilterType, setFilterCutoff,
    setFilterResonance, setFilterDrive, setFilter2Enabled, setNoiseEnabled, setNoiseLevel, setNoiseFilterType, setNoiseColor,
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
  if (!isLocked("group-voice")) setVoiceMode("poly");
  if (!isLocked("group-filter")) {
    setFilterEnabled(drum.filter.enabled);
    setFilterType(drum.filter.type);
    setFilterCutoff(drum.filter.cutoff);
    setFilterResonance(drum.filter.resonance);
    setFilterDrive(0);
    setFilter2Enabled(false);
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
  setIfUnlocked(setChorusEnabled, false, "group-chorus");
  setIfUnlocked(setDelayEnabled, false, "group-delay");
  if (!isLocked("group-reverb")) {
    setReverbEnabled(drum.reverb > 0);
    setReverbMix(drum.reverb);
    setReverbDecay(drum.reverbDecay);
  }
  setIfUnlocked(setOttEnabled, false, "group-ott");
  if (!isLocked("group-object")) setModal((current) => ({ ...current, enabled: Boolean(drum.object), ...(drum.object ?? {}) }));
  if (!isLocked("group-modulators") && !isLocked("group-routing")) {
    // Only the pitch drop: nothing else should wobble a drum.
    const modulators = [];
    const routes = [];
    if (drum.pitch) {
      modulators.push(createEnvelope("env1", { polarity: "unipolar", style: "curve", shape: drum.pitch.shape, length: drum.pitch.seconds }));
      routes.push({ source: "env1", target: "pitch", amount: drum.pitch.semitones });
    }
    setModulation((current) => sanitizeModulation({ modulators, routes: [...routes, ...current.routes.filter((route) => builtinSources.some((source) => source.id === route.source))] }));
  }
}
